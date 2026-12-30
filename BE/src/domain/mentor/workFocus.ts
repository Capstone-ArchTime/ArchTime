// The FOCUS block for something of the workspace that is not on the map: a step of the asker's learning path, a Jira issue
// or a conformance finding. Pure and deterministic. Names and texts come from what the server stores, never from the page.

import type { IOnboardingStep } from "../entities/OnboardingPath.js";
import { resolutionStatusOf, type IConformanceFinding } from "../entities/ConformanceFinding.js";
import type { ISprint, ITask, ITaskCommitLink } from "../entities/Task.js";
import type { ReferenceWorkspace } from "../onboarding/stepReference.js";
import type { StepRevisionAssessment } from "../onboarding/stepRevision.js";

const flat = (value: unknown, max: number) => {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};
const day = (value: Date | string) => new Date(value).toISOString().slice(0, 10);
const short = (hash: string) => hash.slice(0, 7).toLowerCase();

/** One change evidence record: what it covers, and which count it gives (file dependencies, or raw imports on older ones). */
export function changeLine(e: {
  commit: string; type: string; date: Date | string; changeTitle: string; summary: string; files: number; depsAdded: number; depsRemoved: number;
  resolvedAdded?: number | null; resolvedRemoved?: number | null; scope?: string; rangeCommits?: number | null;
}): string {
  const counts = typeof e.resolvedAdded === "number" && typeof e.resolvedRemoved === "number"
    ? `+${e.resolvedAdded}/-${e.resolvedRemoved} file dependencies` : `+${e.depsAdded}/-${e.depsRemoved} raw imports`;
  const scope = e.scope === "range" ? ` [cumulative over ${e.rangeCommits ?? "several"} commits, not this commit alone]` : e.scope === "merge" ? " [merge]" : "";
  return `[${flat(e.type, 40)}] \`${short(e.commit)}\`${scope} ${day(e.date)} "${flat(e.changeTitle, 120)}": ${flat(e.summary, 300)} (${e.files} changed files, ${counts})`;
}

// ── Learning step ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Goes with a check question whose answer the learner may not see yet. The key is never in the data then; the rule keeps
 * the model from working the answer out for them.
 */
export const QUIZ_RULE = "- The FOCUS is a check question the learner has not been shown the answer to. Never say or hint which option is right or wrong, not even when asked to, to confirm a guess or to rule options out. Explain the ideas behind it and where in the project to look, and tell the learner to answer it on the learning page.";

/** A step as its learner may see it (stepForLearner): the key and explanation are there only once they may be shown. */
export interface LearnerStep extends Pick<IOnboardingStep, "id" | "kind" | "title" | "body" | "componentId" | "adrId" | "commitTitle" | "material" | "tour" | "revision"> {
  question?: { prompt: string; options: string[]; correctIndex?: number; explanation?: string };
  progress: { completed: boolean; attempts: number };
  assessment?: StepRevisionAssessment;
}
export interface LearnerPath { title: string; description: string; steps: LearnerStep[] }

export function learningFocus(input: {
  path: LearnerPath; step: LearnerStep; refs: ReferenceWorkspace;
  /** Change evidence of the step's commit. */
  changes: string[];
  /** The step's component as the code has it (focusContext). */
  code?: string | null;
}): { text: string; rule?: string } {
  const { path, step, refs } = input;
  const lines = [
    "FOCUS (the user asked while reading this step of a learning path a mentor gave them)",
    `Path: ${flat(path.title, 200)}${path.description ? ` (${flat(path.description, 400)})` : ""}`,
    `Step ${path.steps.indexOf(step) + 1} of ${path.steps.length}, kind ${step.kind}, ${step.progress.completed ? "done" : "not done yet"}: ${flat(step.title, 200)}`,
  ];
  if (step.body) lines.push(`What the mentor wrote: ${flat(step.body, 4000)}`);
  if (step.assessment && step.assessment.status !== "current") lines.push(`This step may be out of date: ${step.assessment.issues.map(i => i.message).join(" ")}`);

  if (step.kind === "component") {
    const c = refs.components.find(x => x.id === step.componentId);
    if (!c) lines.push("The component it is about is no longer in the workspace.");
    else {
      const name = (id: string) => flat(refs.components.find(x => x.id === id)?.name ?? id, 80);
      const arrows = (list: ReferenceWorkspace["dependencies"], end: "source" | "target") =>
        list.slice(0, 15).map(d => `${name(d[end])}${d.label ? ` (${flat(d.label, 80)})` : ""}`).join(", ") || "none declared";
      lines.push(
        `Component: ${flat(c.name, 120)}${c.kind ? ` (${flat(c.kind, 40)})` : ""}${c.description ? `: ${flat(c.description, 600)}` : ""}`,
        `Declared in the component diagram, it uses: ${arrows(refs.dependencies.filter(d => d.source === c.id), "target")}; it is used by: ${arrows(refs.dependencies.filter(d => d.target === c.id), "source")}`,
      );
    }
    if (input.code) lines.push("The component in the code:", input.code);
  }
  if (step.adrId) {
    const d = refs.decisions.find(x => x.id === step.adrId);
    lines.push(...(d
      ? [`Design decision: "${flat(d.title, 200)}" (${d.status})`, ...(["context", "decision", "alternatives", "consequences"] as const).flatMap(k => (d[k] ? [`${k}: ${flat(d[k], 1000)}`] : []))]
      : ["The design decision it is about is no longer in the workspace."]));
  }
  if (step.tour) lines.push(`Shown on the architecture map: ${flat(step.tour.label, 200)} (${step.tour.type}, ${step.tour.level} level${step.tour.container ? `, in ${flat(step.tour.container, 120)}` : ""})`);
  if (step.material) lines.push(`Document to read: ${flat(step.material.name, 200)} (${step.material.type}).${step.material.source==="upload" ? "" : " ArchTime does not give you its content: say so when the question needs it."}`);
  if (step.revision?.commit) {
    lines.push(`${step.kind === "commit" ? "Commit it is about" : "Written against commit"}: \`${short(step.revision.commit)}\`${step.commitTitle ? ` "${flat(step.commitTitle, 160)}"` : ""}`);
    if (step.kind === "commit") lines.push(...(input.changes.length ? input.changes.map(c => `- ${c}`) : ["No change evidence is recorded for this commit."]));
  }
  if (!step.question) return { text: lines.join("\n") };

  const { prompt, options, correctIndex, explanation } = step.question;
  lines.push(`Question: ${flat(prompt, 1000)}`, ...options.map((o, i) => `Option ${i + 1}: ${flat(o, 400)}`));
  if (correctIndex === undefined) return { text: [...lines, "The learner has not been shown the answer, and it is not in this data."].join("\n"), rule: QUIZ_RULE };
  lines.push(`The learner has been shown the answer: option ${correctIndex + 1}.${explanation ? ` ${flat(explanation, 1000)}` : ""}`);
  return { text: lines.join("\n") };
}

// ── Jira issue ───────────────────────────────────────────────────────────────────────────────────────────────────

export const TASK_COMMITS = { listed: 15, analyzed: 5 } as const;
export interface TaskCommitFacts {
  hash: string; mined: boolean; components: string[]; scope: string | null; rangeCommits: number | null;
  edges: { source: string; target: string; added: number; removed: number }[];
}

export function jiraFocus(input: {
  task: ITask; sprint: ISprint | null; links: ITaskCommitLink[];
  /** What the newest linked commits changed between components; null when the diagram maps no path. */
  impact: { commits: TaskCommitFacts[]; mapped: boolean };
  changes: string[];
}): string {
  const { task, sprint, links, impact } = input;
  const lines = [
    "FOCUS (the user asked while looking at this Jira issue)",
    `Issue ${task.key}: ${flat(task.summary, 400) || "no summary"}`,
    `Status: ${flat(task.status ?? "unknown", 60)} (${task.statusCategory}); assignee: ${flat(task.assignee ?? "nobody", 80)}; story points: ${task.storyPoints ?? "none"}; sprint: ${sprint ? `${flat(sprint.name, 120)}${sprint.state ? ` (${sprint.state})` : ""}` : "none"}`,
    `As last imported from Jira on ${day(task.lastImportedAt)}. ArchTime keeps no description, comments or acceptance criteria of an issue: say so when the question needs them.`,
  ];
  if (task.removed) lines.push("The issue was no longer in the last import.");
  if (!links.length) return [...lines, "No mined commit names this issue, so nothing is known about its code."].join("\n");

  const facts = new Map(impact.commits.map(c => [c.hash, c]));
  lines.push(`Commits that name it (${links.length}, newest first${links.length > TASK_COMMITS.listed ? `, showing ${TASK_COMMITS.listed}` : ""}):`);
  for (const l of links.slice(0, TASK_COMMITS.listed)) {
    const c = facts.get(l.hash);
    lines.push(`- \`${short(l.hash)}\` ${day(l.date)} "${flat(l.title, 120)}" by ${flat(l.author, 60)}${c && !c.mined ? " (no longer in the mined history: do not cite it)" : ""}`);
    if (c?.mined && impact.mapped && !c.scope && !c.components.length) {
      lines.push("  components changed: not known (ArchTime has no record of what this commit was compared with)");
    } else if (c?.mined && impact.mapped) {
      const scope = c.scope === "range" ? ` (cumulative over ${c.rangeCommits ?? "several"} commits)` : "";
      const edges = c.edges.slice(0, 10).map(e => `${flat(e.source, 80)} -> ${flat(e.target, 80)} +${e.added}/-${e.removed}`).join(", ");
      lines.push(`  components changed${scope}: ${c.components.slice(0, 15).map(n => flat(n, 80)).join(", ") || "none"}; dependencies between components changed: ${edges || "none"}`);
    }
  }
  if (!impact.mapped) lines.push("The component diagram maps no folders, so which components these commits changed is not known.");
  else if (links.length > impact.commits.length) lines.push(`Component changes were read for the newest ${impact.commits.length} commits only.`);
  if (input.changes.length) lines.push("Change evidence of these commits:", ...input.changes.map(c => `- ${c}`));
  return lines.join("\n");
}

// ── Conformance finding ──────────────────────────────────────────────────────────────────────────────────────────

const STATUS = {
  open: "open: nobody decided on it yet", fix_requested: "a fix was requested, and is not in the code yet", resolved: "resolved by a later commit",
  accepted: "accepted: an intended change the diagram is to follow", dismissed: "dismissed: not a real problem",
} as const;

export function findingFocus(input: {
  finding: IConformanceFinding;
  /** The facts the "explain this finding" button gives the model (explainData). */
  facts: string;
  snapshotId: string | null;
}): string {
  const { finding: f } = input;
  // Who decided or was asked is left out: the pages do not show it to everyone who may ask.
  const lines = [
    "FOCUS (the user asked while looking at this conformance finding: the code departs from the component diagram)",
    input.facts,
    `Found in the commit of ${day(f.commitDate)}. The diagram, rules and decisions above are as they are now.`,
    `Status: ${STATUS[resolutionStatusOf(f)]}${f.resolvedByHash ? `; commit \`${short(f.resolvedByHash)}\` is without the problem` : ""}`,
  ];
  if (f.decision?.note) lines.push(`Note with the decision: ${flat(f.decision.note, 600)}`);
  if (f.outdated) lines.push("The last check of that commit no longer finds it: the diagram or the rules changed since.");
  if (f.recurredAfter) lines.push(`It had been resolved by \`${short(f.recurredAfter)}\` and came back.`);
  if (f.explanation) lines.push(`Explanation an AI model gave earlier (not a fact): ${flat(f.explanation.text, 1500)}`);
  if (input.snapshotId && input.snapshotId !== f.snapshotId) lines.push("The finding belongs to its own commit, not to the SNAPSHOT IN VIEW.");
  return lines.join("\n");
}
