import { useEffect, useState } from 'react';
import { Alert, App, Button, Empty, Form, Input, Popconfirm, Select, Skeleton, Tag, Tooltip } from 'antd';
import { UserPlus } from 'lucide-react';
import { featurePanel } from '@/components/FeaturePage';
import { ApiError } from '@/api/client';
import { addMember, can as canDo, checkEmail, invitableWorkspaces, listMembers, listOrganizationProjects, memberActions, reactivateMember, removeMember, suspendMember, suspensionAction, updateMemberRole } from '@/features/organizations-api';
import type { InvitedWorkspace, Organization, OrganizationMember, OrganizationProject, OrganizationRole } from '@/features/organizations-api';
import InviteWorkspaces from './InviteWorkspaces';
import { Details } from '@/components/PageHeader';
import { formatDate } from '@/i18n/format';
import { message as translate, useMessages } from '@/i18n/define';
import { ORG } from './messages';

/**
 * Members of an organization. Owners and Admins invite people by email (an Admin: as Members only) and remove or
 * suspend members (an Admin: Members only); only Owners change roles; anyone can leave. Leaving or being removed also
 * ends the person's roles in the organization's workspaces; a suspension only closes their access until reactivated.
 */
export default function MembersTab({ organization, userId, onCountChange, onLeft }: {
  organization: Organization;
  userId: string;
  onCountChange: (count: number) => void;
  onLeft: () => void;
}) {
  const { message } = App.useApp();
  const [members, setMembers] = useState<OrganizationMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form] = Form.useForm<{ email: string; role: OrganizationRole; workspaces?: InvitedWorkspace[] }>();
  // N5: the organization's workspaces, to open some of them with the invitation (and to name them on invited rows).
  const [projects, setProjects] = useState<OrganizationProject[]>([]);
  const m = useMessages(ORG);
  const ROLE_OPTIONS = [{ value: 'member', label: m('member') }, { value: 'admin', label: m('admin') }, { value: 'owner', label: m('owner') }];
  // RF-14: while suspended the server refuses every change except leaving (myActions is then org:read only).
  const suspended = !!organization.suspension;
  const manages = canDo(organization, 'org:members');
  // BR-ACC-10: an Admin's invitation is always for a Member; only Owners invite Admins and Owners.
  const inviteRoles = canDo(organization, 'org:roles') ? ROLE_OPTIONS : ROLE_OPTIONS.slice(0, 1);
  const me = { userId, role: suspended ? 'member' as const : organization.myRole };
  const invitable = suspended ? [] : invitableWorkspaces(projects, me);

  useEffect(() => {
    const controller = new AbortController();
    listMembers(organization.id, controller.signal)
      .then(list => setMembers([...list].sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner') || Number(a.status === 'suspended') - Number(b.status === 'suspended') || a.name.localeCompare(b.name))))
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(ORG, 'membersFailed')); });
    if (manages) listOrganizationProjects(organization.id, controller.signal).then(setProjects).catch(() => { /* inviting still works without workspaces */ });
    return () => controller.abort();
  }, [organization.id, attempt, manages]);

  // Only active people count as members; Owners and Admins also see invitations waiting for an answer and suspended members.
  const update = (next: OrganizationMember[]) => { setMembers(next); onCountChange(next.filter(x => x.status === 'active').length); };

  async function add(values: { email: string; role: OrganizationRole; workspaces?: InvitedWorkspace[] }) {
    setAdding(true);
    try {
      const workspaces = values.workspaces?.length ? values.workspaces : undefined;
      const added = await addMember(organization.id, { email: values.email.trim().toLowerCase(), role: values.role, ...(workspaces ? { workspaces } : {}) });
      update([...(members ?? []), added]);
      form.resetFields();
      message.success(m(added.role === 'owner' ? 'invitedAsOwner' : 'invitedAsMember', { name: added.name }));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('addFailed'));
    } finally {
      setAdding(false);
    }
  }

  async function changeRole(member: OrganizationMember, role: OrganizationRole) {
    setBusy(member.id);
    try {
      await updateMemberRole(organization.id, member.id, role);
      update((members ?? []).map(x => (x.id === member.id ? { ...x, role } : x)));
      message.success(m(role === 'owner' ? 'nowOwner' : 'nowMember', { name: member.name }));
    } catch (cause) {
      message.error(ownsProjects(cause) ?? (cause instanceof Error ? cause.message : m('roleFailed')));
    } finally {
      setBusy(null);
    }
  }

  async function remove(member: OrganizationMember, self: boolean) {
    setBusy(member.id);
    try {
      const { removedProjectMemberships, cancelledInvitations } = await removeMember(organization.id, member.id);
      const ended = (removedProjectMemberships ? m('rolesEnded', { count: removedProjectMemberships }) : '')
        + (cancelledInvitations ? m('invitationsWithdrawn', { count: cancelledInvitations }) : '');
      if (self) {
        message.success(m('youLeft', { name: organization.name, ended }));
        onLeft();
        return;
      }
      update((members ?? []).filter(x => x.id !== member.id));
      message.success(m('removed', { name: member.name, ended }));
    } catch (cause) {
      message.error(ownsProjects(cause) ?? (cause instanceof Error ? cause.message : m('removeFailed')));
    } finally {
      setBusy(null);
    }
  }

  async function toggleSuspension(member: OrganizationMember, action: 'suspend' | 'reactivate') {
    setBusy(member.id);
    try {
      const changed = action === 'suspend' ? await suspendMember(organization.id, member.id) : await reactivateMember(organization.id, member.id);
      update((members ?? []).map(x => (x.id === member.id ? { ...x, status: changed.status } : x)));
      message.success(m(action === 'suspend' ? 'suspendedDone' : 'reactivatedDone', { name: member.name }));
    } catch (cause) {
      message.error(ownsProjects(cause) ?? (cause instanceof Error ? cause.message : m(action === 'suspend' ? 'suspendFailed' : 'reactivateFailed')));
    } finally {
      setBusy(null);
    }
  }

  /**
   * An expired invitation holds no seat and cannot be accepted: inviting the same email again replaces it (the server
   * clears the expired one first). Offered only for a role the caller may invite with.
   */
  async function inviteAgain(member: OrganizationMember) {
    setBusy(member.id);
    try {
      const renewed = await addMember(organization.id, { email: member.email, role: member.role });
      update((members ?? []).map(x => (x.id === member.id ? renewed : x)));
      message.success(m('invitedAgain', { name: member.name }));
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('inviteAgainFailed'));
    } finally {
      setBusy(null);
    }
  }

  /** 409 OWNS_PROJECTS says where to go next: the Workspaces tab, where workspaces are given to another owner. */
  const ownsProjects = (cause: unknown) => (cause instanceof ApiError && cause.code === 'OWNS_PROJECTS' ? m('errOwnsProjects') : null);

  if (error) return <Alert type="error" showIcon title={error} action={<Button size="small" onClick={() => { setError(null); setMembers(null); setAttempt(a => a + 1); }}>{m('retry')}</Button>} />;
  if (!members) return <Skeleton active paragraph={{ rows: 3 }} />;

  return (
    <div className="space-y-4">
      {manages && (
        <div className={featurePanel}>
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><UserPlus size={16} className="text-[var(--at-link)]" />{m('addMember')}</h3>
          <Form form={form} layout="inline" onFinish={add} initialValues={{ role: 'member' }} className="flex flex-wrap gap-y-2">
            <Form.Item name="email" className="min-w-64 flex-1" rules={[{ validator: (_, v) => { const p = checkEmail(v ?? ''); return p ? Promise.reject(new Error(p)) : Promise.resolve(); } }]}>
              <Input type="email" placeholder={m('emailPlaceholder')} aria-label={m('emailLabel')} />
            </Form.Item>
            <Form.Item name="role"><Select options={inviteRoles} aria-label={m('role')} className="w-32" disabled={inviteRoles.length === 1} /></Form.Item>
            <Form.Item><Button type="primary" htmlType="submit" loading={adding}>{m('add')}</Button></Form.Item>
            {invitable.length > 0 && <Form.Item name="workspaces" className="!me-0 basis-full"><InviteWorkspaces workspaces={invitable} /></Form.Item>}
          </Form>
          <p className="mt-2 text-xs text-[var(--at-muted)]">{m('inviteHint')}</p>
          <Details className="mt-1" bodyClassName="text-xs"><p>{m('membersDetails')}</p></Details>
        </div>
      )}

      {!members.length ? <div className={featurePanel}><Empty description={m('noMembers')} /></div> : (
        <ul className={`${featurePanel} divide-y divide-[var(--at-line)]`} aria-label={m('membersTab')}>
          {members.map(member => {
            const self = member.userId === userId;
            const can = memberActions(members, member, me);
            const suspension = suspensionAction(members, member, me);
            return (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">{member.name}{self && <span className="ml-2 text-xs text-[var(--at-muted)]">{m('you')}</span>}
                    {member.status === 'invited' && (member.expired
                      ? <Tooltip title={m('invitationExpiredTip')}><Tag className="ml-2" color="red">{m('invitationExpired')}</Tag></Tooltip>
                      : <Tag className="ml-2" color="gold">{member.expiresAt ? m('invitedUntil', { date: formatDate(member.expiresAt) }) : m('invited')}</Tag>)}
                    {member.status === 'suspended' && <Tag className="ml-2" color="red">{m('suspendedMember')}</Tag>}</p>
                  <p className="text-xs text-[var(--at-muted)] break-all">{member.email}</p>
                  {member.status === 'invited' && member.workspaceIds.length > 0 && <p className="text-xs text-[var(--at-muted)]">
                    {m('opensWorkspaces')} {member.workspaceIds.map(id => projects.find(p => p.id === id)?.name ?? '…').join(', ')}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {can.changeRole ? (
                    <Select size="small" value={member.role} options={ROLE_OPTIONS} className="w-28" disabled={busy === member.id} aria-label={m('roleOf', { name: member.name })}
                      onChange={(role: OrganizationRole) => changeRole(member, role)} />
                  ) : (
                    <Tooltip title={can.reason}><Tag color={member.role === 'owner' ? 'blue' : member.role === 'admin' ? 'geekblue' : undefined}>{m(member.role)}</Tag></Tooltip>
                  )}
                  {suspension === 'suspend' && (
                    <Popconfirm title={m('suspendTitle', { name: member.name })} description={m('suspendBody')} okText={m('suspend')} okButtonProps={{ danger: true }}
                      onConfirm={() => toggleSuspension(member, 'suspend')}>
                      <Button size="small" loading={busy === member.id}>{m('suspend')}</Button>
                    </Popconfirm>
                  )}
                  {suspension === 'reactivate' && <Button size="small" loading={busy === member.id} onClick={() => toggleSuspension(member, 'reactivate')}>{m('reactivate')}</Button>}
                  {member.status === 'invited' && member.expired && manages && !suspended && member.email && inviteRoles.some(r => r.value === member.role) && (
                    <Button size="small" loading={busy === member.id} onClick={() => inviteAgain(member)}>{m('inviteAgain')}</Button>
                  )}
                  {can.remove && (
                    <Popconfirm title={m(member.status === 'invited' ? 'withdrawTitle' : 'removeTitle', { name: member.name })}
                      description={member.status === 'invited' ? m('withdrawBody') : m('removeBody')}
                      okText={member.status === 'invited' ? m('withdraw') : m('remove')} okButtonProps={{ danger: true }} onConfirm={() => remove(member, false)}>
                      <Button size="small" danger loading={busy === member.id}>{member.status === 'invited' ? m('withdraw') : m('remove')}</Button>
                    </Popconfirm>
                  )}
                  {can.leave && (
                    <Popconfirm title={m('leaveTitle', { name: organization.name })} description={m('leaveBody')} okText={m('leave')} okButtonProps={{ danger: true }} onConfirm={() => remove(member, true)}>
                      <Button size="small" danger loading={busy === member.id}>{m('leave')}</Button>
                    </Popconfirm>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
