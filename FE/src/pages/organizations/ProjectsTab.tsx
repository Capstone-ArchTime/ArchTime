import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, App, Button, Empty, Modal, Select, Skeleton, Tag, Tooltip } from 'antd';
import { Crown, UserCog } from 'lucide-react';
import { featurePanel } from '@/components/FeaturePage';
import { ApiError, apiRequest } from '@/api/client';
import {
  assignProjectManager, can, listMembers, listOrganizationProjects, managerCandidates, ownerCandidates, transferProjectOwnership,
} from '@/features/organizations-api';
import { statusView } from '@/features/my-work';
import type { Organization, OrganizationMember, OrganizationProject } from '@/features/organizations-api';
import { message as translate, useMessages } from '@/i18n/define';
import { ORG } from './messages';

type Dialog = { kind: 'manager' | 'owner'; project: OrganizationProject } | null;

/** A sentence for the errors these two actions return, by code; the server's own text otherwise. */
function projectActionError(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError) {
    const key = ({ SELF_GRANT_FORBIDDEN: 'errSelfGrant', OWNER_REQUIRED: 'errOwnerRequired', CONFLICT: 'errConflict' } as const)[cause.code ?? ''];
    if (key) return translate(ORG, key);
  }
  return cause instanceof Error ? cause.message : fallback;
}

/** Ids of the workspaces the account can open; an Admin sees every workspace here but opens only those they have a role in. */
async function openableIds(signal: AbortSignal): Promise<Set<string>> {
  const body = await apiRequest<{ data?: { projects?: { id?: unknown }[] } }>('/projects?scope=all&limit=100', { signal });
  return new Set((body?.data?.projects ?? []).map(p => String(p.id ?? '')));
}

/**
 * The organization's workspaces as Owners and Admins manage them (BR-ACC-09/10/11): status, who owns each one and who
 * manages it. Owners and Admins name managers (an Admin never themselves); only Owners give a workspace to another
 * owner, which is also the way to free an owner who is to be demoted, suspended or removed. An Admin only reads this
 * metadata (ProjectAccessPolicy: METADATA), so a workspace they have no role in is listed without a link to open it.
 */
export default function ProjectsTab({ organization, userId }: { organization: Organization; userId: string }) {
  const { message } = App.useApp();
  const m = useMessages(ORG);
  const [projects, setProjects] = useState<OrganizationProject[] | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [openable, setOpenable] = useState<Set<string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [chosen, setChosen] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const mayTransfer = can(organization, 'org:owner');
  const me = { userId, role: organization.myRole };

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([listOrganizationProjects(organization.id, controller.signal), listMembers(organization.id, controller.signal)])
      .then(([list, people]) => { setProjects(list); setMembers(people); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(ORG, 'projectsFailed')); });
    // Owners open every workspace of the organization; for anyone else, only those the server lists as theirs get a link.
    if (organization.myRole !== 'owner') openableIds(controller.signal).then(setOpenable).catch(() => { if (!controller.signal.aborted) setOpenable(new Set()); });
    return () => controller.abort();
  }, [organization.id, organization.myRole, attempt]);

  const open = (kind: 'manager' | 'owner', project: OrganizationProject) => { setChosen(undefined); setDialog({ kind, project }); };

  async function save() {
    if (!dialog || !chosen) return;
    setSaving(true);
    try {
      const name = members.find(x => x.userId === chosen)?.name ?? '';
      if (dialog.kind === 'manager') {
        await assignProjectManager(organization.id, dialog.project.id, chosen);
        message.success(m('managerAssigned', { name, project: dialog.project.name }));
      } else {
        await transferProjectOwnership(organization.id, dialog.project.id, chosen);
        message.success(m('ownerTransferred', { name, project: dialog.project.name }));
      }
      setDialog(null);
      setAttempt(a => a + 1);
    } catch (cause) {
      message.error(projectActionError(cause, m(dialog.kind === 'manager' ? 'assignFailed' : 'transferFailed')));
    } finally {
      setSaving(false);
    }
  }

  if (error) return <Alert type="error" showIcon title={error} action={<Button size="small" onClick={() => { setError(null); setProjects(null); setAttempt(a => a + 1); }}>{m('retry')}</Button>} />;
  if (!projects) return <Skeleton active paragraph={{ rows: 3 }} />;

  const candidates = dialog ? (dialog.kind === 'manager' ? managerCandidates(members, dialog.project, me) : ownerCandidates(members, dialog.project)) : [];
  // Said once above the list rather than in a tooltip on every disabled button: with one active owner nothing can move.
  const soleOwner = mayTransfer && projects.length > 0 && projects.every(project => !ownerCandidates(members, project).length);
  const canOpen = (id: string) => organization.myRole === 'owner' || !!openable?.has(id);

  return (
    <div className="space-y-2">
      <p className="text-sm text-[var(--at-muted)]">{m(mayTransfer ? 'projectsIntroOwner' : 'projectsIntroAdmin')}</p>
      {soleOwner && <Alert type="info" showIcon title={m('noOtherOwnerNote')} />}
      {!projects.length ? <div className={featurePanel}><Empty description={m('noProjects')} /></div> : (
        <ul className={`${featurePanel} divide-y divide-[var(--at-line)]`} aria-label={m('projectsTab')}>
          {projects.map(project => {
            const noOwnerTarget = !ownerCandidates(members, project).length;
            return (
              <li key={project.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 space-y-1">
                  {canOpen(project.id)
                    ? <Link to={`/workspace/${encodeURIComponent(project.id)}`} className="font-medium hover:text-[var(--at-link)] break-words">{project.name}</Link>
                    : <Tooltip title={m('metadataOnly')}><span className="font-medium break-words">{project.name}</span></Tooltip>}
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--at-muted)]">
                    <span className="inline-flex items-center gap-1"><Crown size={12} />{m('ownerIs', { name: project.owner.name })}{project.owner.userId === userId && ` ${m('you')}`}</span>
                    <span className="inline-flex items-center gap-1"><UserCog size={12} />
                      {project.managers.length ? m('managersAre', { names: project.managers.map(x => x.name).join(', ') }) : m('noManager')}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {project.status && (() => { const status = statusView(project.status); return <Tag color={status.color}>{status.label}</Tag>; })()}
                  <Button size="small" onClick={() => open('manager', project)}>{m('assignManager')}</Button>
                  {mayTransfer && (
                    <Tooltip title={noOwnerTarget && !soleOwner ? m('noOtherOwner') : undefined}>
                      <Button size="small" disabled={noOwnerTarget} onClick={() => open('owner', project)}>{m('transferOwner')}</Button>
                    </Tooltip>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-[var(--at-muted)]">{m('ownerHint')}</p>

      <Modal
        title={dialog ? m(dialog.kind === 'manager' ? 'assignTitle' : 'transferTitle', { project: dialog.project.name }) : ''}
        open={!!dialog} onCancel={() => setDialog(null)} onOk={save} okText={m(dialog?.kind === 'owner' ? 'transfer' : 'assign')}
        okButtonProps={{ disabled: !chosen }} confirmLoading={saving} destroyOnHidden
      >
        <p className="mb-3 text-sm text-[var(--at-muted)]">{dialog && m(dialog.kind === 'manager' ? 'assignBody' : 'transferBody', { owner: dialog.project.owner.name })}</p>
        {candidates.length ? (
          <Select className="w-full" showSearch optionFilterProp="label" value={chosen} onChange={setChosen} placeholder={m('choosePerson')}
            aria-label={m('choosePerson')}
            options={candidates.map(x => ({ value: x.userId, label: `${x.name} · ${x.email}` }))} />
        ) : <Alert type="info" showIcon title={m(dialog?.kind === 'owner' ? 'noOtherOwner' : 'noCandidates')} />}
      </Modal>
    </div>
  );
}
