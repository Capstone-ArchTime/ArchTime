import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import type { AskFocus, AskView, MentorAccess } from './ask-ai';
import { mentorStore } from './mentor-store';

/** What a page inside a workspace can do with the AI mentor's panel. */
export interface AskAiApi {
  /** Opens the panel on something (null: the workspace as a whole), with a question ready to send when given. */
  ask(focus: AskFocus | null, question?: string): void;
  toggle(): void;
  open: boolean;
}

export const AskAiContext = createContext<AskAiApi | null>(null);

/** The mentor of the workspace on the page; null outside one (samples, the C4 demo) and for who may not ask, where nothing offers to. */
export const useAskAi = () => useContext(AskAiContext);

/** What a page tells the panel beside it. */
export interface MentorPage { projectId: string; path: string; view?: AskView; name?: string }

/** The panel itself: one for the whole app (components/ask/MentorHost). */
export interface MentorPanelApi {
  projectId: string;
  access: MentorAccess;
  /** The page is the full-screen conversation, which has no panel beside it. */
  fullScreen: boolean;
  open: boolean;
  mode: 'chat' | 'evidence';
  /** A diagram on the page offers its evidence. */
  hasEvidence: boolean;
  /** Where that evidence is drawn while it is shown. */
  slot: HTMLElement | null;
  setSlot(element: HTMLElement | null): void;
  setMode(mode: 'chat' | 'evidence'): void;
  /** A diagram that has evidence says so while it is on the page. */
  addEvidence(): () => void;
  showEvidence(): void;
  close(): void;
  /** On a phone the panel lies over the page: it steps aside to show something there. Beside the page it stays. */
  stepAside(): void;
  retryAccess(): void;
  page: MentorPage | null;
  setPage(page: MentorPage | null): void;
}

export const MentorPanelContext = createContext<MentorPanelApi | null>(null);
export const useMentorPanel = () => useContext(MentorPanelContext);

/** The conversation of a workspace, wherever it is shown. */
export const useMentorSession = (projectId: string) => useSyncExternalStore(mentorStore.subscribe, () => mentorStore.get(projectId));

/** Tells the panel what this page shows. Another snapshot drops an element chosen on the one before. */
export function useMentorPage({ projectId, view, name, snapshotId, snapshotLabel }: { projectId?: string; view?: AskView; name?: string; snapshotId?: string; snapshotLabel?: string }) {
  const setPage = useMentorPanel()?.setPage, path = useLocation().pathname;
  useEffect(() => {
    if (!setPage || !projectId) return;
    setPage({ projectId, path, view, name });
    return () => setPage(null);
  }, [setPage, projectId, path, view, name]);
  useEffect(() => { if (projectId) mentorStore.setSnapshot(projectId, path, snapshotId, snapshotLabel); }, [projectId, path, snapshotId, snapshotLabel]);
}
