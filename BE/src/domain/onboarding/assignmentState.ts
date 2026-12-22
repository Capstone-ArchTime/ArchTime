// F1: the states an assignment goes through, and which moves between them are allowed. Pure, so it is unit-testable.
//
// ASSUMPTION (the handover asks for the PO's list of states; until it comes, this is the list):
//   assigned     given, nothing done yet
//   in_progress  at least one step done or one answer given
//   completed    every step of the version done
//   paused       a mentor paused it; the learner cannot record anything until a mentor resumes it
//
//   assigned ──progress──▶ in_progress ──progress (last step)──▶ completed
//   completed ──reopen / migrate (steps to learn again)──▶ in_progress
//   assigned | in_progress ──pause──▶ paused ──resume──▶ (worked out from the progress)
//   completed cannot be paused; nothing can be recorded while paused.

import { ASSIGNMENT_STATES, type AssignmentState } from "../entities/OnboardingPath.js";
import type { ProgressSummary } from "./path.js";

export type AssignmentEvent = "progress" | "reopen" | "pause" | "resume" | "migrate";

export class InvalidTransitionError extends Error {
  constructor(readonly from: AssignmentState, readonly event: AssignmentEvent) {
    super(`An assignment that is ${from.replace("_", " ")} cannot be ${PAST[event]}.`);
    this.name = "InvalidTransitionError";
  }
}

const PAST: Record<AssignmentEvent, string> = {
  progress: "worked on", reopen: "reopened", pause: "paused", resume: "resumed", migrate: "moved to another version",
};

export const isAssignmentState = (value: unknown): value is AssignmentState => ASSIGNMENT_STATES.includes(value as AssignmentState);

/** The state the progress alone says: nothing done, some done, all done. */
export function stateFromProgress(summary: Pick<ProgressSummary, "done" | "total">, anyActivity = summary.done > 0): AssignmentState {
  if (summary.total > 0 && summary.done >= summary.total) return "completed";
  return anyActivity ? "in_progress" : "assigned";
}

/** The stored state, or for an assignment made before states, the one its progress says. */
export function currentState(stored: AssignmentState | undefined, summary: Pick<ProgressSummary, "done" | "total">, anyActivity?: boolean): AssignmentState {
  return isAssignmentState(stored) ? stored : stateFromProgress(summary, anyActivity);
}

/**
 * The state after `event`, given the progress after it. Throws InvalidTransitionError for a move the machine does not
 * have (anything recorded while paused, pausing a finished path, resuming one that is not paused).
 */
export function nextState(from: AssignmentState, event: AssignmentEvent, after: Pick<ProgressSummary, "done" | "total">, anyActivity?: boolean): AssignmentState {
  const derived = stateFromProgress(after, anyActivity);
  switch (event) {
    case "progress":
    case "reopen":
      if (from === "paused") throw new InvalidTransitionError(from, event);
      // Activity never sends an assignment back to "assigned".
      return derived === "assigned" && (event === "progress" || from !== "assigned") ? "in_progress" : derived;
    case "pause":
      if (from !== "assigned" && from !== "in_progress") throw new InvalidTransitionError(from, event);
      return "paused";
    case "resume":
      if (from !== "paused") throw new InvalidTransitionError(from, event);
      return derived;
    case "migrate":
      return from === "paused" ? "paused" : derived;
  }
}
