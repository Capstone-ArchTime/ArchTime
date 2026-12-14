import { useEffect, useState } from 'react';
import { Alert, App, Button, Checkbox, Empty, Radio, Skeleton, Tag } from 'antd';
import { featurePanel } from '@/components/FeaturePage';
import type { Organization } from '@/features/organizations-api';
import { effectiveDefault, getOrgAiModels, saveOrgAiModels, toggleAllowed } from '@/features/organization-ai-models';
import type { OrgAiModels } from '@/features/organization-ai-models';
import { formatDateTime } from '@/i18n/format';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  intro: 'The AI models the workspaces of this organization may use, among those the administrator offers. A model outside the server\'s network only reads file names, imports and commit messages; a local model the administrator allowed may also read source code.',
  noLimit: 'No model is chosen: every model the administrator offers can be used, and the system default is used when nobody picks one.',
  readOnly: 'Only an owner of the organization can change this.',
  none: 'The administrator offers no AI model yet.',
  allowed: 'Allowed', defaultCol: 'Default', model: 'Model', reads: 'What it reads',
  external: 'External API', local: 'Local', readsSource: 'Source code', readsMetadata: 'File names & imports',
  systemDefault: 'system default', usedByDefault: 'Used when nobody picks a model: {name}.',
  save: 'Save', reset: 'Undo changes', saved: 'Saved.', failed: 'Could not load the AI models.', updated: 'Last changed {date}.',
  clear: 'Allow every offered model',
}, {
  intro: 'Các model AI mà workspace của tổ chức được dùng, chọn trong số model admin cho phép. Model bên ngoài mạng của máy chủ chỉ đọc tên tệp, import và commit; model nội bộ được admin cho phép thì đọc được cả mã nguồn.',
  noLimit: 'Chưa chọn model nào: mọi model admin cho phép đều dùng được, và khi không ai chọn thì dùng model mặc định của hệ thống.',
  readOnly: 'Chỉ chủ tổ chức mới thay đổi được.',
  none: 'Admin chưa cho phép model AI nào.',
  allowed: 'Cho phép', defaultCol: 'Mặc định', model: 'Model', reads: 'Được đọc',
  external: 'API bên ngoài', local: 'Nội bộ', readsSource: 'Mã nguồn', readsMetadata: 'Tên tệp & import',
  systemDefault: 'mặc định hệ thống', usedByDefault: 'Dùng khi không ai chọn model: {name}.',
  save: 'Lưu', reset: 'Hoàn tác', saved: 'Đã lưu.', failed: 'Không tải được danh sách model AI.', updated: 'Thay đổi lần cuối {date}.',
  clear: 'Cho phép mọi model',
});

/** An owner chooses the organization's AI models and its default; every member sees the choice. */
export default function AiModelsTab({ organization }: { organization: Organization }) {
  const { message } = App.useApp();
  const m = useMessages(MSG);
  const [data, setData] = useState<OrgAiModels | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ allowed: string[]; defaultModelId: string | null } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getOrgAiModels(organization.id, controller.signal)
      .then(d => { setData(d); setDraft({ allowed: d.allowed, defaultModelId: d.defaultModelId }); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'failed')); });
    return () => controller.abort();
  }, [organization.id]);

  if (error) return <Alert type="error" showIcon message={error} />;
  if (!data || !draft) return <Skeleton active />;
  if (!data.models.length) return <Empty description={m('none')} />;

  const changed = draft.allowed.join() !== data.allowed.join() || draft.defaultModelId !== data.defaultModelId;
  const fallback = effectiveDefault(draft, data.systemDefaultModelId);
  const nameOf = (id: string | null) => data.models.find(x => x.id === id)?.displayName ?? '—';
  const save = async () => {
    setSaving(true);
    try {
      const next = await saveOrgAiModels(organization.id, draft);
      setData(next);
      setDraft({ allowed: next.allowed, defaultModelId: next.defaultModelId });
      message.success(m('saved'));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('failed'));
    } finally {
      setSaving(false);
    }
  };

  return <section className={`${featurePanel} flex flex-col gap-3 p-4`}>
    <p className="max-w-3xl text-sm text-[var(--at-muted)]">{m('intro')}</p>
    {!data.canEdit && <p className="text-xs text-[var(--at-muted)]">{m('readOnly')}</p>}
    {!draft.allowed.length && <Alert type="info" showIcon message={m('noLimit')} />}
    <table className="w-full text-sm">
      <thead><tr className="text-left text-xs text-[var(--at-muted)]">
        <th className="w-24 py-1.5 font-medium">{m('allowed')}</th><th className="w-24 py-1.5 font-medium">{m('defaultCol')}</th>
        <th className="py-1.5 font-medium">{m('model')}</th><th className="py-1.5 font-medium">{m('reads')}</th>
      </tr></thead>
      <tbody>{data.models.map(model => {
        const on = draft.allowed.includes(model.id);
        return <tr key={model.id} className="border-t border-[var(--at-line)]">
          <td className="py-2"><Checkbox checked={on} disabled={!data.canEdit} aria-label={`${m('allowed')}: ${model.displayName}`}
            onChange={e => setDraft(d => (d ? toggleAllowed(d, model.id, e.target.checked) : d))} /></td>
          <td className="py-2"><Radio checked={draft.defaultModelId === model.id} disabled={!data.canEdit || !on} aria-label={`${m('defaultCol')}: ${model.displayName}`}
            onChange={() => setDraft(d => (d ? { ...d, defaultModelId: model.id } : d))} /></td>
          <td className="py-2">
            <span className="font-medium text-[var(--at-text-strong)]">{model.displayName}</span>
            {model.id === data.systemDefaultModelId && <span className="ml-1.5 text-xs text-[var(--at-muted)]">({m('systemDefault')})</span>}
            <p className="font-mono text-[11px] text-[var(--at-muted)]">{model.provider} · {model.model}{model.host ? ` · ${model.host}` : ''}</p>
          </td>
          <td className="py-2">
            <Tag color={model.external ? 'blue' : 'green'}>{model.external ? m('external') : m('local')}</Tag>
            <Tag color={model.dataAccess === 'source' ? 'gold' : undefined}>{model.dataAccess === 'source' ? m('readsSource') : m('readsMetadata')}</Tag>
          </td>
        </tr>;
      })}</tbody>
    </table>
    <p className="text-xs text-[var(--at-muted)]">{m('usedByDefault', { name: nameOf(fallback) })}</p>
    {data.updatedAt && <p className="text-xs text-[var(--at-muted)]">{m('updated', { date: formatDateTime(data.updatedAt) })}</p>}
    {data.canEdit && <div className="flex flex-wrap gap-2">
      <Button type="primary" loading={saving} disabled={!changed} onClick={() => void save()}>{m('save')}</Button>
      <Button disabled={!changed || saving} onClick={() => setDraft({ allowed: data.allowed, defaultModelId: data.defaultModelId })}>{m('reset')}</Button>
      {draft.allowed.length > 0 && <Button type="text" disabled={saving} onClick={() => setDraft({ allowed: [], defaultModelId: null })}>{m('clear')}</Button>}
    </div>}
  </section>;
}
