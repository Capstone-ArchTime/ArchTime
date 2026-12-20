import { useEffect, useState } from 'react';
import { Select } from 'antd';
import { listPaths } from '@/features/onboarding-api';
import type { InvitedWorkspace, OrganizationProject, WorkspaceRole } from '@/features/organizations-api';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  label: 'Also add to workspaces', placeholder: 'Workspaces (optional): one e-mail, one answer',
  role: 'Role in {name}', member: 'Member', manager: 'Project manager',
  path: 'Learning path in {name}', noPath: 'No learning path', noPaths: 'No published learning path',
}, {
  label: 'Thêm vào workspace', placeholder: 'Workspace (không bắt buộc): một email, một lần chấp nhận',
  role: 'Vai trò trong {name}', member: 'Thành viên', manager: 'Quản lý dự án',
  path: 'Lộ trình trong {name}', noPath: 'Không giao lộ trình', noPaths: 'Chưa có lộ trình đã công bố',
});

/**
 * N5: the workspaces an organization invitation also opens, each with a role and, if the workspace has one published,
 * a learning path. Used as a form field (value / onChange). Only workspaces the inviter may open are offered.
 */
export default function InviteWorkspaces({ workspaces, value = [], onChange }: {
  workspaces: OrganizationProject[];
  value?: InvitedWorkspace[];
  onChange?: (next: InvitedWorkspace[]) => void;
}) {
  const m = useMessages(MSG);
  // Published paths per workspace, loaded once a workspace is picked; null while loading.
  const [paths, setPaths] = useState<Record<string, { id: string; title: string }[] | null>>({});
  const nameOf = (id: string) => workspaces.find(w => w.id === id)?.name ?? id;

  const pickedKey = value.map(w => w.projectId).join(',');
  useEffect(() => {
    const controller = new AbortController();
    for (const id of pickedKey ? pickedKey.split(',') : []) {
      if (id in paths) continue;
      setPaths(p => ({ ...p, [id]: null }));
      listPaths(id, controller.signal)
        .then(list => setPaths(p => ({ ...p, [id]: list.filter(x => x.status === 'published').map(x => ({ id: x.id, title: x.title })) })))
        .catch(() => { if (!controller.signal.aborted) setPaths(p => ({ ...p, [id]: [] })); });
    }
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads only workspaces not seen yet
  }, [pickedKey]);

  const pick = (ids: string[]) => onChange?.(ids.map(id => value.find(w => w.projectId === id) ?? { projectId: id, role: 'developer-analyst' }));
  const change = (projectId: string, patch: Partial<InvitedWorkspace>) =>
    onChange?.(value.map(w => (w.projectId === projectId ? { ...w, ...patch } : w)));

  return <div className="w-full space-y-2">
    <Select mode="multiple" allowClear className="w-full" aria-label={m('label')} placeholder={m('placeholder')} value={value.map(w => w.projectId)}
      options={workspaces.map(w => ({ value: w.id, label: w.name }))} onChange={pick} optionFilterProp="label" />
    {value.map(w => {
      const name = nameOf(w.projectId);
      const options = paths[w.projectId];
      return <div key={w.projectId} className="flex flex-wrap items-center gap-2 text-sm">
        <span className="min-w-32 font-medium">{name}</span>
        <Select size="small" className="w-40" aria-label={m('role', { name })} value={w.role}
          options={[{ value: 'developer-analyst', label: m('member') }, { value: 'project-maintainer', label: m('manager') }]}
          onChange={(role: WorkspaceRole) => change(w.projectId, { role })} />
        <Select size="small" className="w-56" aria-label={m('path', { name })} allowClear loading={options === null}
          placeholder={options && !options.length ? m('noPaths') : m('noPath')} disabled={!!options && !options.length}
          value={w.pathId} options={(options ?? []).map(p => ({ value: p.id, label: p.title }))}
          onChange={(pathId?: string) => change(w.projectId, { pathId: pathId || undefined })} />
      </div>;
    })}
  </div>;
}
