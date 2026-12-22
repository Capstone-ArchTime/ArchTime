import { DEFAULT_ASSESSMENT, type IOnboardingStep, type IStepProgress } from "../../domain/entities/OnboardingPath.js";
import { stateFromProgress } from "../../domain/onboarding/assignmentState.js";
import { summarizeProgress } from "../../domain/onboarding/path.js";
import { OnboardingAssignmentModel } from "../database/models/OnboardingAssignmentModel.js";
import { OnboardingPathModel } from "../database/models/OnboardingPathModel.js";
import { PlanVersionModel } from "../database/models/PlanVersionModel.js";

/**
 * F1 migration (Onboarding v2): gives every published path made before plan versions its version 1 (a copy of the path as
 * it is now), and pins the assignments of those paths to it, with the state their progress says. Progress is kept as it
 * is: version 1 has the same step ids as the path.
 *
 * Nothing needs it to run: paths and assignments from before F1 keep working, and a path gets its version 1 the next
 * time it is published or given to someone. Run it to pin everyone at once. preview() changes nothing; apply() writes,
 * and is safe to run again (what already has a version is left alone). Running it on real data needs the PO's go-ahead
 * (docs/handover/2026-12-15-runbook-migrate-onboarding-v2.md).
 */

export interface OnboardingV2Plan {
  /** Published paths with no version yet: each gets version 1. */
  paths: { pathId: string; projectId: string; title: string; steps: number; assignments: number }[];
  /** Assignments with no version: each is pinned to its path's version 1 (of paths in `paths` or already versioned). */
  assignments: number;
  /** Assignments of draft paths: left alone until the path is published. */
  assignmentsOfDrafts: number;
}

export async function previewOnboardingV2(): Promise<OnboardingV2Plan> {
  const legacy = await OnboardingPathModel.find(
    { status: "published", $or: [{ publishedVersion: null }, { publishedVersion: { $exists: false } }] },
    { projectId: 1, title: 1, steps: 1 },
  ).lean() as any[];
  const unpinned = await OnboardingAssignmentModel.find({ $or: [{ version: { $exists: false } }, { version: null }] }, { pathId: 1 }).lean() as any[];
  const published = new Set((await OnboardingPathModel.find({ _id: { $in: [...new Set(unpinned.map(a => a.pathId))] }, status: "published" }, { _id: 1 }).lean()).map(p => String(p._id)));
  const perPath = new Map<string, number>();
  for (const a of unpinned) perPath.set(a.pathId, (perPath.get(a.pathId) ?? 0) + 1);
  return {
    paths: legacy.map(p => ({ pathId: String(p._id), projectId: p.projectId, title: p.title, steps: (p.steps ?? []).length, assignments: perPath.get(String(p._id)) ?? 0 })),
    assignments: unpinned.filter(a => published.has(a.pathId)).length,
    assignmentsOfDrafts: unpinned.filter(a => !published.has(a.pathId)).length,
  };
}

export interface OnboardingV2Result { versionsCreated: number; assignmentsPinned: number }

export async function applyOnboardingV2(approvedBy: string, now = new Date()): Promise<OnboardingV2Result> {
  let versionsCreated = 0;
  let assignmentsPinned = 0;
  const legacy = await OnboardingPathModel.find({ status: "published", $or: [{ publishedVersion: null }, { publishedVersion: { $exists: false } }] }).lean() as any[];
  for (const path of legacy) {
    try {
      await PlanVersionModel.create({
        projectId: path.projectId, pathId: String(path._id), version: 1, title: path.title, description: path.description ?? "",
        steps: path.steps ?? [], assessment: path.assessment ?? DEFAULT_ASSESSMENT, publishedBy: `migration:${approvedBy}`, publishedAt: now,
      });
      versionsCreated++;
    } catch (error) {
      // Version 1 is already there (a run that stopped half way, or the server published it meanwhile).
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    await OnboardingPathModel.updateOne({ _id: path._id, $or: [{ publishedVersion: null }, { publishedVersion: { $exists: false } }] }, { $set: { publishedVersion: 1 } });
  }

  const unpinned = await OnboardingAssignmentModel.find({ $or: [{ version: { $exists: false } }, { version: null }] }).lean() as any[];
  const pathIds = [...new Set(unpinned.map(a => a.pathId))];
  const versions = await PlanVersionModel.find({ pathId: { $in: pathIds }, version: 1 }, { pathId: 1, steps: 1 }).lean() as any[];
  const stepsOf = new Map<string, IOnboardingStep[]>(versions.map(v => [v.pathId, v.steps ?? []]));
  for (const assignment of unpinned) {
    const steps = stepsOf.get(assignment.pathId);
    if (!steps) continue; // a draft path: pinned when it is published
    const progress: Record<string, IStepProgress> = assignment.progress ?? {};
    const activity = Object.values(progress).some(e => !!e?.completedAt || (e?.attempts ?? 0) > 0);
    const state = assignment.state ?? stateFromProgress(summarizeProgress({ steps }, progress), activity);
    const result = await OnboardingAssignmentModel.updateOne(
      { _id: assignment._id, $or: [{ version: { $exists: false } }, { version: null }] },
      { $set: { version: 1, state } },
    );
    assignmentsPinned += result.modifiedCount;
  }
  return { versionsCreated, assignmentsPinned };
}
