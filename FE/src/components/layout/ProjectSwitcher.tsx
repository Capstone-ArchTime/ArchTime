import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Select, Tag } from 'antd';
import { FolderGit2 } from 'lucide-react';
import { getWorkspaces, type Workspace } from '@/features/workspace-summary';
import { listOrganizations } from '@/features/organizations-api';
import { currentProjectId, groupWorkspaces, lastProjectKey, newcomerProjects, switchTarget, type RoleBadge } from '@/features/project-switcher';
import { getMyPaths } from '@/features/onboarding-api';
import { defineMessages, useMessages } from '@/i18n/define';

const SW = defineMessages({
  label: 'Workspace', choose: 'Open a workspace…', personal: 'Personal', unknownOrg: 'Organization', none: 'No workspaces yet',
  pm: 'PM', member: 'Member', viewer: 'Viewer', youAre: 'You are {role} here',
  newcomer: 'Newcomer', newcomerTip: 'You have a learning path to finish here',
}, {
  label: 'Không gian làm việc', choose: 'Mở một không gian làm việc…', personal: 'Cá nhân', unknownOrg: 'Tổ chức', none: 'Chưa có không gian làm việc',
  pm: 'PM', member: 'Thành viên', viewer: 'Người xem', youAre: 'Bạn là {role} ở đây',
  newcomer: 'Người mới', newcomerTip: 'Bạn còn lộ trình học chưa xong ở đây',
});

const BADGE_COLOR: Record<RoleBadge, string | undefined> = { pm: 'blue', member: 'green', viewer: undefined };

/**
 * CF-11: which workspace is open and what the account is in it, in the header of every page, and a way to open another
 * one. Switching goes to the same page of the other workspace with nothing of the first carried along (design 07 §5).
 */
export default function ProjectSwitcher({ userId }: { userId: string }) {
  const m = useMessages(SW);
  const location = useLocation();
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [orgNames, setOrgNames] = useState<Map<string, string>>(new Map());
  const current = currentProjectId(location.pathname, location.search);

  // Read again, once per id, when a workspace is opened that the list does not know yet (just created or just shared);
  // an id the account cannot open stays unknown rather than being asked for again and again.
  const [refreshedFor, setRefreshedFor] = useState('');
  const known = !current || !workspaces || workspaces.some(w => w.id === current);
  if (!known && refreshedFor !== current) {
    // Adjusting state while rendering (not in an effect), so the list is asked for in the same pass.
    setRefreshedFor(current);
    setWorkspaces(null);
  }
  useEffect(() => {
    if (workspaces) return;
    const controller = new AbortController();
    Promise.all([getWorkspaces(controller.signal), listOrganizations(controller.signal).catch(() => [])])
      .then(([list, orgs]) => { setWorkspaces(list.workspaces); setOrgNames(new Map(orgs.map(o => [o.id, o.name]))); })
      .catch(() => { if (!controller.signal.aborted) setWorkspaces([]); });
    return () => controller.abort();
  }, [userId, workspaces]);

  useEffect(() => {
    if (!current) return;
    try { localStorage.setItem(lastProjectKey(userId), current); } catch { /* private mode: nothing to remember */ }
  }, [current, userId]);

  // C3: where the account still has a learning path to finish. Read again on entering, leaving or moving between
  // learning pages, so finishing the last step and moving on takes the badge away without a reload.
  const learningPage = location.pathname.startsWith('/learning') ? location.pathname : '';
  const [newcomer, setNewcomer] = useState<Set<string>>(new Set());
  useEffect(() => {
    const controller = new AbortController();
    getMyPaths(controller.signal)
      .then(paths => setNewcomer(newcomerProjects(paths)))
      .catch(() => { if (!controller.signal.aborted) setNewcomer(new Set()); });
    return () => controller.abort();
  }, [userId, learningPage]);

  const groups = useMemo(() => groupWorkspaces(workspaces ?? [], orgNames, m('personal'), m('unknownOrg')), [workspaces, orgNames, m]);
  const open = workspaces?.find(w => w.id === current);

  if (workspaces && !workspaces.length) return null;
  return (
    <Select
      className="hidden md:inline-flex w-48 lg:w-56 xl:w-72"
      size="large"
      showSearch
      optionFilterProp="title"
      loading={!workspaces}
      value={open ? current : undefined}
      placeholder={<span className="inline-flex items-center gap-2"><FolderGit2 size={15} aria-hidden="true" />{m('choose')}</span>}
      aria-label={m('label')}
      notFoundContent={m('none')}
      onChange={(id: string) => { if (id !== current) navigate(switchTarget(location.pathname, id)); }}
      options={groups.map(g => ({
        label: g.label,
        options: g.items.map(item => ({
          value: item.id,
          title: item.name,
          label: (
            <span className="flex items-center justify-between gap-2" title={m('youAre', { role: m(item.badge) })}>
              <span className="truncate">{item.name}</span>
              <span className="flex shrink-0 gap-1">
                {newcomer.has(item.id) && <Tag className="m-0" color="gold" title={m('newcomerTip')}>{m('newcomer')}</Tag>}
                <Tag className="m-0" color={BADGE_COLOR[item.badge]}>{m(item.badge)}</Tag>
              </span>
            </span>
          ),
        })),
      }))}
    />
  );
}
