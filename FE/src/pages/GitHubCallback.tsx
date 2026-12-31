import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/auth-context';
import { AuthRequestError, exchangeGitHubTicket } from '@/auth/requests';
import { loginDestination } from '@/auth/permissions';
import { canRetryGitHub, githubFailure, githubFailureText, startGitHubSignIn, takeKeptSignIn, type GitHubFailure } from '@/features/github-sign-in';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'GitHub sign-in', titleFailed: 'You are not signed in yet', completing: 'Completing your sign-in…',
  password: 'Sign in with email and password', again: 'Try GitHub again', forgot: 'Forgot password',
}, {
  title: 'Đăng nhập bằng GitHub', titleFailed: 'Bạn chưa đăng nhập được', completing: 'Đang hoàn tất đăng nhập…',
  password: 'Đăng nhập bằng email và mật khẩu', again: 'Thử lại với GitHub', forgot: 'Quên mật khẩu',
});

/** A failure with a known reason; anything else keeps its own message. */
class GitHubSignInError extends Error {
  reason: GitHubFailure;
  constructor(reason: GitHubFailure) { super(githubFailureText(reason).text); this.reason = reason; }
}
type Problem = { text: string; next: string | null; retry: boolean };
const problemOf = (cause: unknown): Problem => {
  const reason = cause instanceof GitHubSignInError ? cause.reason : cause instanceof AuthRequestError && cause.code === 'COOKIE_MISSING' ? 'cookie' : null;
  if (reason) return { ...githubFailureText(reason), retry: canRetryGitHub(reason) };
  return { text: cause instanceof Error ? cause.message : githubFailureText('failed').text, next: null, retry: true };
};

export default function GitHubCallback() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const task = useRef<Promise<string> | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  // Kept for another try: where the person was going, and whether to stay signed in.
  const kept = useRef<{ rememberMe: boolean; from?: string }>({ rememberMe: false });
  const m = useMessages(MSG);
  useEffect(() => {
    let active = true;
    if (!task.current) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      window.history.replaceState(null, '', window.location.pathname);
      task.current = (async () => {
        const failure = params.get('error');
        const { secret, ...preferences } = takeKeptSignIn();
        kept.current = preferences;
        if (failure) throw new GitHubSignInError(githubFailure(failure));
        const code = params.get('code');
        if (!code) throw new GitHubSignInError('invalid_state');
        const tokens = await exchangeGitHubTicket(code, secret);
        const user = await signIn(tokens, preferences.rememberMe);
        return loginDestination(user.role, preferences.from);
      })();
    }
    task.current.then(path => { if (active) navigate(path, { replace: true }); }, cause => {
      if (active) setProblem(problemOf(cause));
    });
    return () => { active = false; };
  }, [navigate, signIn]);
  const retry = () => { startGitHubSignIn(kept.current).catch(() => setProblem({ ...githubFailureText('failed'), retry: false })); };
  return <main className="min-h-screen bg-[var(--at-page)] text-[var(--at-text-strong)] flex flex-col items-center justify-center gap-6 p-8">
    <h1 className="text-2xl font-semibold">{problem ? m('titleFailed') : m('title')}</h1>
    <div role={problem ? 'alert' : 'status'} className="max-w-lg space-y-3 text-center text-[var(--at-muted)]">
      <p>{problem?.text ?? m('completing')}</p>
      {problem?.next && <p className="text-sm">{problem.next}</p>}
    </div>
    {problem && <div className="flex flex-wrap items-center justify-center gap-4">
      <Link to="/login" state={{ from: kept.current.from }} className="bg-[var(--at-fill)] px-5 py-3 text-sm font-bold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]">{m('password')}</Link>
      {problem.retry && <button type="button" onClick={retry} className="border border-[var(--at-line)] px-5 py-3 text-sm text-[var(--at-text-strong)] hover:border-[var(--at-accent)]">{m('again')}</button>}
      <Link to="/forgot-password" className="text-sm text-[var(--at-link)] underline">{m('forgot')}</Link>
    </div>}
  </main>;
}
