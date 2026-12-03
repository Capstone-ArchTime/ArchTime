import { Component, lazy, Suspense, useContext } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '@/auth/auth-context';
import { roleHome } from '@/auth/permissions';
import { defineMessages, message } from '@/i18n/define';

// Loaded only when a page fails, so the frame of the app does not weigh on the first load.
const DashboardLayout = lazy(() => import('./layout/DashboardLayout'));

const MSG = defineMessages({
  title: 'This page could not load',
  body: 'Check your connection and reload the page. Your saved workspace data is still available.',
  reload: 'Reload page',
  home: 'Go to home',
  myHome: 'Go to my dashboard',
  technical: 'Technical details',
}, {
  title: 'Không tải được trang này',
  body: 'Hãy kiểm tra kết nối và tải lại trang. Dữ liệu đã lưu của bạn vẫn còn nguyên.',
  reload: 'Tải lại trang',
  home: 'Về trang chủ',
  myHome: 'Về trang của tôi',
  technical: 'Chi tiết kỹ thuật',
});
type Key = Parameters<typeof message<typeof MSG.en>>[1];
const m = (key: Key) => message(MSG, key);

/** A page whose code changed on the server since the app was opened (a new build, or Vite optimizing again) cannot load its chunk; one reload fixes that. */
const isChunkLoadError = (error: unknown): boolean =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|Outdated Optimize Dep/i
    .test(error instanceof Error ? `${error.name} ${error.message}` : String(error));
const RELOADED_KEY = 'archtime.chunk-reload';

function Notice({ error, home, inApp = false }: { error: Error | null; home: ReactNode; inApp?: boolean }) {
  // Inside the app the layout already has the page's h1.
  const Heading = inApp ? 'h2' : 'h1';
  return <div role="alert" className="max-w-lg w-full border border-[var(--at-line)] bg-[var(--at-panel)] p-8">
    <p className="text-xs uppercase tracking-widest text-[var(--at-link)] mb-4">ArchTime</p>
    <Heading className="text-2xl font-semibold mb-3">{m('title')}</Heading>
    <p className="text-sm text-[var(--at-muted)] leading-relaxed mb-6">{m('body')}</p>
    <div className="flex flex-wrap items-center gap-5">
      <button type="button" onClick={() => window.location.reload()} className="bg-[var(--at-fill)] hover:bg-[var(--at-fill-hover)] text-[var(--at-on-fill)] px-5 py-3 rounded font-semibold">{m('reload')}</button>
      {home}
    </div>
    {error?.message && <details className="mt-6 text-xs text-[var(--at-muted)]">
      <summary className="cursor-pointer">{m('technical')}</summary>
      <pre className="mt-2 whitespace-pre-wrap break-words font-mono">{error.message}</pre>
    </details>}
  </div>;
}

const homeLink = 'text-sm text-[var(--at-muted)] hover:text-[var(--at-text)] underline';

/** A failed page inside the app: a signed-in person keeps the sidebar and header and is offered their own home, not the landing page. */
function InAppFailure({ error }: { error: Error | null }) {
  const user = useContext(AuthContext)?.user;
  if (!user) return <main className="min-h-dvh bg-[var(--at-page)] flex items-center justify-center p-6"><Notice error={error} home={<Link to="/" className={homeLink}>{m('home')}</Link>} /></main>;
  const notice = <Notice inApp error={error} home={<Link to={roleHome[user.role]} className={homeLink}>{m('myHome')}</Link>} />;
  return <Suspense fallback={<main className="min-h-dvh bg-[var(--at-page)] flex items-center justify-center p-6">{notice}</main>}>
    <DashboardLayout><div className="flex justify-center py-10">{notice}</div></DashboardLayout>
  </Suspense>;
}

/**
 * Catches a page that throws. `inApp` is for the boundary inside the router and the sign-in state; the outer one, around
 * everything, has neither and offers the landing page.
 */
export default class PageErrorBoundary extends Component<{ children: ReactNode; inApp?: boolean }, { error: Error | null; failed: boolean }> {
  state = { error: null as Error | null, failed: false };
  static getDerivedStateFromError(error: unknown) { return { failed: true, error: error instanceof Error ? error : new Error(String(error)) }; }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[ArchTime] page failed', error, info.componentStack);
    if (!isChunkLoadError(error)) return;
    // Reload once for this address; if it fails again the notice stays, so a broken build cannot loop.
    try {
      if (sessionStorage.getItem(RELOADED_KEY) === window.location.href) return;
      sessionStorage.setItem(RELOADED_KEY, window.location.href);
    } catch { return; }
    window.location.reload();
  }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.inApp) return <InAppFailure error={this.state.error} />;
    return <main className="min-h-dvh bg-[var(--at-page)] flex items-center justify-center p-6">
      <Notice error={this.state.error} home={<a href="/" className={homeLink}>{m('home')}</a>} />
    </main>;
  }
}
