import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Files } from 'lucide-react';
import type { Step } from '@/features/c4/timeline';
import { compareHref } from '@/features/compare-link';
import { resolveViewMode, type ViewMode } from '@/features/view-mode';
import { saveViewMode } from '@/features/profile-api';
import { useAuth } from '@/auth/auth-context';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { defineMessages, useMessages } from '@/i18n/define';
import { formatDate } from '@/i18n/format';
import { useHybrid, type Hybrid } from '../data/useHybrid';
import { HybridRegion } from '../ds/HybridTheme';
import { Action, Notice, StateNote } from '../ds/ui';
import { askedPair } from '../lib/moment';
import type { Place } from '../place';
import Time from '../screens/Time';

const MSG = defineMessages({
  before: 'Before', after: 'After', pickBefore: 'The earlier moment', pickAfter: 'The later moment', files: 'By file', filesHelp: 'Files, folders and imports that changed, and releases',
  filesWait: 'Available once the two moments are settled', same: 'You are choosing one and the same version', sameBody: '{name}. A version set beside itself has nothing to show. Choose another one to compare it with.', other: 'Compare it with', choose: 'Choose another moment', withBefore: 'The one before: {date}', withAfter: 'The one after: {date}',
  turned: 'The link named the later moment first. They are shown here in the order they happened.', first: 'This is the first moment analysed', firstBody: 'Nothing before it was analysed, so there is nothing to compare it with yet. You can compare it with the one after it.', next: 'Compare with {date}',
  failed: 'The analysed commits could not be read', again: 'Use the usual page', loading: 'Reading the analysed commits…',
}, {
  before: 'Trước', after: 'Sau', pickBefore: 'Mốc trước', pickAfter: 'Mốc sau', files: 'Theo tệp', filesHelp: 'Tệp, thư mục và import đã thay đổi, và các release',
  filesWait: 'Mở được khi hai mốc đã đọc xong', same: 'Bạn đang chọn cùng một phiên bản', sameBody: '{name}. So một phiên bản với chính nó thì không có gì để xem. Hãy chọn một mốc khác để so.', other: 'So với mốc', choose: 'Chọn mốc khác', withBefore: 'Mốc ngay trước: {date}', withAfter: 'Mốc ngay sau: {date}',
  turned: 'Liên kết ghi mốc sau trước mốc trước. Ở đây hai mốc được xếp theo đúng thứ tự thời gian.', first: 'Đây là mốc đầu tiên được phân tích', firstBody: 'Chưa có gì trước nó được phân tích nên chưa có gì để so. Bạn có thể so nó với mốc ngay sau.', next: 'So với {date}',
  failed: 'Chưa đọc được các commit đã phân tích', again: 'Dùng trang thường', loading: 'Đang đọc các commit đã phân tích…',
});

const nameOf = (s: Step) => `${formatDate(s.date)} · ${s.hash.slice(0, 7)}${s.milestone?.label || s.tags?.[0] ? ` · ${s.milestone?.label || s.tags?.[0]}` : ''}`;

/** The Compare page in the Hybrid look: the preview's comparison, at the page's own address (?view=c4&base=&target=&container=). */
function Pair({ h }: { h: Hybrid }) {
  const m = useMessages(MSG), navigate = useNavigate(), { search, state } = useLocation(), { line } = h;
  // The account's choice, as on the workspace's own page; it holds here at once, while it is saved.
  const { user, updateUser } = useAuth(), [chose, setChose] = useState<ViewMode>(), mode = chose ?? resolveViewMode(user?.viewMode, h.canMaintain ? 'maintainer' : 'reader'), simple = mode === 'simple';
  const choose = (next: ViewMode) => { setChose(next); saveViewMode(next).then(() => updateUser({ viewMode: next }), () => setChose(undefined)); };
  const q = useMemo(() => new URLSearchParams(search), [search]);
  const asked = useMemo(() => askedPair(line, q.get('base'), q.get('target')), [line, q]);
  const view = q.get('layout'), level = q.get('container'), sel = q.get('change');
  const place = useMemo<Place>(() => ({ a: asked.a?.hash, b: asked.b?.hash, level: level ?? undefined, view: view === 'overlay' || view === 'side' ? view : undefined, mode: simple ? undefined : 'expert', sel: sel ?? undefined }), [asked, level, view, sel, simple]);
  const inTime = !!(state as { line?: boolean } | null)?.line;
  const go = useCallback((patch: Place, to: { quiet?: boolean } = {}): undefined => {
    const next = new URLSearchParams(window.location.search), id = (hash?: string) => line.find(s => s.hash === hash)?.id;
    next.set('view', 'c4'); next.delete('show');
    const put = (key: string, value: string | undefined) => (value === undefined ? next.delete(key) : next.set(key, value));
    if ('a' in patch) put('base', id(patch.a));
    if ('b' in patch) put('target', id(patch.b));
    if ('level' in patch) put('container', patch.level);
    if ('view' in patch) put('layout', patch.view);
    if ('sel' in patch) put('change', patch.sel);
    // One entry holds a way through time, however many moments it went by: Back leaves it for where it began.
    const at = new URLSearchParams(window.location.search).get('container'), time = 'b' in patch && (!('level' in patch) || patch.level === (at ?? patch.level));
    // Another pair has other changes: the one looked at in the pair before is not looked for in it.
    if (('a' in patch || 'b' in patch) && !('sel' in patch)) next.delete('change');
    navigate({ search: `?${next}` }, { replace: !!to.quiet || (time && inTime), state: time || (to.quiet && inTime) ? { line: true } : undefined });
  }, [line, navigate, inTime]);
  const nav = useMemo(() => ({ projectId: h.id, screen: 'time' as const, place, go }), [h.id, place, go]);
  if (asked.first) return <div className="hy-panel hy-dots flex min-h-[420px] flex-1" data-first><StateNote art="timeline" title={m('first')} body={m('firstBody')}>{line[1] && <Action kind="main" onClick={() => go({ a: line[0].hash, b: line[1].hash })}>{m('next', { date: formatDate(line[1].date) })}<ArrowRight size={16} aria-hidden /></Action>}</StateNote></div>;
  if (asked.same) {
    const i = line.indexOf(asked.same), to = (j: number) => go({ a: line[Math.min(i, j)].hash, b: line[Math.max(i, j)].hash });
    return <div className="hy-panel hy-dots flex min-h-[420px] flex-1" data-same={asked.same.hash}><StateNote art="timeline" title={m('same')} body={m('sameBody', { name: nameOf(asked.same) })}>
      <label className="flex h-10 items-center gap-2 text-sm">{m('other')}<select value="" aria-label={m('choose')} onChange={e => to(Number(e.target.value))} className="h-10 max-w-[230px] rounded-lg border border-[var(--at-overlay-edge)] bg-[var(--at-panel)] px-2 text-sm text-[var(--at-text)]" data-other><option value="" disabled>{m('choose')}</option>{line.map((s, j) => <option key={s.id} value={j} disabled={j === i}>{nameOf(s)}</option>).reverse()}</select></label>
      {i > 0 && <Action onClick={() => to(i - 1)} data-with-before>{m('withBefore', { date: formatDate(line[i - 1].date) })}</Action>}{i < line.length - 1 && <Action onClick={() => to(i + 1)}>{m('withAfter', { date: formatDate(line[i + 1].date) })}</Action>}</StateNote></div>;
  }
  const pick = (a: number, b: number, now: { level?: string; held: boolean }): ReactNode => {
    // By file: the two moments that are on the page, by their ids, with the way back to this level and this change.
    const files = compareHref(h.id, { view: 'overview', base: line[a].id, target: line[b].id, level: now.level, layout: place.view, change: place.sel });
    const one = (label: string, help: string, at: number, ok: (i: number) => boolean, to: (hash: string) => Place) => <label className="flex items-center gap-1.5 text-[13px] text-[var(--at-muted)]">{label}
      <select aria-label={help} value={line[at].hash} onChange={e => go(to(e.target.value))} className="h-8 max-w-[168px] rounded-lg border border-[var(--at-overlay-edge)] bg-[var(--at-panel)] px-2 text-[13px] text-[var(--at-text)]" data-pick={at}>
        {line.map((s, i) => <option key={s.id} value={s.hash} disabled={!ok(i)}>{nameOf(s)}</option>).reverse()}</select></label>;
    return <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-picks>{one(m('before'), m('pickBefore'), a, i => i < b, hash => ({ a: hash, b: line[b].hash }))}{one(m('after'), m('pickAfter'), b, i => i > a, hash => ({ a: line[a].hash, b: hash }))}
      <Action size="s" kind="quiet" {...(now.held ? { disabled: true } : { to: files })} title={m(now.held ? 'filesWait' : 'filesHelp')} data-files={now.held ? 'held' : ''}><Files size={15} aria-hidden />{m('files')}</Action><ViewModeSwitch value={mode} onChange={choose} /></div>;
  };
  return <>{asked.turned && <Notice>{m('turned')}</Notice>}<Time h={h} nav={nav} pick={pick} list={q.get('show') === 'gone' ? 'removed' : q.get('show') === 'list' ? 'all' : undefined} /></>;
}

export default function ComparePilot({ projectId, onUsual }: { projectId: string; /** This workspace, or this pair, is for the page in use. */ onUsual: () => void }) {
  const m = useMessages(MSG), state = useHybrid(projectId), { search } = useLocation();
  const q = new URLSearchParams(search), line = state.status === 'ready' ? state.data.line : undefined;
  // A commit of another branch has no place on the line, and one moment has nothing beside it: the page in use has both.
  const off = !!line && (line.length < 2 || [q.get('base'), q.get('target')].some(id => id && !line.some(s => s.id === id)));
  useEffect(() => { if (off) onUsual(); }, [off, onUsual]);
  return <HybridRegion className="flex min-h-[max(560px,calc(100dvh-196px))] flex-col gap-3.5" data-compare-pilot={state.status} aria-busy={state.status === 'loading'}>
    {off ? null : state.status === 'error' ? <div className="hy-panel flex flex-1"><StateNote art="server" title={m('failed')} body={state.message}><Action kind="main" onClick={onUsual}>{m('again')}</Action></StateNote></div>
      : state.status === 'loading' ? <div className="hy-panel hy-dots flex flex-1 items-center justify-center" role="status"><p className="rounded-lg bg-[var(--at-panel-2)] px-4 py-2 text-sm text-[var(--at-muted)]">{m('loading')}</p></div>
        : <Pair key={projectId} h={state.data} />}
  </HybridRegion>;
}
