import { useEffect, useState } from 'react';
import { getLearnerPath, getMyPaths } from '@/features/onboarding-api';
import type { ReadingDocument } from '@/features/mentor-store';
import { pathDocuments } from '@/features/reader-store';
import type { ReaderDocument, ReaderRequest } from '@/features/reader-store';

export interface DocumentPath { siblings: readonly ReaderDocument[]; pathId?: string; stepId?: string; state: ReadingDocument['state'] }

/**
 * The learning path the open document is in, and the other documents there. The page that opened it may know; else the
 * person's own paths tell. The mentor reads a document only through such a path.
 */
export function useDocumentPath(request: ReaderRequest | null): DocumentPath {
  const projectId = request?.projectId ?? '', fileId = request?.document.fileId ?? '', pathId = request?.pathId;
  const has = (list?: readonly ReaderDocument[]) => !!list?.some(d => d.fileId === fileId);
  const known = pathId && has(request?.siblings) ? { list: request!.siblings!, pathId } : null;
  const [told, setTold] = useState<{ projectId: string; list: readonly ReaderDocument[]; pathId: string } | null>(null);
  const found = known ?? (told?.projectId === projectId && has(told.list) ? told : null);
  const key = JSON.stringify([projectId, fileId, pathId, request?.turn]);
  const [ended, setEnded] = useState<{ key: string; state: 'none' | 'failed' } | null>(null);
  const need = !!request && !found;
  useEffect(() => {
    if (!need) return;
    const controller = new AbortController(), { signal } = controller;
    void (async () => {
      const mine = (await getMyPaths(signal)).filter(p => p.projectId === projectId);
      mine.sort((a, b) => Number(b.pathId === pathId) - Number(a.pathId === pathId));
      let lost: unknown = null;
      for (const p of mine) {
        // One path that cannot be read does not hide the document in another.
        const list = await getLearnerPath(projectId, p.pathId, signal).then(({ path }) => pathDocuments(path.steps), cause => { lost = cause; return []; });
        if (signal.aborted) return;
        if (list.some(d => d.fileId === fileId)) { setTold({ projectId, list, pathId: p.pathId }); return; }
      }
      if (lost) throw lost;
      setEnded({ key, state: 'none' });
    })().catch(() => { if (!signal.aborted) setEnded({ key, state: 'failed' }); });
    return () => controller.abort();
  }, [need, key, projectId, fileId, pathId]);
  const inPath = !found && !!request?.inPath && !!pathId;
  return {
    siblings: found?.list ?? [], pathId: found?.pathId ?? (inPath ? pathId : undefined), stepId: found?.list.find(d => d.fileId === fileId)?.stepId,
    state: found || inPath ? 'ready' : ended?.key === key ? ended.state : 'finding',
  };
}
