import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { App } from 'antd';
import { applyRefinement, discardRefinement, generateArchitecture, getArchitecture, getRefinement, getSnapshotSummaries, refineArchitecture } from './api';
import type { ArchitecturePayload, SnapshotSummary } from './api';
import { lostByRegenerating } from './grouping-state';
import { serializeHash } from './url-state';
import type { ViewerState } from './url-state';
import { cancelMiningJob, getMiningOverview } from '@/features/mining-api';
import { getUserModels, selectedModel } from '@/features/llm-api';
import type { UserModels } from '@/features/llm-api';
import type { RefinementDetail } from './refine-proposal';
import { ApiError } from '@/api/client';
import { aiAccess, refineOutlook } from './refine-mode';
import { outlookText } from './refine-words';
import { localizeStage } from '@/i18n';
import { defineMessages, message as text, useMessages } from '@/i18n/define';

// Asked before file paths leave the server's network (PO decision 14/12/2026), so it must read in the user's language.
const MSG = defineMessages({
  sendTitle: 'Send file paths to an external AI service?',
  sendText: 'ArchTime will send this snapshot\'s file paths and which files import which to {host} (model {model}). It never sends source code, commit messages, or access tokens. The answer is a proposal: your map changes only when you apply it.',
  sendEstimate: 'Expected use: about {tokens} tokens.',
  namesTitle: 'Only name the components?', namesOk: 'Name them',
  sendOk: 'Send and refine', sendCancel: 'Cancel',
  loadFailed: 'Could not load the architecture.', refineFailed: 'Could not start the refinement.',
  replaceTitle: 'Replace these components?',
  replaceRefined: 'An AI model or a person named and refined these components. Regenerating groups the files again by their dependencies only, so these names are lost and components may hold other files.',
  replaceConfirmed: 'A project manager confirmed these components. The new ones will not be confirmed.',
  replaceOk: 'Regenerate', replaceCancel: 'Keep them',
  applied: 'The proposal is applied.', discarded: 'The proposal was discarded. The map did not change.', decideFailed: 'The map did not change.', askAgain: 'What you have to confirm changed. Look at the list again.',
  stopping: 'Stopping the refinement…', stopFailed: 'Could not stop the refinement.',
  generated: 'Components generated.', generateFailed: 'Generating the components failed.',
}, {
  sendTitle: 'Gửi đường dẫn tệp tới dịch vụ AI bên ngoài?',
  sendText: 'ArchTime sẽ gửi tới {host} (model {model}) đường dẫn các tệp của snapshot này và tệp nào import tệp nào. ArchTime không bao giờ gửi mã nguồn, nội dung commit hay token truy cập. Câu trả lời chỉ là đề xuất: sơ đồ chỉ thay đổi khi bạn áp dụng.',
  sendEstimate: 'Dự kiến dùng khoảng {tokens} token.',
  namesTitle: 'Chỉ đặt tên cho các thành phần?', namesOk: 'Đặt tên',
  sendOk: 'Gửi và tinh chỉnh', sendCancel: 'Hủy',
  loadFailed: 'Không tải được kiến trúc.', refineFailed: 'Không bắt đầu được việc tinh chỉnh.',
  replaceTitle: 'Thay các thành phần này?',
  replaceRefined: 'Mô hình AI hoặc một người đã đặt tên và tinh chỉnh các thành phần này. Khi tạo lại, các tệp chỉ được nhóm theo phụ thuộc, nên các tên này sẽ mất và các thành phần có thể chứa tệp khác.',
  replaceConfirmed: 'Quản lý dự án đã xác nhận các thành phần này. Các thành phần mới sẽ chưa được xác nhận.',
  replaceOk: 'Tạo lại', replaceCancel: 'Giữ nguyên',
  applied: 'Đã áp dụng đề xuất.', discarded: 'Đã bỏ đề xuất. Sơ đồ không thay đổi.', decideFailed: 'Sơ đồ không thay đổi.', askAgain: 'Các mục phải xác nhận đã thay đổi. Hãy xem lại danh sách.',
  stopping: 'Đang dừng việc tinh chỉnh…', stopFailed: 'Không dừng được việc tinh chỉnh.',
  generated: 'Đã tạo các thành phần.', generateFailed: 'Tạo các thành phần không thành công.',
});

/** The viewer state lives in the URL hash, so a view can be shared and the back button works. */
export function useHash() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, []);
  // A link inside the application that names another snapshot: the router writes the address without either event.
  const { key } = useLocation(), [routed, setRouted] = useState(key);
  if (routed !== key) { setRouted(key); setHash(window.location.hash); }
  const commit = useCallback((state: ViewerState, push = false) => {
    const next = serializeHash(state);
    const url = `${window.location.pathname}${window.location.search}${next}`;
    if (push) window.history.pushState(null, '', url); else window.history.replaceState(null, '', url);
    setHash(next);
  }, []);
  return [hash, commit] as const;
}

export type Load = { key: string; status: 'loading' } | { key: string; status: 'error'; message: string } | { key: string; status: 'done'; payload: ArchitecturePayload };

/**
 * One project's architecture for one snapshot (the latest when none is given): loading, snapshots, the models the user
 * may pick, grouping, AI refinement as a background job, and reloading when that job ends. `canEdit`: may refine and decide.
 */
export function useProjectArchitecture(projectId: string | undefined, snapshotParam: string | undefined, canEdit: boolean) {
  const { message, modal } = App.useApp();
  const m = useMessages(MSG);
  const [snapshots, setSnapshots] = useState<{ projectId: string; rows: SnapshotSummary[]; failed?: boolean } | null>(null);
  const [load, setLoad] = useState<Load | null>(null);
  const [reloads, setReloads] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [refining, setRefining] = useState<{ jobId?: string; stage: string; progress: number } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [detail, setDetail] = useState<{ key: string; value: RefinementDetail | null } | null>(null);
  const [models, setModels] = useState<UserModels | null>(null);
  const [modelChoice, setModelChoice] = useState<string | undefined>();
  const request = useRef(0);
  const reload = useCallback(() => setReloads(v => v + 1), []);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    getSnapshotSummaries(projectId, controller.signal).then(rows => setSnapshots({ projectId, rows })).catch(() => { if (!controller.signal.aborted) setSnapshots({ projectId, rows: [], failed: true }); });
    return () => controller.abort();
  }, [projectId, reloads]);

  // The models the user may pick, with estimates for this snapshot's size. Optional: the default model works without it.
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    getUserModels(projectId, snapshotParam, controller.signal).then(setModels).catch(() => { if (!controller.signal.aborted) setModels(null); });
    return () => controller.abort();
  }, [projectId, snapshotParam, reloads]);

  const key = projectId ? `${projectId}:${snapshotParam ?? 'latest'}:${reloads}` : '';
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const mine = ++request.current;
    getArchitecture(projectId, snapshotParam, controller.signal)
      .then(payload => { if (!controller.signal.aborted && mine === request.current) setLoad({ key, status: 'done', payload }); })
      .catch(cause => { if (!controller.signal.aborted && mine === request.current) setLoad({ key, status: 'error', message: cause instanceof Error ? cause.message : text(MSG, 'loadFailed') }); });
    return () => controller.abort();
  }, [projectId, snapshotParam, key]);

  // While an AI refinement runs in the background, follow its progress and reload when it ends.
  const polling = refining !== null;
  useEffect(() => {
    if (!projectId || !polling) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      getMiningOverview(projectId, controller.signal).then(overview => {
        const job = overview.activeJob;
        if (job) { setRefining({ jobId: job.id, stage: localizeStage(job.stage || 'Working'), progress: job.progress }); return; }
        setRefining(null);
        setReloads(v => v + 1);
        // A run that ends is not one that helped: the answer may have been refused, or waits for a decision.
        setReviewing(true);
        message[overview.lastJob?.status === 'failed' ? 'error' : 'info'](localizeStage(overview.lastJob?.stage || 'The refinement finished.'));
      }).catch(() => { /* keep polling; a transient error should not end the wait */ });
    }, 1500);
    return () => { controller.abort(); clearInterval(timer); };
  }, [projectId, polling, message]);

  // The result only counts while it belongs to the current selection; anything else is still loading.
  const current: Load | null = projectId ? (load && load.key === key ? load : { key, status: 'loading' }) : null;
  const payload = current?.status === 'done' ? current.payload : null;

  // The newest run in full, for those who may decide on it: its proposal, or why it was not used.
  const run = canEdit ? payload?.refinement : null;
  const wanted = run && ['pending', 'rejected', 'failed'].includes(run.status) ? run.id : null, detailKey = `${key}:${wanted}`;
  useEffect(() => {
    if (!projectId || !wanted) return;
    const controller = new AbortController();
    getRefinement(projectId, wanted, controller.signal).then(value => setDetail({ key: detailKey, value }))
      .catch(() => { if (!controller.signal.aborted) setDetail({ key: detailKey, value: null }); });
    return () => controller.abort();
  }, [projectId, wanted, detailKey]);
  const refinement = wanted && detail?.key === detailKey ? detail.value : null;
  /** The details were asked for and did not come. */
  const refinementFailed = !!wanted && detail?.key === detailKey && !detail.value;

  async function startRefine() {
    if (!projectId || !payload) return;
    try {
      const jobId = await refineArchitecture(projectId, payload.snapshot?.id ?? snapshotParam, models?.allowUserModelChoice ? modelChoice : undefined);
      setReviewing(false);
      setRefining({ jobId, stage: 'Queued', progress: 0 });
    } catch (cause) { message.error(cause instanceof Error ? cause.message : m('refineFailed')); }
  }

  async function stopRefine() {
    if (!refining?.jobId) return;
    try { await cancelMiningJob(refining.jobId); message.info(m('stopping')); }
    catch (cause) { message.error(cause instanceof Error ? cause.message : m('stopFailed')); }
  }

  /** The person's answer to the proposal. A refusal of the server leaves the map as it is, and reads the state again. */
  async function decide(apply: boolean, agreed: string[] = []) {
    if (!projectId || !refinement) return;
    setDeciding(true);
    try {
      if (apply) await applyRefinement(projectId, refinement, agreed); else await discardRefinement(projectId, refinement.id);
      setReviewing(false);
      message.success(m(apply ? 'applied' : 'discarded'));
    } catch (cause) {
      if (cause instanceof ApiError && cause.reason === 'CONFIRMATION_REQUIRED') message.warning(m('askAgain'));
      else message.error(`${m('decideFailed')} ${cause instanceof Error ? cause.message : ''}`.trim());
    }
    finally { setDeciding(false); reload(); }
  }

  /** What a refinement would use and where its prompts would go. */
  function target() {
    const llm = payload?.llm;
    const chosen = selectedModel(models, modelChoice);
    return chosen ? { host: chosen.host, model: chosen.displayName, external: chosen.external, estimate: chosen.estimate }
      : { host: llm?.host ?? null, model: llm?.displayName ?? llm?.model ?? null, external: !!llm?.external, estimate: null };
  }

  /** What the AI may do with this snapshot and the chosen model, and whether the workspace has credit for it. */
  const outlook = refineOutlook(models, selectedModel(models, modelChoice));
  const access = aiAccess(models, selectedModel(models, modelChoice), !!payload?.llm?.enabled);

  function refine() {
    if (!access.ready || outlook.blocked) return;
    const t = target();
    // Names only is less than the button promises: said before it runs, also when nothing leaves this network.
    if (!t.external && outlook.mode === 'name-only') {
      modal.confirm({ title: m('namesTitle'), content: outlookText(outlook), okText: m('namesOk'), cancelText: m('sendCancel'), onOk: () => startRefine() });
      return;
    }
    if (!t.external) { void startRefine(); return; }
    const tokens = t.estimate?.tokens.toLocaleString(m.language === 'vi' ? 'vi-VN' : 'en-US');
    modal.confirm({
      title: m('sendTitle'),
      content: [outlookText(outlook), m('sendText', { host: t.host ?? '?', model: t.model ?? '?' }), tokens && m('sendEstimate', { tokens })].filter(Boolean).join(' '),
      okText: m('sendOk'), cancelText: m('sendCancel'),
      onOk: () => startRefine(),
    });
  }

  /** Groups the files again. Asks first when that takes away names from an AI or a person, or a manager's confirmation. */
  function generate() {
    const lost = lostByRegenerating(payload?.status === 'ready' ? payload.mapping : null);
    if (!lost.confirmed && !lost.refined) { void startGenerate(); return; }
    modal.confirm({
      title: m('replaceTitle'),
      content: [lost.refined && m('replaceRefined'), lost.confirmed && m('replaceConfirmed')].filter(Boolean).join(' '),
      okText: m('replaceOk'), cancelText: m('replaceCancel'), okButtonProps: { danger: true },
      onOk: () => startGenerate(),
    });
  }

  async function startGenerate() {
    if (!projectId) return;
    setGenerating(true);
    try {
      const next = await generateArchitecture(projectId, snapshotParam ?? payload?.snapshot?.id);
      setLoad({ key, status: 'done', payload: next });
      message.success(m('generated'));
    } catch (cause) { message.error(cause instanceof Error ? cause.message : m('generateFailed')); }
    finally { setGenerating(false); }
  }

  return {
    current, payload, reload,
    /** How many times the data was reloaded (after mining or a refinement); what depends on the snapshot reloads with it. */
    reloads,
    snapshots: snapshots && snapshots.projectId === projectId ? snapshots.rows : [],
    /** Whether the workspace has a mined snapshot; null while the list loads or when it could not be read. */
    mined: snapshots && snapshots.projectId === projectId && !snapshots.failed ? snapshots.rows.length > 0 : null,
    models, modelChoice, setModelChoice, target, outlook, access,
    refining, refine, stopRefine, refinement, refinementFailed, reviewing, setReviewing, deciding, decide, generating, generate,
  };
}
