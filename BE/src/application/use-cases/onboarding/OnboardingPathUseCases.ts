import { randomUUID } from "node:crypto";
import { AppError, BadRequestError, ConflictError, NotFoundError, ValidationError } from "../../../shared/errors/AppError.js";
import type { IOnboardingPath, IOnboardingStep } from "../../../domain/entities/OnboardingPath.js";
import { scoreOf, stepProgressList, summarizeProgress } from "../../../domain/onboarding/path.js";
import { migrationPreview, samePlan } from "../../../domain/onboarding/planVersion.js";
import { referenceFingerprint } from "../../../domain/onboarding/stepReference.js";
import type { AssignmentStore, OnboardingDeps, PathStore } from "./OnboardingPorts.js";
import { parsePathInput, parseUserIds, type StepInput } from "./pathInput.js";
import type { OnboardingEvents } from "./onboardingAnnouncer.js";
import { assessmentOf, planOf, plansOf, stateOf, transition } from "./plans.js";

export const MAX_PATHS_PER_PROJECT = 100;

const newStepId = (taken: ReadonlySet<string>): string => {
  let id = `step-${randomUUID().slice(0, 8)}`;
  while (taken.has(id)) id = `step-${randomUUID().slice(0, 8)}`;
  return id;
};

/** Whether a stored commit hash and a hash typed by a mentor (7 characters or more) name the same commit. */
const sameCommit = (stored: string | null | undefined, typed: string | undefined): boolean =>
  !!stored && !!typed && (stored.startsWith(typed) || typed.startsWith(stored));

/**
 * What a project's mentors do with learning paths: write them, give them to people, and see how far each person has got.
 * Who may do this is decided before it gets here, by the route guard (the right to write to the project); what each person
 * may see of their own progress is OnboardingLearningUseCases.
 */
export class OnboardingPathUseCases {
  constructor(
    private readonly paths: PathStore,
    private readonly assignments: AssignmentStore,
    private readonly deps: OnboardingDeps,
    /** Tells learners when a path is given to them. */
    private readonly events?: Pick<OnboardingEvents, "assigned">,
  ) {}

  private async requirePath(projectId: string, pathId: string): Promise<IOnboardingPath> {
    const path = await this.paths.find(projectId, pathId);
    if (!path) throw new NotFoundError("Learning path not found.");
    return path;
  }

  /** A path as the mentors see it, with the answer keys and whether each step still holds. */
  private async detail(path: IOnboardingPath) {
    const assessments = await this.deps.assess(path.projectId, path.steps);
    return { ...path, autoAssign: !!path.autoAssign, assessment: assessmentOf(path), steps: path.steps.map((step, i) => ({ ...step, assessment: assessments[i] })) };
  }

  /**
   * F1: once a save leaves the path published, learners get a new plan version, unless nothing they would see changed.
   * The version is a copy that is never changed afterwards; people already learning stay on theirs until a mentor moves
   * them (migrate). Returns the path with its latest version number.
   */
  private async publish(path: IOnboardingPath, userId: string): Promise<IOnboardingPath> {
    if (path.status !== "published") return path;
    const latest = path.publishedVersion ? await this.paths.findVersion(path.id, path.publishedVersion) : null;
    const content = { title: path.title, description: path.description, steps: path.steps, assessment: assessmentOf(path) };
    if (samePlan(latest, content)) return path;
    const version = (path.publishedVersion ?? 0) + 1;
    await this.paths.publishVersion({ projectId: path.projectId, pathId: path.id, version, ...content, publishedBy: userId, publishedAt: this.deps.now() });
    return { ...path, publishedVersion: version };
  }

  /**
   * Turns the steps sent by the editor into stored steps: every reference must exist in this workspace, and every step is
   * pinned to the revision it was written against. A step that was already in the path and has not changed keeps its pin
   * and its id, so the progress of the people it was given to stays with it.
   */
  private async buildSteps(projectId: string, inputs: StepInput[], existing: IOnboardingStep[]): Promise<IOnboardingStep[]> {
    const workspace = await this.deps.workspace(projectId);
    const prior = new Map(existing.map(step => [step.id, step]));
    const taken = new Set(existing.map(step => step.id));
    const problems: Record<string, string> = {};
    const steps: IOnboardingStep[] = [];
    const fileIds = [...new Set(inputs.flatMap(input => input.material?.fileId ?? []))];
    const files = fileIds.length && this.deps.materials ? await this.deps.materials(projectId, fileIds) : new Map();

    for (const [i, input] of inputs.entries()) {
      const before = input.id ? prior.get(input.id) : undefined;
      if (input.id && !before) {
        problems[`steps[${i}].id`] = "This path has no such step.";
        continue;
      }
      if (input.kind === "component" && !workspace.componentIds.has(input.componentId ?? "")) {
        problems[`steps[${i}].componentId`] = "This workspace's component diagram has no such component.";
        continue;
      }
      if ((input.kind === "adr" || (input.kind === "tour" && input.adrId)) && !workspace.adrIds.has(input.adrId ?? "")) {
        problems[`steps[${i}].adrId`] = "This workspace has no such design decision.";
        continue;
      }

      const file = input.material?.fileId ? files.get(input.material.fileId) : undefined;
      if (input.material?.source === "upload" && !file) {
        problems[`steps[${i}].material.fileId`] = "This workspace has no such file. Upload it again.";
        continue;
      }

      // An existing commit step that was sent without its commit still means the commit it has.
      const commit = input.kind !== "commit" ? undefined : input.commit ?? (before?.kind === "commit" ? before.revision.commit ?? undefined : undefined);
      if (input.kind === "commit" && !commit) {
        problems[`steps[${i}].commit`] = "Required.";
        continue;
      }

      const unchanged = !!before && !input.repin && before.kind === input.kind
        && before.tour?.signature === input.tour?.signature && before.tour?.snapshotId === input.tour?.snapshotId
        && before.componentId === input.componentId && before.adrId === input.adrId
        && (input.kind !== "commit" || sameCommit(before.revision.commit, commit));

      let revision = before?.revision;
      let commitTitle = before?.commitTitle;
      if (!unchanged || !revision) {
        try {
          const pinned = await this.deps.pin(projectId, commit, input.tour?.snapshotId);
          // The step remembers what its own component or decision looked like, so only a change to that outdates it.
          const fingerprint = referenceFingerprint(input, workspace.refs);
          revision = fingerprint ? { ...pinned.revision, fingerprint } : pinned.revision;
          commitTitle = input.kind === "commit" ? pinned.title : undefined;
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          problems[`steps[${i}].${input.kind === "commit" ? "commit" : input.kind === "tour" ? "tour" : "title"}`] = error.message;
          continue;
        }
      }

      const id = before?.id ?? newStepId(taken);
      taken.add(id);
      steps.push({
        id,
        kind: input.kind,
        title: input.title,
        body: input.body,
        ...(input.kind === "component" ? { componentId: input.componentId } : {}),
        ...(input.tour ? { tour: input.tour } : {}),
        ...(input.adrId ? { adrId: input.adrId } : {}),
        ...(input.kind === "commit" && commitTitle ? { commitTitle } : {}),
        ...(input.kind === "question" && input.question ? { question: input.question } : {}),
        ...(input.material ? { material: { ...input.material, ...file } } : {}),
        revision,
      });
    }

    if (Object.keys(problems).length) throw new ValidationError("Some steps point at things this workspace does not have.", problems);
    return steps;
  }

  async create(projectId: string, userId: string, body: unknown) {
    const input = parsePathInput(body, { update: false });
    if ((await this.paths.count(projectId)) >= MAX_PATHS_PER_PROJECT) {
      throw new BadRequestError(`A workspace can have at most ${MAX_PATHS_PER_PROJECT} learning paths.`);
    }
    const steps = await this.buildSteps(projectId, input.steps, []);
    const created = await this.paths.create({
      projectId, title: input.title, description: input.description, status: input.status ?? "draft", steps,
      assessment: input.assessment ?? assessmentOf({}), autoAssign: input.autoAssign ?? false, revision: 1, createdBy: userId, updatedBy: userId,
    });
    return this.detail(await this.publish(created, userId));
  }

  async update(projectId: string, userId: string, pathId: string, body: unknown) {
    const input = parsePathInput(body, { update: true });
    const current = await this.requirePath(projectId, pathId);
    const status = input.status ?? current.status;
    if (status === "published" && !input.steps.length) {
      throw new ValidationError("The learning path is not valid.", { steps: "A published path needs at least one step." });
    }
    const steps = await this.buildSteps(projectId, input.steps, current.steps);
    const saved = await this.paths.replace(projectId, pathId, input.expectedRevision!, {
      title: input.title, description: input.description, status, steps, updatedBy: userId,
      assessment: input.assessment ?? assessmentOf(current), autoAssign: input.autoAssign ?? !!current.autoAssign,
    });
    if (!saved) {
      const now = await this.paths.find(projectId, pathId);
      if (!now) throw new NotFoundError("Learning path not found.");
      throw new ConflictError(
        `Learning path revision conflict: you edited revision ${input.expectedRevision}, but the current revision is ${now.revision}. Load the latest version and apply your changes again.`,
        "CONFLICT",
      );
    }
    return this.detail(await this.publish(saved, userId));
  }

  async remove(projectId: string, pathId: string): Promise<void> {
    if (!(await this.paths.remove(projectId, pathId))) throw new NotFoundError("Learning path not found.");
    await this.assignments.removeByPath(pathId);
  }

  async get(projectId: string, pathId: string) {
    return this.detail(await this.requirePath(projectId, pathId));
  }

  /** Every path of the project, with how many people have it, how many finished it, and how many steps need a mentor's attention. */
  async list(projectId: string) {
    const paths = await this.paths.list(projectId, MAX_PATHS_PER_PROJECT);
    const assignments = await this.assignments.listByPaths(projectId, paths.map(path => path.id));
    const plan = await plansOf(this.paths, new Map(paths.map(p => [p.id, p])), assignments);
    const assessments = await this.deps.assess(projectId, paths.flatMap(path => path.steps));
    let offset = 0;
    return paths.map(path => {
      const own = assessments.slice(offset, offset + path.steps.length);
      offset += path.steps.length;
      const given = assignments.filter(a => a.pathId === path.id);
      return {
        id: path.id, title: path.title, description: path.description, status: path.status, revision: path.revision,
        stepCount: path.steps.length, updatedAt: path.updatedAt, publishedVersion: path.publishedVersion ?? null,
        autoAssign: !!path.autoAssign, assigned: given.length,
        // F1: people still learning an older version than the latest published one.
        onOlderVersion: path.publishedVersion ? given.filter(a => (a.version ?? 0) < path.publishedVersion!).length : 0,
        finished: given.filter(a => { const { done, total } = summarizeProgress(plan(path, a), a.progress); return total > 0 && done === total; }).length,
        outdatedSteps: own.filter(a => a.status === "outdated").length,
        missingSteps: own.filter(a => a.status === "missing").length,
      };
    });
  }

  /** Gives a published path to people who belong to the project. Giving it to someone who already has it changes nothing. */
  async assign(projectId: string, pathId: string, assignedBy: string, userIds: unknown) {
    const path = await this.requirePath(projectId, pathId);
    if (path.status !== "published") throw new BadRequestError("Publish the path before giving it to anyone.");
    const ids = parseUserIds(userIds);
    const outsiders: string[] = [];
    for (const id of ids) if (!(await this.deps.isMember(projectId, id))) outsiders.push(id);
    if (outsiders.length) {
      throw new ValidationError("Some of these people are not members of this workspace.", { userIds: `Not members: ${outsiders.join(", ")}` });
    }
    await this.give(path, ids, assignedBy, false);
    return { assigned: ids };
  }

  /**
   * Gives someone who has just joined the project as a member its published paths marked `autoAssign`. One they already
   * have is left as it is. Turning the mark on gives the path to nobody who was there before; a mentor does that by hand.
   */
  async memberJoined(projectId: string, userId: string): Promise<void> {
    const paths = (await this.paths.list(projectId, MAX_PATHS_PER_PROJECT)).filter(p => p.autoAssign && p.status === "published");
    if (!paths.length || !(await this.deps.isMember(projectId, userId))) return;
    for (const path of paths) await this.give(path, [userId], path.updatedBy, true);
  }

  private async give(path: IOnboardingPath, ids: string[], assignedBy: string, auto: boolean): Promise<void> {
    const { projectId, id: pathId } = path;
    // F1: a path published before plan versions existed gets its first version now, so the people given it from here on are pinned.
    const versioned = path.publishedVersion ? path : await this.publish(path, assignedBy);
    const fresh: string[] = [];
    for (const id of ids) {
      if (!(await this.assignments.find(pathId, id))) fresh.push(id);
      await this.assignments.assign(projectId, pathId, id, assignedBy, versioned.publishedVersion ?? null, auto);
    }
    // Only the people who did not have it hear about it; a notice that fails is logged, the path is still given.
    if (fresh.length && this.events) {
      try { await this.events.assigned({ path, userIds: fresh, assignedBy }); }
      catch (error) { console.warn("[onboarding] assigned-path notice not sent:", error instanceof Error ? error.message : error); }
    }
  }

  async unassign(projectId: string, pathId: string, userId: string): Promise<void> {
    await this.requirePath(projectId, pathId);
    if (!(await this.assignments.unassign(pathId, userId))) throw new NotFoundError("This path was not given to that person.");
  }

  /** How far everyone who has the path has got: for the project's mentors only. */
  async progress(projectId: string, pathId: string) {
    const path = await this.requirePath(projectId, pathId);
    const assignments = await this.assignments.listByPaths(projectId, [pathId]);
    const people = await this.deps.people(assignments.map(a => a.userId));
    const plan = await plansOf(this.paths, new Map([[path.id, path]]), assignments);
    return {
      path: {
        id: path.id, title: path.title, status: path.status, publishedVersion: path.publishedVersion ?? null, assessment: assessmentOf(path),
        steps: path.steps.map(s => ({ id: s.id, kind: s.kind, title: s.title })),
      },
      learners: assignments.map(a => {
        const learned = plan(path, a);
        return {
          userId: a.userId,
          name: people.get(a.userId)?.name ?? null,
          email: people.get(a.userId)?.email ?? null,
          assignedAt: a.assignedAt,
          assignedBy: a.auto ? "auto" as const : "manual" as const,
          lastActivityAt: a.updatedAt,
          version: learned.version,
          state: stateOf(learned, a),
          ...summarizeProgress(learned, a.progress),
          score: scoreOf(learned.steps, a.progress, learned.assessment),
          steps: stepProgressList(learned, a.progress),
        };
      }),
    };
  }

  private async requireAssignment(projectId: string, pathId: string, userId: string) {
    const path = await this.requirePath(projectId, pathId);
    const assignment = await this.assignments.find(pathId, userId);
    if (!assignment || assignment.projectId !== projectId) throw new NotFoundError("This path was not given to that person.");
    return { path, assignment };
  }

  /** The version to move to: the one asked for, or the latest; it must exist and be newer than the person's. */
  private async targetVersion(path: IOnboardingPath, from: number | null, to: unknown) {
    const number = to === undefined || to === null || to === "" ? path.publishedVersion : Number(to);
    if (!Number.isInteger(number) || (number as number) < 1) throw new BadRequestError("Publish the path before moving anyone to a new version.");
    if (from != null && (number as number) <= from) throw new BadRequestError(`This person already learns version ${from}; choose a newer one.`);
    const version = await this.paths.findVersion(path.id, number as number);
    if (!version) throw new NotFoundError(`This path has no version ${number}.`);
    return version;
  }

  /**
   * F1: what moving a person to a newer version would do, before a mentor confirms it: which steps stay done, which must
   * be learned again (they changed), which are new and whose progress no longer counts (removed).
   */
  async migrationPreview(projectId: string, pathId: string, userId: string, to: unknown) {
    const { path, assignment } = await this.requireAssignment(projectId, pathId, userId);
    const from = await planOf(this.paths, path, assignment);
    const target = await this.targetVersion(path, from.version, to);
    const { progress, ...preview } = migrationPreview(from.steps, target.steps, assignment.progress, target.version);
    const after = summarizeProgress(target, progress);
    return { userId, fromVersion: from.version, toVersion: target.version, ...preview, progressBefore: summarizeProgress(from, assignment.progress), progressAfter: after };
  }

  /**
   * F1: moves a person to a newer version, as previewed. `fromVersion` is the version the preview was made from: if the
   * person was moved by someone else meanwhile, nothing is written and it is a conflict.
   */
  async migrate(projectId: string, pathId: string, userId: string, body: unknown) {
    const input = (body && typeof body === "object" ? body : {}) as { toVersion?: unknown; fromVersion?: unknown };
    const { path, assignment } = await this.requireAssignment(projectId, pathId, userId);
    const from = await planOf(this.paths, path, assignment);
    const expected = input.fromVersion === undefined ? from.version : input.fromVersion;
    if (expected !== from.version) {
      throw new ConflictError(`This person now learns version ${from.version ?? "(before versions)"}, not ${expected}. Preview the move again.`, "CONFLICT");
    }
    const target = await this.targetVersion(path, from.version, input.toVersion);
    const { progress } = migrationPreview(from.steps, target.steps, assignment.progress, target.version);
    const plan = { version: target.version, title: target.title, description: target.description, steps: target.steps, assessment: target.assessment };
    const state = transition(stateOf(from, assignment), "migrate", plan, { progress });
    const moved = await this.assignments.migrate(pathId, userId, from.version, target.version, progress, state);
    if (!moved) throw new ConflictError("This person was moved to another version meanwhile. Preview the move again.", "CONFLICT");
    return { userId, version: target.version, state, ...summarizeProgress(plan, moved.progress) };
  }

  /** F1: a mentor pauses (nothing can be recorded) or resumes a person's path. */
  async setState(projectId: string, pathId: string, userId: string, action: unknown) {
    if (action !== "pause" && action !== "resume") throw new ValidationError("The action is not valid.", { action: "Must be pause or resume." });
    const { path, assignment } = await this.requireAssignment(projectId, pathId, userId);
    const plan = await planOf(this.paths, path, assignment);
    const from = stateOf(plan, assignment);
    const to = transition(from, action, plan, assignment);
    const saved = await this.assignments.setState(pathId, userId, to, [from]);
    if (!saved) throw new ConflictError("This person's progress changed meanwhile. Load it again.", "CONFLICT");
    return { userId, state: to };
  }

  /** F2: every answer given on the path (one person's, when `userId` is given): for the project's mentors only. */
  async attempts(projectId: string, pathId: string, userId?: string) {
    await this.requirePath(projectId, pathId);
    const rows = await this.assignments.listAttempts(projectId, pathId, typeof userId === "string" && userId ? userId : undefined);
    return { attempts: rows.map(({ projectId: _p, pathId: _q, ...row }) => row) };
  }

  /**
   * UC-34: onboarding across the workspaces of an organization, for its owners and admins: totals only. Which path, which
   * workspace and who learns what is content, which governing an organization does not open (BR-ACC-12).
   * `passed` and `notPassed` count the paths given that have a pass mark and whose every question is finished.
   */
  async organizationProgress(projectIds: string[]) {
    const people = new Set<string>();
    const totals = { workspaces: 0, paths: 0, people: 0, assignments: 0, completed: 0, averagePercent: 0, passed: 0, notPassed: 0 };
    let percent = 0;
    for (const projectId of projectIds) {
      const paths = await this.paths.list(projectId, MAX_PATHS_PER_PROJECT);
      if (!paths.length) continue;
      totals.workspaces++;
      totals.paths += paths.length;
      const byId = new Map(paths.map(p => [p.id, p]));
      const assignments = await this.assignments.listByPaths(projectId, [...byId.keys()]);
      const plan = await plansOf(this.paths, byId, assignments);
      for (const a of assignments) {
        const learned = plan(byId.get(a.pathId)!, a);
        const progress = summarizeProgress(learned, a.progress);
        const { passed } = scoreOf(learned.steps, a.progress, learned.assessment);
        people.add(a.userId);
        totals.assignments++;
        percent += progress.percent;
        if (progress.total > 0 && progress.done === progress.total) totals.completed++;
        if (passed === true) totals.passed++;
        if (passed === false) totals.notPassed++;
      }
    }
    return { totals: { ...totals, people: people.size, averagePercent: totals.assignments ? Math.round(percent / totals.assignments) : 0 } };
  }
}
