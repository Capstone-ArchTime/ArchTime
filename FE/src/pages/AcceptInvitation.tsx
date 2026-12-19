import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Alert, Button, Skeleton } from 'antd';
import { MailPlus } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/auth/auth-context';
import { acceptInvitation, declineInvitation, InvitationError, joinedWorkspacePath, mayBeInvitedAddress, previewInvitation } from '@/features/invitations';
import type { InvitationPreview } from '@/features/invitations';
import { projectRoleLabel } from '@/features/role-labels';
import { formatDate } from '@/i18n/format';
import { defineMessages, message, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  incomplete: 'This invitation link is incomplete. Open it again from your email.', pageTitle: 'Workspace invitation · ArchTime', failed: 'The invitation could not be answered.',
  joined: 'You joined the workspace', joinedName: 'You joined {name}', nowRole: 'You are now a {role} of this workspace.',
  nextSteps: 'Start on its page: it shows the architecture and, when a mentor gives you a learning path, where to continue.',
  openWorkspace: 'Open the workspace', openNamed: 'Open {name}', allWorkspaces: 'All your workspaces',
  declined: 'Invitation declined', declinedBody: 'You will not be added to the workspace. Ask its owner for a new invitation if you change your mind.',
  backDashboard: 'Back to your dashboard', homePage: 'Go to the home page', invited: "You've been invited to a workspace",
  invitedTo: "You've been invited to {name}", invitedBy: '{inviter} invited you to {name}',
  roleLine: 'Role: {role}', answerBy: 'Answer by {date}',
  invitedBody: 'Accept to join it with the role your invitation gives you. The invitation belongs to the email address it was sent to.',
  invitedBodySignedOut: 'Accept to join it with the role your invitation gives you. The invitation belongs to the email address it was sent to: sign in with that address to accept it.',
  signInAs: 'Sign in with {hint} to accept it: the invitation belongs to that address.',
  otherAddress: 'You are signed in as {email}, but this invitation was sent to {hint}. Sign out and sign in with that address to accept it.',
  expired: 'This invitation expired on {date}.', expiredAsk: 'Ask {inviter} for a new one.', expiredAskOwner: 'Ask the workspace owner or a project manager for a new one.',
  gone: 'This invitation was not found. It may have been accepted, declined or cancelled already.',
  needsAccount: 'Use the email address the invitation was sent to: {create} or {signIn} with it, and you will come back here.', createAccount: 'create an account', signInLower: 'sign in',
  accept: 'Accept invitation', signInToAccept: 'Sign in to accept', decline: 'Decline', backSignIn: 'Back to sign in',
}, {
  incomplete: 'Liên kết mời này không đầy đủ. Hãy mở lại từ email.', pageTitle: 'Lời mời tham gia · ArchTime', failed: 'Không phản hồi được lời mời.',
  joined: 'Bạn đã tham gia không gian làm việc', joinedName: 'Bạn đã tham gia {name}', nowRole: 'Bạn hiện là {role} của không gian làm việc này.',
  nextSteps: 'Hãy bắt đầu từ trang của nó: ở đó có kiến trúc và, khi mentor giao lộ trình học, chỗ để học tiếp.',
  openWorkspace: 'Mở không gian làm việc', openNamed: 'Mở {name}', allWorkspaces: 'Mọi không gian làm việc của bạn',
  declined: 'Đã từ chối lời mời', declinedBody: 'Bạn sẽ không được thêm vào không gian làm việc. Nếu đổi ý, hãy xin chủ sở hữu một lời mời mới.',
  backDashboard: 'Quay về Tổng quan', homePage: 'Về trang chủ', invited: 'Bạn được mời vào một không gian làm việc',
  invitedTo: 'Bạn được mời vào {name}', invitedBy: '{inviter} mời bạn vào {name}',
  roleLine: 'Vai trò: {role}', answerBy: 'Trả lời trước {date}',
  invitedBody: 'Chấp nhận để tham gia với vai trò ghi trong lời mời. Lời mời thuộc về địa chỉ email đã nhận nó.',
  invitedBodySignedOut: 'Chấp nhận để tham gia với vai trò ghi trong lời mời. Lời mời thuộc về địa chỉ email đã nhận nó: hãy đăng nhập bằng địa chỉ đó để chấp nhận.',
  signInAs: 'Hãy đăng nhập bằng {hint} để chấp nhận: lời mời thuộc về địa chỉ đó.',
  otherAddress: 'Bạn đang đăng nhập bằng {email}, nhưng lời mời được gửi tới {hint}. Hãy đăng xuất rồi đăng nhập bằng địa chỉ đó để chấp nhận.',
  expired: 'Lời mời này đã hết hạn ngày {date}.', expiredAsk: 'Hãy xin {inviter} một lời mời mới.', expiredAskOwner: 'Hãy xin chủ sở hữu hoặc quản lý dự án một lời mời mới.',
  gone: 'Không tìm thấy lời mời này. Có thể nó đã được chấp nhận, từ chối hoặc huỷ.',
  needsAccount: 'Hãy dùng email đã nhận lời mời: {create} hoặc {signIn} bằng email đó, rồi bạn sẽ quay lại đây.', createAccount: 'tạo tài khoản', signInLower: 'đăng nhập',
  accept: 'Chấp nhận lời mời', signInToAccept: 'Đăng nhập để chấp nhận', decline: 'Từ chối', backSignIn: 'Quay lại đăng nhập',
});

type State =
  | { step: 'ready' }
  | { step: 'busy'; action: 'accept' | 'decline' }
  | { step: 'accepted'; role: string; projectId: string }
  | { step: 'declined' }
  | { step: 'error'; message: string; needsAccount: boolean };

/** What the link says about itself: still loading, read, or gone (answered, cancelled or never there). */
type Preview = { status: 'loading' } | { status: 'ready'; invitation: InvitationPreview } | { status: 'gone' } | { status: 'unknown' };

/**
 * The page a workspace invitation email links to (/invitations/accept?token=…). It names the workspace and who invited,
 * read without answering; nothing happens until the person chooses: mail scanners open links on their own, and opening
 * the link must not accept or decline it. Once accepted, the person goes straight to that workspace.
 */
export default function AcceptInvitation() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { pathname, search } = useLocation();
  /** Where sign-in (or sign-up) returns to, with the token, so the person can accept right after. */
  const here = `${pathname}${search}`;
  const { user } = useAuth();
  const [state, setState] = useState<State>(token ? { step: 'ready' } : { step: 'error', message: message(MSG, 'incomplete'), needsAccount: false });
  const [preview, setPreview] = useState<Preview>(token ? { status: 'loading' } : { status: 'unknown' });
  const m = useMessages(MSG);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const pageTitle = m('pageTitle');
  useEffect(() => { document.title = pageTitle; }, [pageTitle]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    previewInvitation(token, controller.signal)
      .then(invitation => setPreview({ status: 'ready', invitation }))
      // A link that is gone is said so at once; any other failure leaves the buttons, and the answer itself will tell.
      .catch(cause => { if (!controller.signal.aborted) setPreview(cause instanceof InvitationError && cause.status === 404 ? { status: 'gone' } : { status: 'unknown' }); });
    return () => controller.abort();
  }, [token]);

  async function answer(action: 'accept' | 'decline') {
    const controller = new AbortController(); request.current = controller;
    setState({ step: 'busy', action });
    try {
      if (action === 'accept') {
        const joined = await acceptInvitation(token, controller.signal);
        setState({ step: 'accepted', role: joined.role, projectId: joined.projectId });
      } else { await declineInvitation(token, controller.signal); setState({ step: 'declined' }); }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setState({ step: 'error', message: cause instanceof Error ? cause.message : m('failed'), needsAccount: cause instanceof InvitationError && cause.needsAccount });
    }
  }

  const busy = state.step === 'busy';
  const invitation = preview.status === 'ready' ? preview.invitation : null;
  const name = invitation?.projectName;
  const wrongAddress = !!(user && invitation && !mayBeInvitedAddress(user.email, invitation.emailHint));
  const closed = preview.status === 'gone' || !!invitation?.expired;
  const heading = invitation ? (invitation.inviterName ? m('invitedBy', { inviter: invitation.inviterName, name: invitation.projectName }) : m('invitedTo', { name: invitation.projectName })) : m('invited');
  const body = invitation?.emailHint && !user ? m('signInAs', { hint: invitation.emailHint }) : m(user ? 'invitedBody' : 'invitedBodySignedOut');

  return <main className="min-h-dvh bg-[var(--at-page)] flex items-center justify-center p-5">
    <div className="w-full max-w-md"><Logo className="mb-10" /><div className="border border-[var(--at-line)] bg-[var(--at-panel)] p-6 sm:p-8 rounded-lg">
      <MailPlus size={30} className="text-[var(--at-link)] mb-5" aria-hidden="true" />
      {state.step === 'accepted' ? <>
        <h1 className="text-2xl font-semibold mb-3 break-words">{name ? m('joinedName', { name }) : m('joined')}</h1>
        <p className="text-sm text-[var(--at-muted)] leading-relaxed mb-2">{m('nowRole', { role: projectRoleLabel(state.role).toLowerCase() })}</p>
        <p className="text-sm text-[var(--at-muted)] leading-relaxed mb-6">{m('nextSteps')}</p>
        <Link to={joinedWorkspacePath(state.projectId)}><Button type="primary" block size="large">{name ? m('openNamed', { name }) : m('openWorkspace')}</Button></Link>
        <Link to="/projects" className="block text-center text-sm text-[var(--at-muted)] hover:text-[var(--at-text-strong)] mt-5">{m('allWorkspaces')}</Link>
      </> : state.step === 'declined' ? <>
        <h1 className="text-2xl font-semibold mb-3">{m('declined')}</h1>
        <p className="text-sm text-[var(--at-muted)] leading-relaxed mb-6">{m('declinedBody')}</p>
        <Link to={user ? '/dashboard' : '/'} className="block text-center text-sm text-[var(--at-muted)] hover:text-[var(--at-text-strong)]">{user ? m('backDashboard') : m('homePage')}</Link>
      </> : <>
        <h1 className="text-2xl font-semibold mb-3 break-words">{heading}</h1>
        {invitation && <p className="text-sm text-[var(--at-text)] mb-3">
          {m('roleLine', { role: projectRoleLabel(invitation.role) })}
          {invitation.expiresAt && !invitation.expired && <span className="text-[var(--at-muted)]"> · {m('answerBy', { date: formatDate(invitation.expiresAt) })}</span>}
        </p>}
        {preview.status === 'loading' ? <Skeleton active title={false} paragraph={{ rows: 2 }} className="mb-6" />
          : !closed && <p className="text-sm text-[var(--at-muted)] leading-relaxed mb-6">{body}</p>}
        {preview.status === 'gone' && <Alert type="warning" showIcon className="mb-5" title={m('gone')} />}
        {invitation?.expired && <Alert type="warning" showIcon className="mb-5" title={m('expired', { date: formatDate(invitation.expiresAt) })}
          description={invitation.inviterName ? m('expiredAsk', { inviter: invitation.inviterName }) : m('expiredAskOwner')} />}
        {wrongAddress && !closed && user && invitation && <Alert type="warning" showIcon className="mb-5" title={m('otherAddress', { email: user.email, hint: invitation.emailHint })} />}
        {state.step === 'error' && <Alert type="error" showIcon role="alert" className="mb-5" title={state.message}
          description={state.needsAccount ? <span>{m.rich('needsAccount', { create: <Link key="c" to="/register" state={{ from: here }}>{m('createAccount')}</Link>, signIn: <Link key="s" to="/login" state={{ from: here }}>{m('signInLower')}</Link> })}</span> : undefined} />}
        {token && !closed && <div className="flex gap-3">
          {user
            ? <Button type="primary" size="large" className="flex-1" loading={busy && state.action === 'accept'} disabled={busy || wrongAddress} onClick={() => void answer('accept')}>{m('accept')}</Button>
            : <Link to="/login" state={{ from: here }} className="flex-1"><Button type="primary" size="large" block disabled={busy}>{m('signInToAccept')}</Button></Link>}
          {/* Signed in as someone else, declining would answer another person's invitation for them. */}
          {!wrongAddress && <Button size="large" loading={busy && state.action === 'decline'} disabled={busy} onClick={() => void answer('decline')}>{m('decline')}</Button>}
        </div>}
        <Link to={user ? '/dashboard' : '/login'} className="block text-center text-sm text-[var(--at-muted)] hover:text-[var(--at-text-strong)] mt-5">{user ? m('backDashboard') : m('backSignIn')}</Link>
      </>}
    </div></div>
  </main>;
}
