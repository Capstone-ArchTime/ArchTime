// The last documents read, so going back to one does not fetch it again. In memory only, and of one account only.

import { onceMoreIfLost } from './lost-connection.ts';
import { previewMaterial } from './onboarding-api.ts';

const KEPT = 3;
let owner = '';
const files = new Map<string, Blob>();

/** Whose documents may be kept; another account, or none, starts with nothing of the one before. True when it is another. */
export function setFilesOwner(userId: string | null): boolean {
  if (owner === (userId ?? '')) return false;
  owner = userId ?? '';
  files.clear();
  return true;
}

export async function readPreview(projectId: string, fileId: string, signal: AbortSignal, load = previewMaterial): Promise<Blob> {
  const key = JSON.stringify([projectId, fileId]), asked = owner;
  const kept = files.get(key);
  if (kept) { files.delete(key); files.set(key, kept); return kept; }
  const blob = await onceMoreIfLost(() => load(projectId, fileId, signal), signal);
  // Not a PDF (an error page, a server without previews): not kept, so trying again asks again.
  if (await blob.slice(0, 1024).text().then(head => !head.includes('%PDF-'))) throw new NotAPdf();
  if (owner === asked) {
    files.set(key, blob);
    if (files.size > KEPT) files.delete(files.keys().next().value!);
  }
  return blob;
}

/** The server has nothing to turn Word files and decks into pages with: trying again cannot help, downloading does. */
export const cannotPreview = (error: unknown): boolean => {
  const e = error as { status?: number; reason?: string; raw?: string } | null;
  return e?.status === 503 && (e.reason === 'no_converter' || !e.reason && /^Document preview is not available on this server\b/.test(e.raw ?? ''));
};

export class NotAPdf extends Error { constructor() { super('not a PDF'); this.name = 'NotAPdf'; } }

/** What the reader says when the server already knows that the mentor cannot answer about documents here. */
export const documentMentorProblem = (state: { available: boolean; reason: string | null } | null | undefined): 'mentorLocal' | 'mentorDown' | null =>
  (state?.available !== false ? null : state.reason === 'local_model_required' ? 'mentorLocal' : 'mentorDown');
