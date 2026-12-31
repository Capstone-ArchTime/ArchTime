import { apiRequest, apiStream, ApiError } from '../api/client.ts';
import { defineMessages, message } from '../i18n/define.ts';
import { projectHref } from './project-routes.ts';
import { getLanguage, localeTag, type Language } from '../i18n/index.ts';

// The bell in the header: the server stores what happened (a kind and its values) and pushes each new notification
// over a stream (server-sent events); the text is written here, in the reader's language.

export interface AppNotification {
  id: string;
  kind: string;
  params: Record<string, unknown>;
  /** A path in the app. */
  link: string;
  createdAt: string;
  readAt: string | null;
}

const MSG = defineMessages({
  findingsTitle: '{count} new conformance findings', findingsTitle_one: '1 new conformance finding',
  findingsBody: 'Code in {project} departs from its confirmed component diagram.',
  someProject: 'a workspace',
  fixTitle: 'Fix requested: {what}', fixBody: '{by} asked you to fix a conformance finding in {project}.', aFinding: 'a conformance finding',
  approvalTitle: 'Proposal to review: {title}', approvalBody: '{by} proposed a change to {project}. Open it to approve or reject.', aProposal: 'a proposal', aMember: 'A member',
  needsManagerTitle: '{project} needs a project manager', needsManagerBody: '{by} proposed a change there, and nobody can review it. Open the organization to name a project manager.',
  approvedTitle: 'Approved: {title}', rejectedTitle: 'Rejected: {title}', decidedBody: 'Your proposal in {project} was reviewed.',
  resolvedTitle: '{count} findings resolved', resolvedTitle_one: '1 finding resolved', resolvedBody: 'Commit {hash} in {project} no longer has them.', resolvedBody_one: 'Commit {hash} in {project} no longer has it.', resolvedBodyNoHash: 'New commits in {project} no longer have them.', resolvedBodyNoHash_one: 'New commits in {project} no longer have it.',
  inviteTitle: 'Invitation to {organization}',
  inviteBody: '{inviter} invited you as {role}. Open Organizations to accept or decline.',
  someOrganization: 'an organization', someone: 'An owner', roleOwner: 'an owner', roleMember: 'a member',
  workspaceTitle: 'Invitation to the workspace {project}', workspaceBody: '{inviter} invited you as {role}. Open it to accept or decline.', aManager: 'A project manager', roleManager: 'a project manager',
  assignedTitle: 'New learning path: {path}',
  assignedBody: '{mentor} gave you {count} steps to learn {project}. Open it to start.',
  assignedBody_one: '{mentor} gave you 1 step to learn {project}. Open it to start.',
  aMentor: 'A mentor', aPath: 'a learning path',
  outdatedTitle: '{count} steps of {path} need you', outdatedTitle_one: '1 step of {path} needs you',
  outdatedBody: 'The code, map or decisions of {project} changed since you wrote them. Open the path to update them.',
  finishedTitle: '{learner} finished {path}', someLearner: 'Someone',
  finishedBody: 'Every step of the path in {project} is done. Open Learning to see how it went.',
  unknownTitle: 'New activity', unknownBody: 'Open it to see what changed.',
}, {
  findingsTitle: '{count} phát hiện tuân thủ mới',
  findingsBody: 'Mã nguồn trong {project} lệch khỏi sơ đồ thành phần đã xác nhận.',
  someProject: 'một không gian làm việc',
  fixTitle: 'Yêu cầu sửa: {what}', fixBody: '{by} nhờ bạn sửa một phát hiện tuân thủ trong {project}.', aFinding: 'một phát hiện tuân thủ',
  approvalTitle: 'Đề xuất cần duyệt: {title}', approvalBody: '{by} đề xuất một thay đổi cho {project}. Mở để duyệt hoặc từ chối.', aProposal: 'một đề xuất', aMember: 'Một thành viên',
  needsManagerTitle: '{project} cần một quản lý dự án', needsManagerBody: '{by} đã đề xuất một thay đổi ở đó nhưng chưa ai duyệt được. Mở tổ chức để chỉ định quản lý dự án.',
  approvedTitle: 'Đã duyệt: {title}', rejectedTitle: 'Bị từ chối: {title}', decidedBody: 'Đề xuất của bạn trong {project} đã được xem xét.',
  resolvedTitle: '{count} phát hiện đã được khắc phục', resolvedBody: 'Commit {hash} trong {project} không còn các vấn đề này.', resolvedBodyNoHash: 'Các commit mới trong {project} không còn các vấn đề này.',
  inviteTitle: 'Lời mời tham gia {organization}',
  inviteBody: '{inviter} mời bạn với vai trò {role}. Mở trang Tổ chức để chấp nhận hoặc từ chối.',
  someOrganization: 'một tổ chức', someone: 'Một chủ sở hữu', roleOwner: 'chủ sở hữu', roleMember: 'thành viên',
  workspaceTitle: 'Lời mời vào không gian làm việc {project}', workspaceBody: '{inviter} mời bạn với vai trò {role}. Mở để chấp nhận hoặc từ chối.', aManager: 'Một quản lý dự án', roleManager: 'quản lý dự án',
  assignedTitle: 'Lộ trình học mới: {path}',
  assignedBody: '{mentor} giao cho bạn {count} bước để làm quen với {project}. Mở để bắt đầu.',
  aMentor: 'Một mentor', aPath: 'một lộ trình học',
  outdatedTitle: '{count} bước của {path} cần bạn cập nhật',
  outdatedBody: 'Mã nguồn, sơ đồ hoặc quyết định thiết kế của {project} đã đổi từ khi bạn soạn các bước này. Mở lộ trình để cập nhật.',
  finishedTitle: '{learner} đã học xong {path}', someLearner: 'Một người',
  finishedBody: 'Mọi bước của lộ trình trong {project} đã xong. Mở trang Học tập để xem kết quả.',
  unknownTitle: 'Hoạt động mới', unknownBody: 'Mở để xem thay đổi.',
});

/** A notification from the server, or null when it does not look like one (the stream may carry other events later). */
export function parseNotification(value: unknown): AppNotification | null {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v.id !== 'string' || typeof v.kind !== 'string') return null;
  const link = typeof v.link === 'string' && v.link.startsWith('/') && !v.link.startsWith('//') ? v.link : '/';
  const createdAt = typeof v.createdAt === 'string' && Number.isFinite(Date.parse(v.createdAt)) ? v.createdAt : new Date().toISOString();
  return {
    id: v.id, kind: v.kind, link, createdAt,
    params: v.params && typeof v.params === 'object' ? v.params as Record<string, unknown> : {},
    readAt: typeof v.readAt === 'string' ? v.readAt : null,
  };
}

/** What the bell shows for a notification, in `language`. */
export function describeNotification(n: AppNotification, language: Language = getLanguage()): { title: string; body: string } {
  if (n.kind === 'conformance.findings') {
    const count = Math.max(1, Math.floor(Number(n.params.count)) || 1);
    const name = typeof n.params.projectName === 'string' && n.params.projectName.trim() ? n.params.projectName : message(MSG, 'someProject', undefined, language);
    return { title: message(MSG, 'findingsTitle', { count }, language), body: message(MSG, 'findingsBody', { project: name }, language) };
  }
  if (n.kind === 'approval.requested' || n.kind === 'approval.decided') {
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const project = text(n.params.projectName) || message(MSG, 'someProject', undefined, language), title = text(n.params.title) || message(MSG, 'aProposal', undefined, language);
    if (n.kind === 'approval.requested') return { title: message(MSG, 'approvalTitle', { title }, language), body: message(MSG, 'approvalBody', { by: text(n.params.requestedByName) || message(MSG, 'aMember', undefined, language), project }, language) };
    const reason = text(n.params.reason);
    return { title: message(MSG, n.params.status === 'approved' ? 'approvedTitle' : 'rejectedTitle', { title }, language), body: message(MSG, 'decidedBody', { project }, language) + (reason ? ` ${reason}` : '') };
  }
  if (n.kind === 'approval.needs-manager') {
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const project = text(n.params.projectName) || message(MSG, 'someProject', undefined, language), by = text(n.params.requestedByName) || message(MSG, 'aMember', undefined, language);
    return { title: message(MSG, 'needsManagerTitle', { project }, language), body: message(MSG, 'needsManagerBody', { by }, language) };
  }
  if (n.kind === 'conformance.fix-requested' || n.kind === 'conformance.resolved') {
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const project = text(n.params.projectName) || message(MSG, 'someProject', undefined, language);
    if (n.kind === 'conformance.resolved') {
      const count = Math.max(1, Math.floor(Number(n.params.count)) || 1), hash = text(n.params.hash).slice(0, 7);
      return { title: message(MSG, 'resolvedTitle', { count }, language), body: hash ? message(MSG, 'resolvedBody', { count, hash, project }, language) : message(MSG, 'resolvedBodyNoHash', { count, project }, language) };
    }
    const from = text(n.params.sourceName), to = text(n.params.targetName);
    const what = from && to && from !== to ? `${from} → ${to}` : from || to || message(MSG, 'aFinding', undefined, language);
    const by = text(n.params.requestedByName) || message(MSG, 'aManager', undefined, language), note = text(n.params.note);
    return { title: message(MSG, 'fixTitle', { what }, language), body: message(MSG, 'fixBody', { by, project }, language) + (note ? ` ${note}` : '') };
  }
  if (n.kind === 'organization.invitation') {
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');
    const organization = text(n.params.organizationName) || message(MSG, 'someOrganization', undefined, language);
    const inviter = text(n.params.invitedByName) || message(MSG, 'someone', undefined, language);
    const role = message(MSG, n.params.role === 'owner' ? 'roleOwner' : 'roleMember', undefined, language);
    return { title: message(MSG, 'inviteTitle', { organization }, language), body: message(MSG, 'inviteBody', { inviter, role }, language) };
  }
  if (n.kind === 'workspace.invitation') {
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');
    const project = text(n.params.projectName);
    const inviter = text(n.params.invitedByName) || message(MSG, 'aManager', undefined, language);
    const role = message(MSG, n.params.role === 'project-maintainer' ? 'roleManager' : 'roleMember', undefined, language);
    return { title: message(MSG, 'workspaceTitle', { project }, language).trim(), body: message(MSG, 'workspaceBody', { inviter, role }, language) };
  }
  if (n.kind.startsWith('onboarding.')) {
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');
    const count = (v: unknown) => Math.max(1, Math.floor(Number(v)) || 1);
    const project = text(n.params.projectName) || message(MSG, 'someProject', undefined, language);
    const path = text(n.params.pathTitle) || message(MSG, 'aPath', undefined, language);
    if (n.kind === 'onboarding.assigned') {
      const mentor = text(n.params.assignedByName) || message(MSG, 'aMentor', undefined, language);
      return { title: message(MSG, 'assignedTitle', { path }, language), body: message(MSG, 'assignedBody', { mentor, project, count: count(n.params.steps) }, language) };
    }
    if (n.kind === 'onboarding.steps-outdated') {
      return { title: message(MSG, 'outdatedTitle', { path, count: count(n.params.count) }, language), body: message(MSG, 'outdatedBody', { project }, language) };
    }
    if (n.kind === 'onboarding.finished') {
      const learner = text(n.params.learnerName) || message(MSG, 'someLearner', undefined, language);
      return { title: message(MSG, 'finishedTitle', { learner, path }, language), body: message(MSG, 'finishedBody', { project }, language) };
    }
  }
  return { title: message(MSG, 'unknownTitle', undefined, language), body: message(MSG, 'unknownBody', undefined, language) };
}

/**
 * Where a click on a notification leads. An organization invitation opens that invitation on the Organizations page
 * (which accepts it, or, once answered, leads into the organization); every other kind follows the link it was stored with.
 */
export function notificationTarget(n: Pick<AppNotification, 'kind' | 'params' | 'link'>): string {
  const id = n.params.organizationId;
  if (n.kind === 'organization.invitation' && typeof id === 'string' && id.trim()) return `/organizations?invitation=${encodeURIComponent(id.trim())}`;
  // Where a project manager is named; and a decision opens the author's own proposals, since a member has no approval queue.
  if (n.kind === 'approval.needs-manager' && typeof id === 'string' && id.trim()) return `/organizations/${encodeURIComponent(id.trim())}?tab=workspaces`;
  if (n.kind === 'approval.decided' && typeof n.params.projectId === 'string' && n.params.projectId) return projectHref(n.params.projectId, '/propose-change');
  // A requested fix opens on that finding, whichever commit it was found in.
  const { projectId, findingId } = n.params;
  if (n.kind === 'conformance.fix-requested' && typeof projectId === 'string' && projectId && typeof findingId === 'string' && findingId) {
    return projectHref(projectId, '/project-maintainer/conformance', { finding: findingId });
  }
  if (n.kind === 'conformance.resolved' && typeof projectId === 'string' && projectId) return projectHref(projectId, '/project-maintainer/conformance', { view: 'resolved' });
  return n.link;
}

/** Which picture the bell shows beside a notification, and whether it asks for something to be fixed. */
export type NotificationLook = 'findings' | 'invitation' | 'learning' | 'attention' | 'done' | 'review';
export function notificationLook(kind: string): NotificationLook {
  if (kind === 'organization.invitation' || kind === 'workspace.invitation') return 'invitation';
  if (kind === 'onboarding.assigned') return 'learning';
  if (kind === 'onboarding.steps-outdated') return 'attention';
  if (kind === 'onboarding.finished' || kind === 'conformance.resolved') return 'done';
  if (kind === 'conformance.fix-requested') return 'attention';
  if (kind.startsWith('approval.')) return 'review';
  return 'findings';
}

/** "5 minutes ago", "vừa xong"…, in `language`. */
export function timeAgo(iso: string, now = Date.now(), language: Language = getLanguage()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  if (!Number.isFinite(seconds)) return '';
  const format = new Intl.RelativeTimeFormat(localeTag(language), { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 7], ['week', 4.35], ['month', 12], ['year', Infinity]];
  let value = seconds;
  for (const [unit, size] of steps) {
    if (Math.abs(value) < size) return unit === 'second' ? format.format(0, 'second') : format.format(Math.round(value), unit);
    value /= size;
  }
  return '';
}

export async function fetchNotifications(limit = 20, signal?: AbortSignal): Promise<{ items: AppNotification[]; unread: number }> {
  const body = await apiRequest<{ data?: { items?: unknown[]; unread?: unknown } }>(`/notifications?limit=${limit}`, { signal });
  const items = (body.data?.items ?? []).map(parseNotification).filter((n): n is AppNotification => n !== null);
  const unread = typeof body.data?.unread === 'number' ? body.data.unread : items.filter(n => !n.readAt).length;
  return { items, unread };
}

export async function markNotificationRead(id: string): Promise<number> {
  const body = await apiRequest<{ data?: { unread?: number } }>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
  return body.data?.unread ?? 0;
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiRequest(`/notifications/read-all`, { method: 'POST' });
}

/**
 * Reads server-sent events from text chunks: calls `onEvent(name, data)` for each complete event. Comments (": ping")
 * and the retry field are skipped; a chunk may end in the middle of an event.
 */
export function createEventParser(onEvent: (name: string, data: string) => void): (chunk: string) => void {
  let buffer = '';
  return chunk => {
    buffer += chunk.replace(/\r\n?/g, '\n');
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let name = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') name = value;
        else if (field === 'data') data.push(value);
      }
      if (data.length) onEvent(name, data.join('\n'));
    }
  };
}

/** Waits before reconnecting: 2 s, 4 s, 8 s… up to a minute, so a server that is down is not hammered. */
export const reconnectDelay = (attempt: number) => Math.min(60_000, 2_000 * 2 ** Math.max(0, attempt));

/**
 * Listens for new notifications until `signal` aborts, reconnecting when the stream ends (the server closes it every
 * 25 minutes) or fails. Stops for good when the session is gone (401 after renewal).
 */
export async function listenForNotifications(onNotification: (n: AppNotification) => void, signal: AbortSignal): Promise<void> {
  let attempt = 0;
  while (!signal.aborted) {
    try {
      const response = await apiStream('/notifications/stream', signal);
      attempt = 0;
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      const parse = createEventParser((name, data) => {
        if (name !== 'notification') return;
        try { const n = parseNotification(JSON.parse(data)); if (n) onNotification(n); } catch { /* a malformed event is skipped */ }
      });
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        parse(value);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return;
    }
    if (signal.aborted) return;
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, reconnectDelay(attempt++));
      signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
  }
}
