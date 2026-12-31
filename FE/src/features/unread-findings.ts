import { useEffect, useSyncExternalStore } from 'react';
import { apiRequest } from '../api/client.ts';
import { defineMessages, message } from '../i18n/define.ts';

// Kept here, not in helper-messages: the sidebar loads this module on every page, so it must stay small.
const TEXT = defineMessages({
  inOne: ' in {name}', inMany: ' in {n} workspaces', unread: 'You have {count} new conformance findings{where} to review.', unread_one: 'You have 1 new conformance finding{where} to review.',
}, {
  inOne: ' trong {name}', inMany: ' trong {n} không gian làm việc', unread: 'Bạn có {count} phát hiện tuân thủ mới{where} cần xem.',
});

// MSG26: conformance findings a project manager has not looked at yet, across the workspaces they maintain. One shared copy
// for the sidebar badge and the overview notice; refreshed every two minutes, on focus, and after the findings page
// marks a workspace as seen.

export interface UnreadProject { projectId: string; projectName: string; count: number }
export interface Unread { total: number; projects: UnreadProject[] }

export const NO_UNREAD: Unread = { total: 0, projects: [] };
const REFRESH_MS = 120_000;

/** MSG26, worded for the count. */
export function unreadMessage(unread: Unread): string | null {
  if (!unread.total) return null;
  const n = unread.total;
  const where = unread.projects.length === 1 ? message(TEXT, 'inOne', { name: unread.projects[0].projectName }) : message(TEXT, 'inMany', { n: unread.projects.length });
  return message(TEXT, 'unread', { count: n, where });
}

/** What the server sent, or nothing when it is not the expected shape. */
export function parseUnread(data: unknown): Unread {
  const d = (data && typeof data === 'object' ? data : {}) as { total?: unknown; projects?: unknown };
  const projects = Array.isArray(d.projects)
    ? d.projects.filter((p): p is UnreadProject => !!p && typeof p.projectId === 'string' && typeof p.projectName === 'string' && Number.isInteger(p.count) && p.count > 0)
    : [];
  return { total: projects.reduce((n, p) => n + p.count, 0), projects };
}

let current: Unread = NO_UNREAD;
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let again = false;
const seenListeners = new Set<(projectId: string) => void>();

function publish(next: Unread) {
  if (next.total === current.total && JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  listeners.forEach(listener => listener());
}

/**
 * Asks the server again; a failure keeps what is shown (a badge is not worth an error message). Asked while a request is
 * on its way, it asks once more after it: that answer may have been read before what just changed.
 */
export function refreshUnread(): Promise<void> {
  if (inFlight) { again = true; return inFlight; }
  inFlight = (async () => {
    do {
      again = false;
      const res = await apiRequest<{ data?: unknown }>('/conformance/unread').catch(() => null);
      if (res && !again) publish(parseUnread(res.data));
    } while (again);
  })().finally(() => { inFlight = null; });
  return inFlight;
}

/** Calls `listener` when the person has looked at a workspace's findings, so the bell can say so too. */
export function onFindingsSeen(listener: (projectId: string) => void): () => void {
  seenListeners.add(listener);
  return () => { seenListeners.delete(listener); };
}

/** The person has looked at this workspace's findings: they are no longer unread. */
export async function markFindingsSeen(projectId: string): Promise<void> {
  const saved = await apiRequest(`/projects/${encodeURIComponent(projectId)}/conformance/seen`, { method: 'POST' }).then(() => true, () => false);
  if (saved) seenListeners.forEach(listener => listener(projectId));
  await refreshUnread();
}

/** Unread findings, kept fresh while `enabled` (only people who maintain a workspace can have any). */
export function useUnreadFindings(enabled: boolean): Unread {
  useEffect(() => {
    if (!enabled) return;
    void refreshUnread();
    const timer = window.setInterval(() => { void refreshUnread(); }, REFRESH_MS);
    const onFocus = () => { void refreshUnread(); };
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [enabled]);
  const unread = useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => current, () => NO_UNREAD);
  return enabled ? unread : NO_UNREAD;
}
