import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, App, Button, Empty, Form, Input, Modal, Skeleton, Tag } from 'antd';
import { Building2, Plus } from 'lucide-react';
import FeaturePage, { featurePanel } from '@/components/FeaturePage';
import { DESCRIPTION_MAX, NAME_MAX, answerInvitation, checkDescription, checkOrganizationName, createOrganization, listMyInvitations, listOrganizations } from '@/features/organizations-api';
import type { Organization, OrganizationInvitation } from '@/features/organizations-api';
import { message as translate, useMessages } from '@/i18n/define';
import { startHref } from '@/features/workspace-start';
import { ORG } from './messages';

/** The organizations the signed-in account belongs to, and a way to start one. */
export default function Organizations() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<{ name: string; description?: string }>();
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [answering, setAnswering] = useState<string | null>(null);
  const [invitationsLoaded, setInvitationsLoaded] = useState(false);
  // ?invitation=<organization id>: a notification opened this invitation (notificationTarget).
  const [params, setParams] = useSearchParams();
  const wanted = params.get('invitation');
  const forget = () => setParams(p => { const next = new URLSearchParams(p); next.delete('invitation'); return next; }, { replace: true });
  const m = useMessages(ORG);

  useEffect(() => {
    const controller = new AbortController();
    listOrganizations(controller.signal)
      .then(list => setOrganizations([...list].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(ORG, 'loadListFailed')); });
    listMyInvitations(controller.signal).then(setInvitations).catch(() => { /* the list of organizations still shows */ })
      .finally(() => { if (!controller.signal.aborted) setInvitationsLoaded(true); });
    return () => controller.abort();
  }, [attempt]);

  // The invitation a notification opened: brought into view while it waits; once answered, its organization (or a word
  // that it is gone) instead of a page with nothing to accept.
  useEffect(() => {
    if (!wanted || !invitationsLoaded || organizations === null) return;
    if (invitations.some(i => i.organizationId === wanted)) {
      document.getElementById(`invitation-${wanted}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    forget();
    const joined = organizations.find(o => o.id === wanted);
    if (joined) {
      message.info(m('invitationAnswered', { name: joined.name }));
      navigate(`/organizations/${encodeURIComponent(joined.id)}`, { replace: true });
    } else message.warning(m('invitationGone'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, invitationsLoaded, organizations, invitations]);

  async function answer(invitation: OrganizationInvitation, accept: boolean) {
    setAnswering(invitation.organizationId);
    try {
      const { workspaceIds } = await answerInvitation(invitation.organizationId, accept);
      if (wanted === invitation.organizationId) forget();
      // N5: one answer, and the person lands where to start in the first workspace the invitation opened.
      const first = accept ? workspaceIds[0] : undefined;
      if (first) {
        const workspace = invitation.workspaces.find(w => w.projectId === first)?.name ?? '';
        message.success(m('joinedWorkspace', { name: invitation.organizationName, workspace }));
        navigate(startHref(first));
        return;
      }
      message.success(m(accept ? 'joined' : 'declined', { name: invitation.organizationName }));
      setInvitations(list => list.filter(i => i.organizationId !== invitation.organizationId));
      if (accept) setAttempt(a => a + 1);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('answerFailed'));
    } finally {
      setAnswering(null);
    }
  }

  async function create(values: { name: string; description?: string }) {
    setSaving(true);
    try {
      const org = await createOrganization({ name: values.name.trim(), description: values.description?.trim() || undefined });
      message.success(m('created', { name: org.name }));
      setCreating(false);
      form.resetFields();
      navigate(`/organizations/${encodeURIComponent(org.id)}`);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('createFailed'));
    } finally {
      setSaving(false);
    }
  }

  const retry = () => { setError(null); setOrganizations(null); setAttempt(a => a + 1); };

  return (
    <FeaturePage
      title={m('title')}
      description={m('intro')}
      details={<p>{m('details')}</p>}
      demo={false}
      actions={<Button type="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>{m('newOrg')}</Button>}
    >
      {invitations.length > 0 && (
        <ul className={`${featurePanel} mb-4 divide-y divide-[var(--at-line)]`} aria-label={m('invitations')}>
          {invitations.map(i => (
            <li key={i.organizationId} id={`invitation-${i.organizationId}`}
              className={`flex flex-wrap items-center justify-between gap-3 py-3${wanted === i.organizationId ? ' -mx-3 px-3 bg-[var(--at-accent)]/10 outline outline-1 outline-[var(--at-accent)]' : ''}`}>
              <div className="min-w-0">
                <p className="font-medium break-words">{m('invitationTo', { name: i.organizationName })}</p>
                <p className="text-xs text-[var(--at-muted)]">{m(i.role === 'owner' ? 'asOwner' : i.role === 'admin' ? 'asAdmin' : 'asMember')}{i.invitedBy ? m('from', { name: i.invitedBy }) : ''}{m('acceptNote')}</p>
                {i.workspaces.length > 0 && <p className="mt-1 text-xs text-[var(--at-text)]">{m('opensWorkspaces')}{' '}
                  {i.workspaces.map((w, n) => <span key={w.projectId}>{n > 0 && ', '}<strong>{w.name}</strong> ({m(w.role === 'project-maintainer' ? 'wsAsManager' : 'wsAsMember')}{w.pathTitle ? `, ${m('wsPath', { title: w.pathTitle })}` : ''})</span>)}
                </p>}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button type="primary" size="small" loading={answering === i.organizationId} onClick={() => answer(i, true)}>{m('accept')}</Button>
                <Button size="small" disabled={answering === i.organizationId} onClick={() => answer(i, false)}>{m('decline')}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error ? <Alert type="error" showIcon title={error} action={<Button size="small" onClick={retry}>{m('retry')}</Button>} />
        : !organizations ? <Skeleton active paragraph={{ rows: 3 }} />
        : !organizations.length ? (
          <div className={featurePanel}>
            <Empty description={m('noOrgs')}>
              <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>{m('newOrg')}</Button>
            </Empty>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {organizations.map(o => (
              <Link key={o.id} to={`/organizations/${encodeURIComponent(o.id)}`} className={`${featurePanel} block hover:border-[var(--at-accent)]/60 transition-colors`} aria-label={o.name}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-semibold break-words"><Building2 size={16} className="text-[var(--at-link)] shrink-0" />{o.name}</h3>
                  <span className="flex gap-1 shrink-0">
                    {o.suspension && <Tag color="red">{m('suspended')}</Tag>}
                    <Tag color={o.myRole === 'owner' ? 'blue' : o.myRole === 'admin' ? 'cyan' : undefined}>{m(o.myRole === 'owner' ? 'owner' : o.myRole === 'admin' ? 'admin' : 'member')}</Tag>
                  </span>
                </div>
                {o.description && <p className="mt-2 text-sm text-[var(--at-muted)] line-clamp-2">{o.description}</p>}
                <p className="mt-3 text-xs text-[var(--at-muted)]">{m('members', { count: o.memberCount })}</p>
              </Link>
            ))}
          </div>
        )}

      <Modal title={m('newOrg')} open={creating} onCancel={() => setCreating(false)} onOk={() => form.submit()} okText={m('create')} confirmLoading={saving} destroyOnHidden>
        <Form form={form} layout="vertical" onFinish={create} requiredMark={false}>
          <Form.Item name="name" label={m('name')} rules={[{ validator: (_, v) => { const p = checkOrganizationName(v ?? ''); return p ? Promise.reject(new Error(p)) : Promise.resolve(); } }]}>
            <Input maxLength={NAME_MAX} placeholder={m('namePlaceholder')} autoFocus />
          </Form.Item>
          <Form.Item name="description" label={m('descriptionOptional')} rules={[{ validator: (_, v) => { const p = checkDescription(v ?? ''); return p ? Promise.reject(new Error(p)) : Promise.resolve(); } }]}>
            <Input.TextArea rows={3} maxLength={DESCRIPTION_MAX} showCount placeholder={m('descriptionPlaceholder')} />
          </Form.Item>
          <p className="text-xs text-[var(--at-muted)]">{m('ownerNote')}</p>
        </Form>
      </Modal>
    </FeaturePage>
  );
}
