import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { setFilesOwner } from '@/features/reader-files';
import { mentorStore } from '@/features/mentor-store';
import { readerStore } from '@/features/reader-store';
import { useDocumentPath } from './use-document-path';
import { useReaderRequest } from './use-reader-request';
import { useMessages } from '@/i18n/define';
import { READER_MSG } from './messages';

const DocumentReader = lazy(() => import('./DocumentReader'));

function Message({ children }: { children: ReactNode }) {
  return <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-3 bg-[var(--at-panel-2)] text-sm text-[var(--at-muted)]">{children}</div>;
}
function Broken() {
  const m = useMessages(READER_MSG);
  return <Message><p role="alert">{m('failed')}</p><button type="button" onClick={() => readerStore.close()} className="text-[var(--at-link)] underline">{m('close')}</button></Message>;
}
/** The reader failing (its code not loading, say) is not the page failing. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Broken /> : this.props.children; }
}

/**
 * The open document, beside the page's panel. It belongs to the page it was opened from: another page, workspace or account
 * closes it. The full-screen conversation is the same one, larger, so there it stays, next to it.
 */
export default function ReaderHost({ userId, waiting, projectId, pathname, split }: { userId: string | null; waiting: boolean; projectId: string; pathname: string; split: boolean }) {
  const request = useReaderRequest();
  const m = useMessages(READER_MSG);
  useLayoutEffect(() => { if (!waiting && setFilesOwner(userId)) readerStore.close(); }, [userId, waiting]);
  const path = useRef(pathname);
  useLayoutEffect(() => {
    if (path.current !== pathname && !split) readerStore.close();
    path.current = pathname;
  }, [pathname, split]);
  const open = !!request && !!userId && request.projectId === projectId;
  useEffect(() => { if (request && !open && !waiting) readerStore.close(); }, [request, open, waiting]);

  // What is asked beside the document is about it: the mentor knows which one before the reader itself has loaded.
  const place = useDocumentPath(open ? request : null);
  const { fileId, name } = request?.document ?? {}, { state, pathId, stepId } = place, documents = place.siblings.length;
  useLayoutEffect(() => { if (open && fileId) mentorStore.setReading(projectId, { fileId, name: name ?? '', stepId }, state, pathId, documents); }, [open, projectId, fileId, name, stepId, state, pathId, documents]);
  useLayoutEffect(() => (open ? () => mentorStore.setReading(projectId, null) : undefined), [open, projectId]);

  // Closing gives the keyboard back to what opened the document.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => { const back = opener.current; requestAnimationFrame(() => { if (back?.isConnected) back.focus({ preventScroll: true }); }); };
  }, [open]);

  if (!open) return null;
  return <Guard>
    <Suspense fallback={split ? null : <Message><p role="status" className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{m('loading')}</p></Message>}>
      <DocumentReader request={request} userId={userId} split={split} place={place} />
    </Suspense>
  </Guard>;
}
