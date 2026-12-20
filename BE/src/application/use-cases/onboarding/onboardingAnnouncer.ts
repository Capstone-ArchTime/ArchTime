import type { NewNotification } from "../../../domain/entities/Notification.js";
import type { IOnboardingPath } from "../../../domain/entities/OnboardingPath.js";
import type { StepRevisionAssessment } from "../../../domain/onboarding/stepRevision.js";
import type { OnboardingDeps, PathStore } from "./OnboardingPorts.js";

/** Where each notice leads: the learner's path, the editor of a path, the progress of a workspace's paths. */
export const learnerPathLink = (projectId: string, pathId: string) =>
  `/learning/${encodeURIComponent(projectId)}/${encodeURIComponent(pathId)}`;
export const pathEditorLink = (projectId: string, pathId: string) =>
  `/learning/manage/${encodeURIComponent(projectId)}/${encodeURIComponent(pathId)}`;
export const pathProgressLink = (projectId: string) =>
  `/learning?tab=manage&workspace=${encodeURIComponent(projectId)}`;

/** What happened to learning paths that someone should hear about. The use cases report it; the bell is told here. */
export interface OnboardingEvents {
  /** A published path was given to people who did not have it yet. */
  assigned(event: { path: IOnboardingPath; userIds: string[]; assignedBy: string }): Promise<void>;
  /** Someone did the last step of a path they were given. */
  finished(event: { path: IOnboardingPath; userId: string; assignedBy: string }): Promise<void>;
}

type Notify = (notifications: NewNotification[]) => Promise<unknown>;
type Directory = Pick<OnboardingDeps, "people" | "projectNames">;

/**
 * The bell for learning paths: a learner hears when a path is given to them, and the mentor who gave it hears when it
 * is done. Nobody is told about what they did themselves (giving a path to yourself, finishing a path you gave yourself).
 */
export function onboardingAnnouncer(deps: { notify: Notify; directory: Directory }): OnboardingEvents {
  const describe = async (path: IOnboardingPath, userIds: string[]) => {
    const [names, people] = await Promise.all([deps.directory.projectNames([path.projectId]), deps.directory.people(userIds)]);
    return { base: { projectId: path.projectId, projectName: names.get(path.projectId) ?? "", pathId: path.id, pathTitle: path.title }, people };
  };
  return {
    async assigned({ path, userIds, assignedBy }) {
      const to = [...new Set(userIds)].filter(id => id !== assignedBy);
      if (!to.length) return;
      const { base, people } = await describe(path, [assignedBy]);
      await deps.notify(to.map(userId => ({
        userId, kind: "onboarding.assigned" as const, link: learnerPathLink(path.projectId, path.id),
        params: { ...base, assignedByName: people.get(assignedBy)?.name ?? "", steps: path.steps.length },
      })));
    },
    async finished({ path, userId, assignedBy }) {
      if (!assignedBy || assignedBy === userId) return;
      const { base, people } = await describe(path, [userId]);
      await deps.notify([{
        userId: assignedBy, kind: "onboarding.finished", link: pathProgressLink(path.projectId),
        params: { ...base, learnerName: people.get(userId)?.name ?? "" },
      }]);
    },
  };
}

/** A step needs its writer when its commit is gone or what it is about changed ("outdated") or is gone ("missing"). */
const needsAttention = (a: StepRevisionAssessment | undefined) => a?.status === "outdated" || a?.status === "missing";

/**
 * After the history, the map or the decisions of a workspace changed: tells the people who wrote each published path
 * when some of its steps newly need attention, leading to the path's editor. A step is announced once when it goes
 * wrong; one that is fixed and breaks again is announced again. Drafts are left alone: nobody learns from them yet.
 * Returns how many notifications were sent.
 */
export function outdatedStepsWatcher(deps: {
  paths: Pick<PathStore, "list" | "markAlerted">;
  onboarding: Pick<OnboardingDeps, "assess" | "isMember" | "projectNames">;
  notify: Notify;
  maxPaths?: number;
}) {
  return async (projectId: string): Promise<number> => {
    const paths = (await deps.paths.list(projectId, deps.maxPaths ?? 100)).filter(p => p.status === "published" && p.steps.length);
    if (!paths.length) return 0;
    const assessments = await deps.onboarding.assess(projectId, paths.flatMap(p => p.steps));
    let offset = 0, sent = 0;
    let projectName: string | undefined;
    for (const path of paths) {
      const own = assessments.slice(offset, offset + path.steps.length);
      offset += path.steps.length;
      const broken = path.steps.filter((_, i) => needsAttention(own[i])).map(s => s.id);
      const before = new Set(path.alertedSteps ?? []);
      const newly = broken.filter(id => !before.has(id));
      const same = broken.length === before.size && !newly.length;
      if (!same) await deps.paths.markAlerted(projectId, path.id, broken);
      if (!newly.length) continue;
      const writers = [...new Set([path.createdBy, path.updatedBy].filter(Boolean))];
      const members: string[] = [];
      for (const id of writers) if (await deps.onboarding.isMember(projectId, id)) members.push(id);
      if (!members.length) continue;
      projectName ??= (await deps.onboarding.projectNames([projectId])).get(projectId) ?? "";
      await deps.notify(members.map(userId => ({
        userId, kind: "onboarding.steps-outdated" as const, link: pathEditorLink(projectId, path.id),
        params: { projectId, projectName: projectName!, pathId: path.id, pathTitle: path.title, count: broken.length, newly: newly.length },
      })));
      sent += members.length;
    }
    return sent;
  };
}
