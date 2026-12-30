import type { INotification, NewNotification } from "../../../domain/entities/Notification.js";
import type { INotificationRepository } from "../../../domain/interfaces/INotificationRepository.js";

/** Where new notifications go the moment they are stored (infrastructure/services/NotificationHub.ts). */
export interface NotificationPublisher {
  publish(notification: INotification): void;
}

const LIST_MAX = 50;

/**
 * The bell in the header: notifications are stored, then pushed to the owner's open streams. Listing returns the
 * newest and the unread count; reading one or all returns the count left.
 */
export class NotificationUseCases {
  constructor(
    private readonly repo: INotificationRepository,
    private readonly publisher: NotificationPublisher,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async notify(notifications: NewNotification[]): Promise<INotification[]> {
    const created = await this.repo.createMany(notifications);
    for (const notification of created) this.publisher.publish(notification);
    return created;
  }

  async list(userId: string, limit = 20): Promise<{ items: INotification[]; unread: number }> {
    const n = Math.min(LIST_MAX, Math.max(1, Math.floor(Number(limit)) || 20));
    const [items, unread] = await Promise.all([this.repo.listForUser(userId, n), this.repo.unreadCount(userId)]);
    return { items, unread };
  }

  /** Idempotent: an id that is already read, unknown or someone else's changes nothing (and reveals nothing). */
  async read(userId: string, id: string): Promise<{ unread: number }> {
    await this.repo.markRead(userId, id, this.now());
    return { unread: await this.repo.unreadCount(userId) };
  }

  async readAll(userId: string): Promise<{ unread: number }> {
    await this.repo.markAllRead(userId, this.now());
    return { unread: 0 };
  }
}

/** Who answers for a workspace's architecture, with their account ids (owner, project managers, organization owners). */
export interface AlertDirectory {
  projectName(projectId: string): Promise<string | null>;
  recipients(projectId: string): Promise<{ userId?: string }[]>;
}

const findingsLink = (projectId: string, findingId?: string) =>
  `/project-maintainer/conformance?project=${encodeURIComponent(projectId)}${findingId ? `&finding=${encodeURIComponent(findingId)}` : ""}`;

interface ApprovalNotice { id: string; projectId: string; title: string; requestedBy: string }

/**
 * The bell for proposals. A new one reaches the people who may answer it: the workspace's owner and managers, never its
 * author (BR-ACC-13). When there is none, in an organization, its owners and admins are asked to name a manager. A decision
 * reaches the author. A notice that cannot be stored is logged and never fails the request itself.
 */
export function approvalAlerts(
  directory: AlertDirectory & {
    organizationManagers(projectId: string): Promise<{ organizationId: string; userIds: string[] } | null>;
    /** Proposals of the workspace nobody has answered, newest first. */
    waiting(projectId: string): Promise<ApprovalNotice[]>;
  },
  nameOf: (userId: string) => Promise<string | null>, notifications: Pick<NotificationUseCases, "notify">,
) {
  const quietly = async (send: () => Promise<unknown>) => {
    try { await send(); } catch (error) { console.warn("[approvals] notice not sent:", error instanceof Error ? error.message : error); }
  };
  const link = (projectId: string) => `/project-maintainer/approvals?project=${encodeURIComponent(projectId)}`;
  return {
    requested: (approval: ApprovalNotice): Promise<void> => quietly(async () => {
      const { projectId } = approval;
      const [name, requestedBy, recipients] = await Promise.all([directory.projectName(projectId), nameOf(approval.requestedBy), directory.recipients(projectId)]);
      const base = { projectId, projectName: name ?? "", requestedByName: requestedBy ?? "" };
      const reviewers = [...new Set(recipients.map(r => r.userId).filter((id): id is string => !!id && id !== approval.requestedBy))];
      if (reviewers.length) {
        await notifications.notify(reviewers.map(userId => ({
          userId, kind: "approval.requested" as const, link: link(projectId), params: { ...base, approvalId: approval.id, title: approval.title },
        })));
        return;
      }
      const managers = await directory.organizationManagers(projectId);
      const others = managers?.userIds.filter(id => id !== approval.requestedBy) ?? [];
      if (managers && others.length) {
        await notifications.notify(others.map(userId => ({
          userId, kind: "approval.needs-manager" as const, link: `/organizations/${encodeURIComponent(managers.organizationId)}`,
          params: { ...base, organizationId: managers.organizationId },
        })));
      }
    }),
    /** A person became project manager: the proposals already waiting are theirs to answer too, except their own. */
    managerNamed: (projectId: string, userId: string): Promise<void> => quietly(async () => {
      const waiting = (await directory.waiting(projectId)).filter(a => a.requestedBy !== userId);
      if (!waiting.length) return;
      const projectName = (await directory.projectName(projectId)) ?? "";
      await notifications.notify(await Promise.all(waiting.map(async a => ({
        userId, kind: "approval.requested" as const, link: link(projectId),
        params: { projectId, projectName, approvalId: a.id, title: a.title, requestedByName: (await nameOf(a.requestedBy)) ?? "" },
      }))));
    }),
    decided: (approval: ApprovalNotice & { status: string; reviewedBy?: string; reviewNote?: string }): Promise<void> => quietly(async () => {
      if (approval.requestedBy === approval.reviewedBy) return;
      await notifications.notify([{
        userId: approval.requestedBy, kind: "approval.decided", link: link(approval.projectId),
        params: {
          projectId: approval.projectId, projectName: (await directory.projectName(approval.projectId)) ?? "", approvalId: approval.id,
          title: approval.title, status: approval.status, reason: approval.reviewNote ?? "",
        },
      }]);
    }),
  };
}
export type ApprovalEvents = ReturnType<typeof approvalAlerts>;

/** A project manager asked someone to fix a finding: that person hears about it, with the note. */
export function fixRequestAlerts(directory: Pick<AlertDirectory, "projectName">, nameOf: (userId: string) => Promise<string | null>, notifications: Pick<NotificationUseCases, "notify">) {
  return async (event: { projectId: string; finding: { id: string; sourceName: string; targetName: string; type: string }; assigneeId: string; note: string; by: string }): Promise<void> => {
    const [projectName, requestedByName] = await Promise.all([directory.projectName(event.projectId), nameOf(event.by)]);
    await notifications.notify([{
      userId: event.assigneeId, kind: "conformance.fix-requested", link: findingsLink(event.projectId, event.finding.id),
      params: {
        projectId: event.projectId, projectName: projectName ?? "", findingId: event.finding.id, type: event.finding.type,
        sourceName: event.finding.sourceName, targetName: event.finding.targetName, note: event.note, requestedByName: requestedByName ?? "",
      },
    }]);
  };
}

/** Requested fixes a check found in the code: the project managers hear about each fixing commit. */
export function fixedAlerts(directory: AlertDirectory, notifications: Pick<NotificationUseCases, "notify">) {
  return async (projectId: string, resolved: { hash: string; requested: boolean }[]): Promise<number> => {
    const byCommit = new Map<string, number>();
    for (const r of resolved) if (r.requested) byCommit.set(r.hash, (byCommit.get(r.hash) ?? 0) + 1);
    if (!byCommit.size) return 0;
    const [name, recipients] = await Promise.all([directory.projectName(projectId), directory.recipients(projectId)]);
    const userIds = [...new Set(recipients.map(r => r.userId).filter((id): id is string => !!id))];
    if (!userIds.length) return 0;
    const created = await notifications.notify([...byCommit].flatMap(([hash, count]) => userIds.map(userId => ({
      userId, kind: "conformance.resolved" as const, link: findingsLink(projectId), params: { projectId, projectName: name ?? "", count, hash },
    }))));
    return created.length;
  };
}

/**
 * After a conformance check that found something new: a notification for each person who answers for the workspace,
 * leading to its findings. Nothing when the check found nothing.
 */
export function findingAlerts(directory: AlertDirectory, notifications: Pick<NotificationUseCases, "notify">) {
  return async (projectId: string, count: number): Promise<number> => {
    if (count <= 0) return 0;
    const [name, recipients] = await Promise.all([directory.projectName(projectId), directory.recipients(projectId)]);
    const userIds = [...new Set(recipients.map(r => r.userId).filter((id): id is string => !!id))];
    if (!userIds.length) return 0;
    const link = findingsLink(projectId);
    const created = await notifications.notify(userIds.map(userId => ({
      userId, kind: "conformance.findings" as const, link,
      params: { projectId, projectName: name ?? "", count },
    })));
    return created.length;
  };
}
