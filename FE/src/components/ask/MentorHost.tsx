import LauncherSpot from './LauncherSpot';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/auth-context';
import ReaderHost from '@/components/reader/ReaderHost';
import { useReaderRequest } from '@/components/reader/use-reader-request';
import { fetchMentorAccess, isDockShortcut } from '@/features/ask-ai';
import type { MentorAccess } from '@/features/ask-ai';
import { AskAiContext, MentorPanelContext } from '@/features/ask-ai-context';
import type { AskAiApi, MentorPage, MentorPanelApi } from '@/features/ask-ai-context';
import { mentorStore } from '@/features/mentor-store';
import { currentProjectId, navPathOf } from '@/features/project-switcher';

const AskAiDock = lazy(() => import('./AskAiDock'));

/** Below this width the panel is a sheet over the page (Tailwind's `md`, as in AskAiDock). */
const isPhone = () => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767.98px)').matches;

/**
 * The AI mentor of the workspace on the page: one panel for the whole app, beside the page and above its routes, so a
 * conversation goes on from page to page. Pages ask through useAskAi() and say what they show with useMentorPage().
 */
export default function MentorHost({ children }: { children: ReactNode }) {
  const { user, loading, error } = useAuth();
  const { pathname, search } = useLocation();
  const userId = user?.id ?? null;
  const projectId = userId ? currentProjectId(pathname, search) : '';
  const fullScreen = navPathOf(pathname) === '/insights';

  // A session being checked again (another tab renewed it, the network blinked) is not a sign-out.
  const waiting = !userId && (loading || !!error);
  useLayoutEffect(() => { if (!waiting) mentorStore.setAccount(userId); }, [userId, waiting]);
  useLayoutEffect(() => { if (!waiting) mentorStore.setRoute(projectId, pathname, fullScreen); }, [projectId, pathname, fullScreen, waiting]);

  const [checked, setChecked] = useState<{ key: string; access: MentorAccess } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = userId && projectId ? `${userId}|${projectId}` : '';
  useEffect(() => {
    if (!key) { setChecked(null); return; }
    const controller = new AbortController();
    void fetchMentorAccess(projectId, controller.signal).then(access => { if (!controller.signal.aborted) setChecked({ key, access }); });
    return () => controller.abort();
  }, [key, projectId, attempt]);
  const access: MentorAccess = checked && checked.key === key ? checked.access : 'loading';
  const canAsk = !!key && access === 'yes';

  // Open or not belongs to one account: the next one to sign in here starts with it closed.
  const [openFor, setOpenFor] = useState<string | null>(null);
  useEffect(() => { if (!userId && !waiting) setOpenFor(null); }, [userId,waiting]);
  const open = !!userId && openFor === userId;
  const [mode, setMode] = useState<'chat' | 'evidence'>('chat');
  const [diagrams, setDiagrams] = useState(0);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [page, setPage] = useState<MentorPage | null>(null);
  const hasEvidence = diagrams > 0;
  const shownMode = hasEvidence && (mode === 'evidence' || !canAsk) ? 'evidence' : 'chat';
  const usable = canAsk || hasEvidence || access === 'error';

  const toggle = useCallback(() => setOpenFor(now => (now === userId ? null : userId)), [userId]);
  const close = useCallback(() => setOpenFor(null), []);
  const stepAside = useCallback(() => { if (isPhone()) setOpenFor(null); }, []);
  const showEvidence = useCallback(() => { setMode('evidence'); setOpenFor(userId); }, [userId]);
  const addEvidence = useCallback(() => { setDiagrams(n => n + 1); return () => setDiagrams(n => n - 1); }, []);
  const retryAccess = useCallback(() => { setChecked(null); setAttempt(n => n + 1); }, []);

  const ask = useMemo<AskAiApi | null>(() => (canAsk ? {
    open, toggle,
    ask: (focus, question) => {
      if (focus) mentorStore.setFocus(projectId, pathname, focus); else mentorStore.dropFocus(projectId);
      if (question !== undefined) mentorStore.setInput(projectId, question);
      setMode('chat');
      setOpenFor(userId);
    },
  } : null), [canAsk, open, toggle, projectId, pathname, userId]);

  // The full-screen page is the conversation itself: it has its own box, and no panel to open.
  useEffect(() => {
    if (!usable || fullScreen) return;
    const onKey = (e: KeyboardEvent) => { if (isDockShortcut(e)) { e.preventDefault(); if (!e.repeat) toggle(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [usable, fullScreen, toggle]);

  const panel = useMemo<MentorPanelApi>(() => ({
    projectId, access, fullScreen, open: open && usable && !fullScreen, mode: shownMode, hasEvidence, slot, setSlot, setMode, addEvidence, showEvidence, close, stepAside, retryAccess,
    page: page && page.path === pathname && page.projectId === projectId ? page : null, setPage,
  }), [projectId, access, fullScreen, open, usable, shownMode, hasEvidence, slot, addEvidence, showEvidence, close, stepAside, retryAccess, page, pathname]);

  // A document lies over the page (beside the panel), so the page under it takes no clicks or keys; next to the full-screen conversation both work.
  const reading = useReaderRequest(), covered = !!reading && reading.projectId === projectId && !!userId && !fullScreen;

  return <MentorPanelContext.Provider value={panel}>
    <AskAiContext.Provider value={ask}>
      {/* The page keeps its place in the tree whether the panel is open or not, so opening it never reloads the page. */}
      <div className="flex w-full min-w-0">
        {!panel.open && !fullScreen && usable && !covered && <LauncherSpot bottom={pathname.startsWith('/workspace/') ? 64 : 20} />}
        <div className="min-w-0 flex-1" inert={covered}>{children}</div>
        <ReaderHost userId={userId} waiting={waiting} projectId={projectId} pathname={pathname} split={fullScreen} />
        {panel.open && <Suspense fallback={null}><AskAiDock key={key} canAsk={canAsk || access === 'error'} /></Suspense>}
      </div>
    </AskAiContext.Provider>
  </MentorPanelContext.Provider>;
}
