// Mentor context protocol 1.3 (docs/rq2-protocol.md, docs/mentor-context-audit.md): the ARCHITECTURE block of the
// mentor's PROJECT DATA. The recovered components of the latest milestone (identity, role, generated description, file
// count, representative files), the dependencies between them, the evolution events between consecutive milestones,
// the milestones themselves, the largest dependency changes of the whole mined history and a folder summary of the
// latest snapshot. Used by mentorProjectData (ProjectChatUseCase.ts) for the app's mentor and for RQ2 conditions C1 and
// C2, which receive the same text. Test-set workspaces get it only when the test-set lock is off (testSet.ts).
//
// Design rules: everything is derived from mined data (imports, stored groupings, commits); names, roles and
// descriptions written by the AI are marked as generated; the reference architecture (the RQ1 ground truth) and
// annotators' labels are never inputs; every section has a size cap and says what it left out. Pure and deterministic.
//
// Version 1.4 (the app since 2026-12-26; RQ2 keeps 1.3, whose text does not change) says which commit and which files each
// number belongs to, and never cuts a file path. Reasons: the pilot of the RQ2 evaluation found answers that gave the
// numbers of the newest snapshot to the newest milestone, read growth out of two ways of counting, and made up the end of
// paths that were cut. It also lists the folders that changed between milestones: most changes of a release are smaller than
// a component, so the evolution events do not show them, and the mentor then said that nothing had changed.

import { detectMoves, EVIDENCE_RULE, matchComponents, type ComponentChange, type FileMove } from '../architecture/matching.js';
import { packageChanges, type PackageChange, type PackageSide } from '../architecture/packageChanges.js';

export interface ContextComponent { id: string; name: string; role?: string; description?: string; memberIds: string[] }
export interface ContextMilestone {
  hash: string;
  date: Date | string;
  version?: string;
  /** How the stored grouping was made: cluster-only, cluster+llm, ... */
  generator?: string;
  components: ContextComponent[];
  /** File-level import edges of the milestone (fileDependencies). */
  edges: { source: string; target: string }[];
  /** How many files the milestone has (1.4 only). */
  files?: FileCounts;
  /** Its analyzable files (1.4 only); absent: the files of its components. */
  paths?: string[];
  /** How it follows from the milestone before it (1.4 only). */
  step?: GroupingStep;
}

/** What is known about two consecutive groupings before their components are compared. */
export interface GroupingStep {
  /** The files that moved in between, as Git reads them; null: they are searched by their unique names. */
  moves: FileMove[] | null;
  /**
   * ArchTime made the two in ways that do not compare (regroupedBetween in architecture/regrouped.ts): other versions of its
   * algorithm or import reader, or one from an earlier reading of its commit. Their difference says nothing about the code.
   */
  regrouped: boolean;
}

/**
 * The two ways the files of a commit are counted. `source`: every source file mining reads, tests included (the number of
 * the SNAPSHOTS list). `analyzable`: what is left without tests, declaration files and build output (isAnalyzable in
 * architecture/buildView.ts), the files that milestones, components and folders hold.
 */
export interface FileCounts { source: number; analyzable: number }

export interface ArchitectureContextOptions {
  version: '1.3' | '1.4';
  /** 1.4: the commit that `latestFiles` belongs to, which need not be the newest milestone, and all its source files. */
  snapshot?: { hash: string; sourceFiles: number };
  /** Total characters for the whole block; 1.4 has `folderChangeChars` more for the folders that changed. */
  maxChars: number;
  folderChangeChars: number;
  maxComponents: number;
  representativeFiles: number;
  maxComponentEdges: number;
  maxEvents: number;
  maxFolders: number;
  maxTopChanges: number;
}

/** A commit with its dependency change, for the whole-history ranking (largest first, chosen by the caller's query). */
export interface TopChange { hash: string; date: Date | string; author?: string; title?: string; depAdded: number; depRemoved: number; files?: number; extractor?: string | null }

export const DEFAULT_ARCHITECTURE_CONTEXT: ArchitectureContextOptions = {
  version: '1.3', maxChars: 9_000, folderChangeChars: 2_000, maxComponents: 20, representativeFiles: 3, maxComponentEdges: 25, maxEvents: 30, maxFolders: 15, maxTopChanges: 10,
};

export interface ArchitectureContext {
  text: string;
  /** Short hashes the block names, so the citation check knows them. */
  knownCommits: string[];
  stats: { milestones: number; components: number; componentEdges: number; events: number; folders: number; truncated: boolean };
}

/** The bucket clustering puts unplaced files in; listed as such, never as a component. */
const UNASSIGNED = 'Unassigned Files';
const short = (h: string) => String(h ?? '').trim().toLowerCase().slice(0, 7);
const day = (v: Date | string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? 'unknown date' : d.toISOString().slice(0, 10); };
const clip = (t: string | undefined, max: number) => { const f = String(t ?? '').replace(/\s+/g, ' ').trim(); return f.length > max ? `${f.slice(0, max - 1)}…` : f; };
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A path on one line of the prompt, whatever its name holds (Git allows line breaks): it must not add lines of its own. */
const oneLine = (path: string) => path.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');

/**
 * The paths that fit into `maxChars` together, in their order and each one whole (1.4): a model that sees a cut path makes
 * up its end, so a path that does not fit is left out.
 */
export function wholePaths(paths: string[], maxChars: number): string[] {
  const shown: string[] = [];
  let left = maxChars;
  for (const p of paths) {
    const path = oneLine(p);
    if (path.length > left) continue;
    shown.push(path);
    left -= path.length + 2;
  }
  return shown;
}

/** The first lines of a text that fit into `maxChars`, each one whole (1.4). */
export const wholeLines = (text: string, maxChars: number) =>
  text.length <= maxChars ? text : text.slice(0, Math.max(0, text.lastIndexOf('\n', maxChars)));

/** Folder (first one or two segments) -> number of files, largest first. */
export function folderSummary(files: string[], depth = 2): { folder: string; files: number }[] {
  const counts = new Map<string, number>();
  for (const f of files) {
    const parts = f.split('/');
    const folder = parts.length > 1 ? parts.slice(0, Math.min(depth, parts.length - 1)).join('/') + '/' : '(root)';
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts].map(([folder, n]) => ({ folder, files: n })).sort((a, b) => b.files - a.files || byText(a.folder, b.folder));
}

/** Component -> component import counts, derived from file edges (the same rule as the Architecture Map). */
export function componentEdges(components: ContextComponent[], edges: { source: string; target: string }[]): { from: string; to: string; imports: number }[] {
  const owner = new Map<string, string>();
  for (const c of components) for (const f of c.memberIds) if (!owner.has(f)) owner.set(f, c.name);
  const counts = new Map<string, number>();
  for (const e of edges) {
    const a = owner.get(e.source), b = owner.get(e.target);
    if (!a || !b || a === b || a === UNASSIGNED || b === UNASSIGNED) continue;
    const k = `${a}\u0000${b}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].map(([k, imports]) => { const [from, to] = k.split('\u0000'); return { from, to, imports }; })
    .sort((x, y) => y.imports - x.imports || byText(x.from, y.from) || byText(x.to, y.to));
}

/**
 * The files that are new in the later of two commits, and those of the earlier one that are gone (1.4). Unassigned files
 * count too: the matching of components does not see them, so for it a file that went from there into a component is new.
 * A moved file is neither new nor gone.
 */
function filesOfStep(earlier: string[], later: string[], moves: FileMove[] | null | undefined): { added: Set<string>; removed: Set<string>; moved: number } {
  const had = new Set(earlier), has = new Set(later);
  const added = new Set(later.filter(f => !had.has(f))), removed = new Set(earlier.filter(f => !has.has(f)));
  let moved = 0;
  for (const { from, to } of moves ?? detectMoves([...removed], [...added])) {
    if (removed.has(from) && added.has(to)) { removed.delete(from); added.delete(to); moved++; }
  }
  return { added, removed, moved };
}

/** One change of a folder in a few words, with whole paths (1.4). */
function folderChange(c: PackageChange): string {
  const names = (list: PackageSide[]) => list.map(p => oneLine(p.folder)).join(' + '), n = (files: number) => `${files} file${files === 1 ? '' : 's'}`;
  if (c.kind === 'added') return `new ${names(c.after)} (${n(c.added + c.moved)}${c.moved ? `, ${c.moved} of them moved there` : ''})`;
  if (c.kind === 'removed') return `gone ${names(c.before)} (${c.removed} deleted${c.moved ? `, ${c.moved} moved${c.after.length ? ` to ${names(c.after)}` : ' elsewhere'}` : ''})`;
  if (c.kind === 'restructured') return `replaced files ${c.direct ? 'directly ' : ''}in ${names(c.after)} (${c.added} new, ${c.removed} deleted, ${c.moved} moved)`;
  // Fewer than two parts of some size: single files that went here and there, not a split.
  const inParts = c.after.filter(p => (p.part ?? 0) >= EVIDENCE_RULE.minPartFiles).length > 1 || c.after.some(p => p.folder === c.before[0].folder);
  const told = c.kind === 'renamed' ? (c.folderStays ? 'part of' : 'moved') : c.kind === 'split' && !inParts ? 'scattered' : c.kind;
  const places = c.kind === 'split' ? c.after.map(p => `${oneLine(p.folder)}${p.part && p.part < c.moved ? ` (${p.part})` : ''}`).join(' + ') : names(c.after);
  return `${told} ${names(c.before)} -> ${places} (${n(c.moved)} moved${c.elsewhere ? `, ${c.elsewhere} elsewhere` : ''})`;
}

/**
 * The folders that changed between consecutive milestones, one line for each pair, largest change first (1.4). They are read
 * from the paths alone, so pairs whose groupings do not compare are listed too; there the two commits may have been read by
 * versions of ArchTime of which one left Kotlin files out, so these count only when both commits have some. Every pair gets
 * its share of `maxChars`, and what it does not need goes to the others.
 */
function folderChangeLines(milestones: ContextMilestone[], maxChars: number): { lines: string[]; without: number; truncated: boolean } {
  let without = 0;
  const steps = milestones.slice(1).flatMap((b, i) => {
    const a = milestones[i], moves = b.step?.moves ?? null;
    if (!a.paths || !b.paths) return [];
    const kotlin = (list: string[]) => list.some(f => f.endsWith('.kt')), drop = b.step?.regrouped && kotlin(a.paths) !== kotlin(b.paths);
    const files = (list: string[]) => (drop ? list.filter(f => !f.endsWith('.kt')) : list);
    const told = packageChanges(files(a.paths), files(b.paths), moves).changes.filter(c => c.moved + c.added + c.removed >= EVIDENCE_RULE.minPartFiles).map(folderChange);
    if (!told.length) { without++; return []; }
    return [{ i, head: `- \`${short(a.hash)}\` ${day(a.date)} -> \`${short(b.hash)}\` ${day(b.date)}: `, told }];
  });
  const need = (s: typeof steps[number]) => s.head.length + s.told.join('; ').length + 1, lines = new Map<number, string>();
  let left = maxChars, truncated = false;
  [...steps].sort((a, b) => need(a) - need(b)).forEach((s, k) => {
    const room = left / (steps.length - k), shown: string[] = [];
    let used = s.head.length + 1;
    for (const t of s.told) if (used + t.length + 2 <= (s.told.length > 1 && need(s) > room ? room - 10 : room)) { shown.push(t); used += t.length + 2; }
    const rest = s.told.length - shown.length;
    if (rest) { truncated = true; shown.push(shown.length ? `${rest} more` : `${rest} change${rest === 1 ? '' : 's'}, too long to list`); }
    const line = s.head + shown.join('; ');
    left -= line.length + 1;
    lines.set(s.i, line);
  });
  return { lines: [...lines].sort((a, b) => a[0] - b[0]).map(([, line]) => line), without, truncated };
}

/** Share of the character budget each section may use, so that every section appears even on a large repository. */
const SHARE = { folders: 0.08, components: 0.3, dependencies: 0.12, events: 0.22, milestones: 0.13, topChanges: 0.15 } as const;

const INTRO = 'ARCHITECTURE (computed by ArchTime from the mined imports. Component membership and dependencies are derived from imports; component names, roles and descriptions were written by an AI model and are not facts about the project. Evolution events compare the stored groupings of consecutive milestones.)';
/** 1.4: what the numbers of the block count (isAnalyzable), and the warning against comparing them with the SNAPSHOTS list. */
const FILES_NOTE = 'FILES IN THIS BLOCK: numbers are "analyzable files" unless they say "source files". Analyzable files are the source files without tests (names with .test. or .spec., folders test, tests, __tests__, __mocks__), coverage and build output, so a commit never has more of them than source files. Growth is a difference between two numbers of the same kind.';

/** 1.4: the heading of the folders that changed, with what the lines count. */
const FOLDER_CHANGES = 'FOLDER CHANGES between consecutive milestones (from the file paths alone: no grouping, no AI; a folder stands for everything below it; changes of one or two files are left out). Often smaller than a component, so the events above need not show them:';

/** A section: header, as many lines as fit both the line cap and the character budget, and a note of what did not fit. */
function section(header: string, lines: string[], max: number, what: string, maxChars = Infinity): { text: string; shown: number; truncated: boolean } {
  const shown: string[] = [];
  let used = header.length;
  for (const line of lines.slice(0, max)) {
    if (used + line.length + 1 > maxChars - 40) break;
    shown.push(line);
    used += line.length + 1;
  }
  const rest = lines.length - shown.length;
  return { text: [header, ...shown, ...(rest > 0 ? [`(${rest} more ${what} not listed)`] : [])].join('\n'), shown: shown.length, truncated: rest > 0 };
}

/**
 * The block for milestones given oldest first (at least one). The latest milestone's grouping is described; events come
 * from matching each consecutive pair with the evidence rule (the rule ArchTime itself uses).
 */
export function buildArchitectureContext(milestones: ContextMilestone[], latestFiles: string[], options: Partial<ArchitectureContextOptions> = {}, topChanges: TopChange[] = []): ArchitectureContext {
  const o = { ...DEFAULT_ARCHITECTURE_CONTEXT, ...options };
  const v14 = o.version === '1.4';
  const known = new Set<string>();
  if (!milestones.length) return { text: '', knownCommits: [], stats: { milestones: 0, components: 0, componentEdges: 0, events: 0, folders: 0, truncated: false } };
  const latest = milestones[milestones.length - 1];
  for (const m of milestones) known.add(short(m.hash));
  if (v14 && o.snapshot) known.add(short(o.snapshot.hash));

  const fanIn = new Map<string, number>();
  for (const e of latest.edges) fanIn.set(e.target, (fanIn.get(e.target) ?? 0) + 1);
  const comps = latest.components.filter(c => c.memberIds.length && c.name !== UNASSIGNED)
    .sort((a, b) => b.memberIds.length - a.memberIds.length || byText(a.name, b.name));
  const unassigned = latest.components.find(c => c.name === UNASSIGNED)?.memberIds.length ?? 0;
  const compLines = comps.map(c => {
    const reps = [...c.memberIds].sort((a, b) => (fanIn.get(b) ?? 0) - (fanIn.get(a) ?? 0) || byText(a, b)).slice(0, o.representativeFiles);
    const paths = v14 ? wholePaths(reps, 90 * o.representativeFiles) : reps.map(r => clip(r, 90));
    const desc = c.description ? `; description (generated): ${clip(c.description, 160)}` : '';
    return `- ${clip(c.name, 60)}${c.role ? ` [${c.role}]` : ''}: ${c.memberIds.length} files${paths.length ? `; e.g. ${paths.join(', ')}` : ''}${desc}`;
  });
  const deps = componentEdges(latest.components, latest.edges).map(d => `- ${clip(d.from, 60)} -> ${clip(d.to, 60)} (${d.imports} imports)`);

  const events: string[] = [], notCompared: string[] = [];
  let renames = 0;
  for (let i = 1; i < milestones.length; i++) {
    const a = milestones[i - 1], b = milestones[i], step = v14 ? b.step : undefined;
    if (step?.regrouped) {
      notCompared.push(`\`${short(a.hash)}\` and \`${short(b.hash)}\``);
      continue;
    }
    // 1.4 keeps a name on one line, as the list of components does: an AI model wrote it, and it must not add lines of its own.
    const name = (list: ContextComponent[]) => new Map(list.map(c => [c.id, v14 ? clip(c.name, 60) : c.name]));
    const na = name(a.components), nb = name(b.components);
    const follow = (list: ContextComponent[]) => list.filter(c => c.name !== UNASSIGNED);
    const m = matchComponents(follow(a.components), follow(b.components), { evidence: EVIDENCE_RULE, moves: step?.moves });
    const all = (x: ContextMilestone) => x.paths ?? x.components.flatMap(c => c.memberIds);
    const files = v14 ? filesOfStep(all(a), all(b), step?.moves) : null;
    const { added, removed, moved } = files ? { added: files.added.size, removed: files.removed.size, moved: files.moved } : m.files;
    /** A component of files that were there before, or still are, but unassigned: the matching calls them new, or deleted. */
    const reason = (c: ComponentChange) => {
      const members = (c.reason === 'new-files' ? b.components.find(x => x.id === c.after[0]) : c.reason === 'deleted' ? a.components.find(x => x.id === c.before[0]) : undefined)?.memberIds ?? [];
      const there = files ? members.filter(f => !files.added.has(f) && !files.removed.has(f)).length : 0;
      return there ? `${there} of ${members.length} files ${c.reason === 'deleted' ? 'are unassigned now' : 'were unassigned before'}` : c.reason;
    };
    for (const c of m.changes) {
      // Kept and renamed are not architectural changes (RQ1 judges split, merged, restructured, added and removed); a
      // rename only reflects another generated name, so it is counted, not listed.
      if (c.kind === 'kept') continue;
      if (c.kind === 'renamed') { renames++; continue; }
      const before = c.before.map(id => na.get(id) ?? id).join(' + '), after = c.after.map(id => nb.get(id) ?? id).join(' + ');
      events.push(`- ${c.kind}${c.reason ? ` (${reason(c)})` : ''}: ${before || '—'} -> ${after || '—'} between \`${short(a.hash)}\` ${day(a.date)} and \`${short(b.hash)}\` ${day(b.date)} (files in this step: +${added} -${removed}, ${moved} moved)`);
    }
  }
  // Snapshots without a release tag store their hash as version; it is not repeated.
  const filesText = (m: ContextMilestone) => {
    const inComponents = new Set(m.components.flatMap(c => c.memberIds)).size;
    if (!v14) return `${inComponents} files`;
    return m.files ? `${m.files.analyzable} analyzable files (${m.files.source} source files)` : `${inComponents} analyzable files`;
  };
  const msLines = milestones.map(m => `- \`${short(m.hash)}\`${m.version && short(m.version) !== short(m.hash) ? ` ${clip(m.version, 30)}` : ''} ${day(m.date)}: ${filesText(m)}, ${m.components.filter(c => c.name !== UNASSIGNED && c.memberIds.length).length} components${m.generator ? `, grouping ${m.generator}` : ''}`);
  const folders = folderSummary(latestFiles).map(f => `- ${v14 ? oneLine(f.folder) : clip(f.folder, 80)}: ${f.files} files`);
  for (const c of topChanges) known.add(short(c.hash));
  const topLines = topChanges.map(c => `- \`${short(c.hash)}\` ${day(c.date)}${c.author ? ` by ${clip(c.author, 40)}` : ''}: +${c.depAdded}/-${c.depRemoved} dependencies${c.files === undefined ? '' : v14 ? `, snapshot of ${c.files} source files` : `, ${c.files} files`}${c.title ? ` "${clip(c.title, 80)}"` : ''}`);

  const intro = v14 ? `${INTRO}\n${FILES_NOTE}` : INTRO;
  // 1.4 lists every milestone (at most a dozen lines): they stand oldest first, so a full section dropped the newest ones.
  // The other sections share the room that is left.
  const milestoneSection = section(`MILESTONES (oldest first, ${milestones.length}):`, msLines, milestones.length, 'milestones', v14 ? Infinity : o.maxChars * SHARE.milestones);
  const room = v14 ? (o.maxChars - intro.length - milestoneSection.text.length - 12) / (1 - SHARE.milestones) : o.maxChars;
  const foldersHeader = !v14 ? `FOLDERS of the latest snapshot \`${short(latest.hash)}\` (${latestFiles.length} files):`
    : !o.snapshot ? 'FOLDERS of the latest snapshot: none recorded'
    : `FOLDERS of the latest snapshot \`${short(o.snapshot.hash)}\` (${latestFiles.length} analyzable files, ${o.snapshot.sourceFiles} source files${short(o.snapshot.hash) === short(latest.hash) ? '' : `; another commit than the newest milestone \`${short(latest.hash)}\``}):`;
  // One line for all steps that were not compared, above the events: it is no event, takes none of their places and is not counted with them.
  const skipped = notCompared.length ? `\nNot compared, because ArchTime read or grouped the two commits in different ways, so their difference says nothing about the project: ${notCompared.join('; ')}.` : '';
  // Outside the room of the other sections, which stay as they were.
  const changed = v14 ? folderChangeLines(milestones, o.folderChangeChars - FOLDER_CHANGES.length - 60) : null, same = changed?.without ?? 0;
  const folderChanges = changed && (changed.lines.length || same) ? [{
    text: [FOLDER_CHANGES, ...(changed.lines.length ? changed.lines : ['- none']), ...(changed.lines.length && same ? [`(no folder changed in ${same} other step${same === 1 ? '' : 's'})`] : [])].join('\n'),
    shown: changed.lines.length, truncated: changed.truncated,
  }] : [];
  const sections = [
    section(foldersHeader, folders, o.maxFolders, 'folders', room * SHARE.folders),
    section(`COMPONENTS at milestone \`${short(latest.hash)}\` ${day(latest.date)} (${comps.length} components${unassigned ? `, ${unassigned} files unassigned` : ''}):`, compLines, o.maxComponents, 'components', room * SHARE.components),
    section('COMPONENT DEPENDENCIES (imports between components):', deps.length ? deps : ['- none'], o.maxComponentEdges, 'dependencies', room * SHARE.dependencies),
    section(`EVOLUTION EVENTS between consecutive milestones (${events.length}; ${renames} renames not listed):${skipped}`, events.length || skipped ? events : ['- none reported'], o.maxEvents, 'events', room * SHARE.events),
    ...folderChanges,
    milestoneSection,
    ...(topChanges.length ? [section('LARGEST DEPENDENCY CHANGES over the whole mined history (added + removed):', topLines, o.maxTopChanges, 'commits', room * SHARE.topChanges)] : []),
  ];
  let text = [intro, ...sections.map(s => s.text)].join('\n\n');
  let truncated = sections.some(s => s.truncated);
  const maxChars = o.maxChars + (folderChanges.length ? o.folderChangeChars : 0);
  if (text.length > maxChars) { text = `${v14 ? wholeLines(text, maxChars) : text.slice(0, maxChars)}\n(architecture data truncated)`; truncated = true; }
  return {
    // Only commits still named after truncation count as known to the model.
    text, knownCommits: [...known].filter(h => text.includes(`\`${h}\``)).sort(),
    stats: { milestones: milestones.length, components: comps.length, componentEdges: deps.length, events: events.length, folders: folders.length, truncated },
  };
}

// ── Protocol 1.3 and 1.4: assembling the mentor's PROJECT DATA ─────────────────────────────────────────────────────

/** Milestones the block describes: every stored grouping when there are few, otherwise `max` spread evenly (first and last kept). */
export const MAX_CONTEXT_MILESTONES = 12;
export function pickMilestones<T>(items: T[], max = MAX_CONTEXT_MILESTONES): T[] {
  if (items.length <= max) return items;
  const picked = new Set<number>();
  for (let k = 0; k < max; k++) picked.add(Math.round((k * (items.length - 1)) / (max - 1)));
  return [...picked].sort((a, b) => a - b).map(i => items[i]);
}

export interface MentorContext {
  text: string;
  knownCommits: string[];
  version: '1.2' | '1.3' | '1.4';
  /** True when the ARCHITECTURE block was withheld by the test-set lock (testSet.ts). */
  withheld: boolean;
  /** Sizes of the block, or null without one (1.2, withheld, or no stored grouping). */
  architecture: ArchitectureContext['stats'] | null;
}

export const WITHHELD_NOTE = 'ARCHITECTURE: withheld for this workspace (test-set lock while RQ1-B is annotated).';
export const NO_ARCHITECTURE_NOTE = 'ARCHITECTURE: none recorded yet (no stored component grouping for this workspace).';

/**
 * The PROJECT DATA of one version: the snapshot/evidence part, then (1.3 and 1.4) the ARCHITECTURE block, a note that it
 * was withheld, or a note that none exists. C1 and C2 receive exactly this text (rq2.ts messagesFor).
 */
export function assembleMentorContext(input: {
  version: MentorContext['version']; base: { text: string; knownCommits: string[] }; architecture: ArchitectureContext | null; withheld: boolean;
}): MentorContext {
  if (input.version === '1.2') return { text: input.base.text, knownCommits: input.base.knownCommits, version: '1.2', withheld: false, architecture: null };
  const block = input.withheld ? WITHHELD_NOTE : input.architecture?.text ? input.architecture.text : NO_ARCHITECTURE_NOTE;
  const known = new Set([...input.base.knownCommits, ...(input.withheld ? [] : input.architecture?.knownCommits ?? [])]);
  return {
    text: `${input.base.text}\n\n${block}`, knownCommits: [...known].sort(), version: input.version, withheld: input.withheld,
    architecture: input.withheld || !input.architecture?.text ? null : input.architecture.stats,
  };
}
