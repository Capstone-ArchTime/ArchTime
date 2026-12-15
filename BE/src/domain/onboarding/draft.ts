// A first draft of a learning path, written from facts only (the reading order of the workspace's diagram components,
// how often their code changed, the accepted decisions about them, the architecture changes a manager confirmed); no AI
// writes it. A mentor reads, edits and publishes it: it is never saved or given to anyone by itself. Pure, so it is
// unit-testable.

import type { HotspotLevel, HotspotReport, ReadingStep } from "./guide.js";
import { isLowEvidence, type ChangeKindName } from "../architecture/versions.js";

export type DraftLanguage = "en" | "vi";
export interface DraftComponent { id: string; name: string; files: number }
export interface DraftDecision { id: string; title: string; status: string; componentIds: string[] }
export interface DraftStepOut {
  /** "question" only comes from J2 (prose.ts): a check question the AI suggested. */
  kind: "component" | "adr" | "commit" | "question";
  title: string;
  body: string;
  componentId?: string;
  adrId?: string;
  /** kind "commit": full hash of the commit, which the step is pinned to when the path is saved. */
  commit?: string;
  /** kind "question" (J2). */
  question?: { prompt: string; options: string[]; correctIndex: number; explanation: string };
}

/** One side of a detected change: a recovered component of that snapshot, with its size as Compare shows it. */
export interface DraftChangeSide { id: string; name: string; files: number }

/**
 * J3: a change between two snapshots (a component split, merged, reorganised, added or removed) and what a manager
 * decided about it. The commit is the one of the later snapshot, where the change shows up.
 */
export interface DraftChange {
  kind: ChangeKindName;
  status: "detected" | "confirmed" | "rejected";
  before: DraftChangeSide[];
  after: DraftChangeSide[];
  commit: { hash: string; fullHash: string; title: string; date: Date | string };
  /** The workspace's diagram components the change touches (by the files of its components), most touched first. */
  componentIds: string[];
  /** The later snapshot is an Architecture Version a manager confirmed. */
  confirmedVersion: boolean;
}

export const DRAFT_MAX_CHANGES = 5;
/** Changes of the structure; "kept" and "renamed" say nothing about why the code is organised as it is. */
const STRUCTURAL: ReadonlySet<ChangeKindName> = new Set(["split", "merged", "restructured", "added", "removed"]);

/**
 * The confirmed changes worth a step: structural, confirmed by a manager, not "Low evidence" (the rule Compare shows),
 * and touching at least one diagram component the path can sit beside. Changes landing on a confirmed Architecture
 * Version come first, then the most recent; at most `max` (DRAFT_MAX_CHANGES).
 */
export function draftChanges(changes: readonly DraftChange[], max = DRAFT_MAX_CHANGES): DraftChange[] {
  const time = (c: DraftChange) => new Date(c.commit.date).getTime() || 0;
  return changes
    .filter(c => c.status === "confirmed" && STRUCTURAL.has(c.kind) && c.componentIds.length > 0)
    .filter(c => !isLowEvidence(
      { kind: c.kind, before: c.before.map(s => s.id), after: c.after.map(s => s.id) },
      (id, side) => (side === "before" ? c.before : c.after).find(s => s.id === id)?.files,
    ))
    .sort((a, b) => Number(b.confirmedVersion) - Number(a.confirmedVersion) || time(b) - time(a) || a.commit.fullHash.localeCompare(b.commit.fullHash))
    .slice(0, Math.max(0, max));
}
export interface PathDraftOut {
  title: string;
  description: string;
  steps: DraftStepOut[];
  /** Diagram components left out because no file of the snapshot falls under their paths. */
  skippedComponents: string[];
  /** Steps that did not fit under the step limit. */
  droppedSteps: number;
}

export const DRAFT_MAX_STEPS = 50;
const TITLE_MAX = 120;
const BODY_MAX = 4000;
const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

const TEXT = {
  en: {
    title: (ws: string) => `Getting started in ${ws}`,
    description: "A first path written from the code and its Git history: read each component after the ones it uses. Check it and add your own explanations before giving it to anyone.",
    read: (name: string) => `Read ${name}`,
    files: (n: number) => (n === 1 ? "1 file." : `${n} files.`),
    foundation: "It uses no other component: a good place to start.",
    buildsOn: (list: string) => `It builds on ${list}, read in the earlier steps.`,
    together: (list: string) => `It imports and is imported by ${list}: read them together.`,
    usedBy: (n: number) => (n === 1 ? "Other components import it once." : `Other components import it ${n} times.`),
    level: {
      hot: (n: number, d: number) => `It is among the parts that changed most: ${n} commits in the ${d} days before the snapshot. Read it carefully and ask before changing it.`,
      active: (n: number, d: number) => `It changed now and then: ${n} commits in the ${d} days before the snapshot.`,
      stable: (n: number, d: number) => `It hardly changed: ${n === 0 ? "no commit" : "1 commit"} in the ${d} days before the snapshot.`,
    } as Record<HotspotLevel, (n: number, d: number) => string>,
    busy: (list: string) => `Files changed most: ${list}.`,
    commits: (n: number) => (n === 1 ? "1 commit" : `${n} commits`),
    decision: (title: string) => `Decision: ${title}`,
    decisionBody: (name: string) => `An accepted design decision about ${name}.`,
    basis: "Written from the code and its Git history, not by an AI.",
    change: {
      split: (b: string, a: string) => `${b} split into ${a}`,
      merged: (b: string, a: string) => `${b} merged into ${a}`,
      restructured: (b: string, a: string) => `${b} reorganised into ${a}`,
      added: (_b: string, a: string) => `${a} added`,
      removed: (b: string) => `${b} removed`,
    } as Partial<Record<ChangeKindName, (before: string, after: string) => string>>,
    changeTitle: (hash: string, what: string) => `Change in ${hash}: ${what}`,
    changeCommit: (hash: string, title: string, day: string) => `Commit ${hash}${title ? ` "${title}"` : ""}${day ? ` (${day})` : ""}.`,
    changeConfirmed: (version: boolean) => `A manager confirmed this as a real change in the architecture${version ? ", and confirmed the version it belongs to" : ""}.`,
    changeWhy: "Read the commit to see why the code is organised the way it is today.",
  },
  vi: {
    title: (ws: string) => `Làm quen với ${ws}`,
    description: "Lộ trình đầu tiên viết từ mã nguồn và lịch sử Git: đọc mỗi thành phần sau những thành phần nó dùng. Hãy xem lại và thêm giải thích của bạn trước khi giao cho ai.",
    read: (name: string) => `Đọc ${name}`,
    files: (n: number) => `${n} tệp.`,
    foundation: "Nó không dùng thành phần nào khác: chỗ tốt để bắt đầu.",
    buildsOn: (list: string) => `Nó dựa trên ${list}, đã đọc ở các bước trước.`,
    together: (list: string) => `Nó import và được import bởi ${list}: hãy đọc cùng nhau.`,
    usedBy: (n: number) => `Các thành phần khác import nó ${n} lần.`,
    level: {
      hot: (n: number, d: number) => `Đây là một trong những phần thay đổi nhiều nhất: ${n} commit trong ${d} ngày trước snapshot. Đọc kỹ và hỏi trước khi sửa.`,
      active: (n: number, d: number) => `Có thay đổi: ${n} commit trong ${d} ngày trước snapshot.`,
      stable: (n: number, d: number) => `Hầu như không đổi: ${n === 0 ? "không có commit nào" : "1 commit"} trong ${d} ngày trước snapshot.`,
    } as Record<HotspotLevel, (n: number, d: number) => string>,
    busy: (list: string) => `Các tệp thay đổi nhiều nhất: ${list}.`,
    commits: (n: number) => `${n} commit`,
    decision: (title: string) => `Quyết định: ${title}`,
    decisionBody: (name: string) => `Một quyết định thiết kế đã chấp nhận về ${name}.`,
    basis: "Viết từ mã nguồn và lịch sử Git, không do AI viết.",
    change: {
      split: (b: string, a: string) => `${b} tách thành ${a}`,
      merged: (b: string, a: string) => `${b} gộp thành ${a}`,
      restructured: (b: string, a: string) => `${b} được tổ chức lại thành ${a}`,
      added: (_b: string, a: string) => `thêm ${a}`,
      removed: (b: string) => `bỏ ${b}`,
    } as Partial<Record<ChangeKindName, (before: string, after: string) => string>>,
    changeTitle: (hash: string, what: string) => `Thay đổi ở ${hash}: ${what}`,
    changeCommit: (hash: string, title: string, day: string) => `Commit ${hash}${title ? ` "${title}"` : ""}${day ? ` (${day})` : ""}.`,
    changeConfirmed: (version: boolean) => `Người quản lý đã xác nhận đây là thay đổi kiến trúc thật${version ? ", và đã xác nhận phiên bản chứa nó" : ""}.`,
    changeWhy: "Đọc commit này để hiểu vì sao mã nguồn được chia như hiện nay.",
  },
} as const;

/**
 * Steps in reading order: one component step per diagram component with files (components read together in a cycle get
 * consecutive steps that name each other), each followed by the accepted decisions about it not shown yet.
 */
export function draftPath(input: {
  workspaceName: string;
  components: readonly DraftComponent[];
  order: readonly ReadingStep[];
  hotspots: HotspotReport | null;
  decisions: readonly DraftDecision[];
  /** Architecture changes between snapshots with their review; draftChanges picks the ones that get a step. */
  changes?: readonly DraftChange[];
  language: DraftLanguage;
  maxSteps?: number;
}): PathDraftOut {
  const t = TEXT[input.language];
  const max = Math.max(1, Math.min(input.maxSteps ?? DRAFT_MAX_STEPS, DRAFT_MAX_STEPS));
  const byId = new Map(input.components.map(c => [c.id, c]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const hot = new Map((input.hotspots?.components ?? []).map(h => [h.componentId, h]));
  const days = input.hotspots?.window.days ?? 0;
  const accepted = input.decisions.filter(d => d.status.toLowerCase() === "accepted");
  const shownDecisions = new Set<string>();
  const changes = draftChanges(input.changes ?? []);
  const shownChanges = new Set<DraftChange>();
  const changeStep = (c: DraftChange): DraftStepOut | null => {
    const names = (side: DraftChangeSide[]) => side.map(s => s.name).join(", ");
    const what = t.change[c.kind]?.(names(c.before), names(c.after));
    if (!what) return null;
    const day = new Date(c.commit.date);
    const lines = [
      t.changeCommit(c.commit.hash, c.commit.title, Number.isNaN(day.getTime()) ? "" : day.toISOString().slice(0, 10)),
      t.changeConfirmed(c.confirmedVersion),
      t.changeWhy,
      t.basis,
    ];
    return { kind: "commit", commit: c.commit.fullHash, title: cut(t.changeTitle(c.commit.hash, what), TITLE_MAX), body: cut(lines.join("\n"), BODY_MAX) };
  };
  const steps: DraftStepOut[] = [];
  let dropped = 0;
  const push = (step: DraftStepOut) => { if (steps.length < max) steps.push(step); else dropped++; };

  for (const group of input.order) {
    for (const id of group.componentIds) {
      const component = byId.get(id);
      if (!component || component.files === 0) continue;
      const lines: string[] = [t.files(component.files)];
      const others = group.componentIds.filter(x => x !== id && (byId.get(x)?.files ?? 0) > 0);
      if (others.length) lines.push(t.together(others.map(nameOf).join(", ")));
      if (group.buildsOn.length) lines.push(t.buildsOn(group.buildsOn.map(nameOf).join(", ")));
      else if (!others.length) lines.push(t.foundation);
      if (group.usedBy > 0) lines.push(t.usedBy(group.usedBy));
      const h = hot.get(id);
      if (h) {
        lines.push(t.level[h.level](h.commits, days));
        const busy = h.topFiles.filter(f => f.commits >= 2).slice(0, 3);
        if (busy.length) lines.push(t.busy(busy.map(f => `${f.file} (${t.commits(f.commits)})`).join(", ")));
      }
      lines.push(t.basis);
      push({ kind: "component", componentId: id, title: cut(t.read(component.name), TITLE_MAX), body: cut(lines.join("\n"), BODY_MAX) });
      for (const d of accepted) {
        if (shownDecisions.has(d.id) || !d.componentIds.includes(id)) continue;
        shownDecisions.add(d.id);
        push({ kind: "adr", adrId: d.id, title: cut(t.decision(d.title), TITLE_MAX), body: t.decisionBody(component.name) });
      }
      // J3: a confirmed change goes beside the first component it touches in reading order, once.
      for (const c of changes) {
        if (shownChanges.has(c) || !c.componentIds.includes(id)) continue;
        shownChanges.add(c);
        const step = changeStep(c);
        if (step) push(step);
      }
    }
  }
  return {
    title: cut(t.title(input.workspaceName), TITLE_MAX),
    description: t.description,
    steps,
    skippedComponents: input.components.filter(c => c.files === 0).map(c => c.name),
    droppedSteps: dropped,
  };
}
