import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authRequest } from '@/auth/requests';
import { Logo } from '@/components/Logo';
import PasswordRequirements from '@/components/PasswordRequirements';
import { checkNewPassword } from '@/features/profile-validation';
import { startHref } from '@/features/workspace-start';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  pageTitle: 'Activate your account · ArchTime', title: 'Activate your account', titleDone: 'Account activated',
  intro: 'You were invited to an organization on ArchTime. Choose a password to activate your account.',
  invalidLink: 'This activation link is incomplete. Open the link from your invitation e-mail again.',
  mismatch: 'Passwords do not match.', failed: 'Please try again.', email: 'Email address', newPassword: 'Password', confirm: 'Confirm password',
  wait: 'Please wait...', activate: 'Activate account', doneNotice: 'Your account is active. Sign in with your email and new password; your invitations are on the Organizations page.',
  signIn: 'Sign in', doneJoined: 'Your account is active and you joined the organization. Sign in with your email and new password.',
  doneWorkspace: 'Your account is active and you joined the organization and its workspace. Sign in with your email and new password: "Start here" opens first.',
}, {
  pageTitle: 'Kích hoạt tài khoản · ArchTime', title: 'Kích hoạt tài khoản', titleDone: 'Đã kích hoạt tài khoản',
  intro: 'Bạn được mời vào một tổ chức trên ArchTime. Hãy đặt mật khẩu để kích hoạt tài khoản.',
  invalidLink: 'Liên kết kích hoạt không đầy đủ. Hãy mở lại liên kết trong email mời.',
  mismatch: 'Mật khẩu xác nhận không khớp.', failed: 'Hãy thử lại.', email: 'Địa chỉ email', newPassword: 'Mật khẩu', confirm: 'Xác nhận mật khẩu',
  wait: 'Vui lòng đợi...', activate: 'Kích hoạt tài khoản', doneNotice: 'Tài khoản đã kích hoạt. Hãy đăng nhập bằng email và mật khẩu mới; lời mời của bạn nằm ở trang Tổ chức.',
  signIn: 'Đăng nhập', doneJoined: 'Tài khoản đã kích hoạt và bạn đã tham gia tổ chức. Hãy đăng nhập bằng email và mật khẩu mới.',
  doneWorkspace: 'Tài khoản đã kích hoạt, bạn đã vào tổ chức và workspace của nó. Đăng nhập bằng email và mật khẩu mới: trang "Bắt đầu" sẽ mở trước.',
});

/** CF-05: someone invited to an organization without an account sets a password here, from the e-mailed link. */
export default function ActivateAccount() {
  const [params] = useSearchParams();
  const email = (params.get('email') ?? '').trim().slice(0, 254);
  const token = (params.get('token') ?? '').trim();
  const linkValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && /^[a-f0-9]{64}$/.test(token);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // What the server says it did (review C-09): it tells whether the invitation was really accepted.
  const [joined, setJoined] = useState(false);
  // N5: the workspace the invitation opened; signing in goes straight to its "Start here".
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const m = useMessages(MSG);
  useEffect(() => () => active.current?.abort(), []);
  const pageTitle = m('pageTitle');
  useEffect(() => { document.title = pageTitle; }, [pageTitle]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !linkValid) return;
    setError('');
    const rule = checkNewPassword(password);
    if (rule) { setError(rule); return; }
    if (password !== confirmPassword) { setError(m('mismatch')); return; }
    setBusy(true);
    const controller = new AbortController(); active.current = controller;
    try {
      const response = await authRequest('activate', { email, token, password, confirmPassword }, controller.signal);
      setJoined((response.acceptedInvitations ?? 0) > 0);
      setWorkspaceId(typeof response.workspaceId === 'string' && response.workspaceId ? response.workspaceId : null);
      setDone(true); setPassword(''); setConfirmPassword('');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : m('failed'));
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  const inputClass = 'w-full rounded border border-[var(--at-line)] bg-[var(--at-panel)] p-3 text-[var(--at-text-strong)]';
  return <main className="min-h-dvh bg-[var(--at-page)] text-[var(--at-text)] flex items-center justify-center p-6">
    <section className="w-full max-w-md space-y-6">
      <Logo />
      <h1 className="text-2xl font-bold">{done ? m('titleDone') : m('title')}</h1>
      {done && <p role="status" className="text-[var(--at-link)]">{workspaceId ? m('doneWorkspace') : joined ? m('doneJoined') : m('doneNotice')}</p>}
      {!done && !linkValid && <p role="alert" className="text-[var(--at-danger)]">{m('invalidLink')}</p>}
      {error && <p role="alert" className="text-[var(--at-danger)]">{error}</p>}
      {!done && linkValid && <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-sm text-[var(--at-muted)]">{m('intro')}</p>
        <label className="block">{m('email')}<input className={inputClass} type="email" autoComplete="email" value={email} disabled readOnly /></label>
        <div><label className="block">{m('newPassword')}<input className={inputClass} type="password" autoComplete="new-password" aria-describedby="activate-password-rules" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></label>
        <PasswordRequirements id="activate-password-rules" password={password} /></div>
        <label className="block">{m('confirm')}<input className={inputClass} type="password" autoComplete="new-password" value={confirmPassword} disabled={busy} onChange={e => setConfirmPassword(e.target.value)} /></label>
        <button disabled={busy} className="w-full rounded bg-[var(--at-fill)] hover:bg-[var(--at-fill-hover)] p-3 font-bold text-[var(--at-on-fill)] disabled:opacity-50">{busy ? m('wait') : m('activate')}</button>
      </form>}
      <Link className="block text-[var(--at-link)] hover:underline" to="/login" state={workspaceId ? { from: startHref(workspaceId) } : undefined}>{m('signIn')}</Link>
    </section>
  </main>;
}
