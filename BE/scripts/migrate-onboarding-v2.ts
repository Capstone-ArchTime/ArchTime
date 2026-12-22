/**
 * F1 (Onboarding v2): gives published learning paths made before plan versions their version 1 and pins the people
 * learning them to it. See src/infrastructure/services/OnboardingV2Migration.ts and the runbook
 * docs/handover/2026-12-15-runbook-migrate-onboarding-v2.md.
 *
 *   npm run migrate:onboarding-v2            preview: says what would change, writes nothing
 *   npm run migrate:onboarding-v2:apply      writes; needs MIGRATION_APPROVED_BY (who in the PO's name allowed it)
 *
 * Running it against real data (staging, production) needs the PO's go-ahead first.
 */
import mongoose from "mongoose";
import { connectDb } from "../src/config/db.js";
import { applyOnboardingV2, previewOnboardingV2 } from "../src/infrastructure/services/OnboardingV2Migration.js";

async function main() {
  const apply = process.argv.includes("--apply");
  const approvedBy = (process.env.MIGRATION_APPROVED_BY ?? "").trim();
  if (apply && !approvedBy) {
    throw new Error("Refusing to write: set MIGRATION_APPROVED_BY to the name of whoever gave the PO's go-ahead, or run without --apply to preview.");
  }
  await connectDb();
  try {
    const plan = await previewOnboardingV2();
    console.log(`Published paths without a version: ${plan.paths.length}`);
    for (const p of plan.paths) console.log(`  - ${p.title} (path ${p.pathId}, project ${p.projectId}): ${p.steps} step(s), ${p.assignments} assignment(s)`);
    console.log(`Assignments to pin to version 1: ${plan.assignments}`);
    console.log(`Assignments of draft paths, left alone: ${plan.assignmentsOfDrafts}`);
    if (!apply) {
      console.log("\nPreview only: nothing was written. Run with --apply (and MIGRATION_APPROVED_BY) to migrate.");
      return;
    }
    const result = await applyOnboardingV2(approvedBy);
    console.log(`\nDone: ${result.versionsCreated} version(s) created, ${result.assignmentsPinned} assignment(s) pinned.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
