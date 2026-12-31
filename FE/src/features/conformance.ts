import { apiRequest } from '../api/client.ts';
import { cx } from './conformance-messages.ts';

// The conformance check (RF-08, UC-40, UC-41): how the code of each snapshot after the baseline departs from the
// confirmed component diagram. The server computes everything; this module reads it and words it for people.

export type FindingType = 'forbidden-dependency' | 'missing-required-dependency' | 'undeclared-dependency' | 'convention';
export type DecisionKind = 'fix' | 'accept' | 'dismiss';
/** Where a finding stands: `fix_requested` is still open work; `resolved` means a later commit no longer has it. */
export type ResolutionStatus = 'open' | 'fix_requested' | 'resolved' | 'accepted' | 'dismissed';

/** One import behind a finding. Newer servers say when it only takes types, and when it is not a plain import statement. */
export interface FindingImport { from: string; to: string; typeOnly?: boolean; via?: readonly string[] }
/** Where a problem that came back is, compared with the files it was fixed in. Files only: lines are never compared. */
export type RecurrencePlace = 'same-files' | 'other-files' | 'some-files' | 'unknown';

export interface Finding {
  id: string;
  snapshotId: string;
  snapshotHash: string;
  commitDate: string;
  key: string;
  type: FindingType;
  ruleId: string | null;
  ruleName: string | null;
  severity: 'error' | 'warning';
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  imports: FindingImport[];
  importCount: number;
  files: string[];
  decision: { kind: DecisionKind; note: string; by: string; at: string; inheritedFrom?: string | null } | null;
  explanation: { text: string; model: string; at: string } | null;
  outdated: boolean;
  /** Older servers leave these out; read the status with `resolutionOf`. */
  resolutionStatus?: ResolutionStatus;
  assigneeId?: string | null;
  assigneeName?: string | null;
  resolvedByHash?: string | null;
  resolvedAt?: string | null;
  /** A fix asked for on a side branch that was no longer needed at the merge `resolvedByHash`. Older servers leave it out. */
  resolvedAtMerge?: boolean;
  /** The commit it was found in left the repository (squashed, amended); the default branch is without it at `resolvedByHash`. */
  resolvedBranchGone?: boolean;
  /** The problem had been fixed by this commit and is back. */
  recurredAfter?: string | null;
  /** Older servers leave it out. */
  recurrence?: { after?: string; place?: RecurrencePlace | string } | null;
  commitUrl?: string | null;
  resolvedByUrl?: string | null;
}

export interface Check {
  snapshotId: string;
  snapshotHash: string;
  commitDate: string;
  checkedAt: string;
  counts: { findings: number; errors: number; warnings: number; unmappedFiles: number; files: number };
  unresolvedRules: string[];
  stale: boolean;
}

/** The latest background check of the workspace. */
export interface CheckJob { id: string; status: string; progress: number; stage: string; error: string | null; finishedAt: string | null }

/** The newest commit of the default branch is not checked yet, or the diagram or the rules changed since it was. */
export type Waiting = 'newest-commit' | 'diagram';

export interface Overview {
  confirmed: boolean;
  baselineCommit: string | null;
  componentsWithoutPaths: string[];
  checks: Check[];
  /** The newest checked commit of the default branch; null when there is none, absent from an older server. */
  head?: { snapshotId: string; snapshotHash: string; commitDate: string } | null;
  /** Why findings about the code are not announced yet; null when nothing is awaited, absent from an older server. */
  waiting?: Waiting | null;
  /** Null when no background check was ever started (or the server is older). */
  job?: CheckJob | null;
}

// Labels are read when shown, so they follow the chosen language.
const typeOf = (label: 'forbidden' | 'missing' | 'undeclared' | 'convention') => ({ get label() { return cx(label); }, get help() { return cx(`${label}Help`); } });
export const FINDING_TYPES: Record<FindingType, { readonly label: string; readonly help: string }> = {
  'forbidden-dependency': typeOf('forbidden'),
  'missing-required-dependency': typeOf('missing'),
  'undeclared-dependency': typeOf('undeclared'),
  convention: typeOf('convention'),
};

const decisionOf = (kind: DecisionKind, color: string, needsNote: boolean) => ({
  color, needsNote, get label() { return cx(kind); }, get verb() { return cx(`${kind}Verb`); }, get help() { return cx(`${kind}Help`); },
});
export const DECISIONS: Record<DecisionKind, { readonly label: string; readonly verb: string; color: string; readonly help: string; needsNote: boolean }> = {
  fix: decisionOf('fix', 'red', false),
  accept: decisionOf('accept', 'blue', true),
  dismiss: decisionOf('dismiss', 'default', true),
};

const STATUSES: Record<ResolutionStatus, { readonly label: string; color: string; readonly help: string }> = {
  open: { color: 'orange', get label() { return cx('statusOpen'); }, get help() { return cx('statusOpenHelp'); } },
  fix_requested: { color: 'red', get label() { return cx('statusFix'); }, get help() { return cx('statusFixHelp'); } },
  resolved: { color: 'green', get label() { return cx('statusResolved'); }, get help() { return cx('statusResolvedHelp'); } },
  accepted: { color: 'blue', get label() { return cx('accept'); }, get help() { return cx('acceptHelp'); } },
  dismissed: { color: 'default', get label() { return cx('dismiss'); }, get help() { return cx('dismissHelp'); } },
};
export const RESOLUTIONS = STATUSES;

/** The status the server sent, else (an older server) the one its decision implies. */
export function resolutionOf(f: Pick<Finding, 'resolutionStatus' | 'decision'>): ResolutionStatus {
  if (f.resolutionStatus && Object.hasOwn(STATUSES, f.resolutionStatus)) return f.resolutionStatus;
  return f.decision ? ({ fix: 'fix_requested', accept: 'accepted', dismiss: 'dismissed' } as const)[f.decision.kind] : 'open';
}

/** Lists of the findings page. `mine` and `resolved` look at every checked commit; the others at the chosen one. */
export type FindingView = 'open' | 'mine' | 'resolved' | 'decided' | 'all';
export const isWorkspaceWide = (view: FindingView) => view === 'mine' || view === 'resolved';

/** Whether a finding belongs in a list. A requested fix is open until the code changes. */
export function inView(f: Finding, view: FindingView, userId?: string): boolean {
  const status = resolutionOf(f);
  if (view === 'all') return true;
  if (view === 'resolved') return status === 'resolved';
  if (view === 'decided') return status === 'accepted' || status === 'dismissed';
  if (view === 'mine') return status === 'fix_requested' && !!userId && f.assigneeId === userId;
  return status === 'open' || status === 'fix_requested';
}

/** The same problem is found again in each later commit: one row for each, at its newest commit. */
export function latestPerProblem(findings: readonly Finding[]): Finding[] {
  const newest = new Map<string, Finding>();
  for (const f of findings) {
    const key = `${f.key}|${f.resolvedByHash ?? ''}`, seen = newest.get(key);
    if (!seen || Date.parse(f.commitDate) > Date.parse(seen.commitDate)) newest.set(key, f);
  }
  return [...newest.values()].sort((a, b) => Date.parse(b.commitDate) - Date.parse(a.commitDate));
}

/** What a project manager can still decide. A resolved finding can only be reopened ("this commit did not fix it"). */
export function actionsFor(status: ResolutionStatus): (DecisionKind | 'reopen')[] {
  if (status === 'open') return ['fix', 'accept', 'dismiss'];
  if (status === 'fix_requested') return ['fix', 'accept', 'dismiss', 'reopen'];
  return ['reopen'];
}

/** A link to a github.com repository page, or null: nothing else the server sends is opened. */
export function githubUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password && !url.port ? url.href : null;
  } catch { return null; }
}

/** The pull requests page of the repository a commit link points into. */
export function pullRequestsUrl(commitUrl: unknown): string | null {
  const repo = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?=\/)/.exec(githubUrl(commitUrl) ?? '')?.[0];
  return repo ? `${repo}/pulls` : null;
}

/** Plain text about a finding, to paste into a pull request or a task. */
export function fixBrief(f: Finding): string {
  const lines = [findingTitle(f), cx('briefCommit', { hash: f.snapshotHash })];
  if (f.decision?.note) lines.push(cx('briefNote', { note: f.decision.note }));
  if (f.imports.length) lines.push('', ...f.imports.slice(0, 20).map(i => `- ${i.from} -> ${i.to}${importNote(i) && ` (${importNote(i)})`}`));
  if (f.importCount > 20) lines.push(cx('briefMore', { n: f.importCount - 20 }));
  return lines.join('\n');
}

const VIA = { reexport: 'viaReexport', require: 'viaRequire', dynamic: 'viaDynamic', 'import-type': 'viaImportType' } as const;
/** How an import is written when it is not a plain one ("re-export, types only"); empty for a plain import. */
export function importNote(i: FindingImport): string {
  const via = (i.via ?? []).filter((v): v is keyof typeof VIA => Object.hasOwn(VIA, v));
  // An import("…") inside a type takes types only by itself: once is enough.
  return [...via.map(v => cx(VIA[v])), ...(i.typeOnly && !via.includes('import-type') ? [cx('importTypes')] : [])].join(', ');
}

const PLACE = { 'same-files': 'placeSame', 'other-files': 'placeOther', 'some-files': 'placeSome' } as const;
/** What "back again" says and does not say: the same rule and components, a new record, and which files when known. */
export function recurrenceText(f: Pick<Finding, 'recurredAfter' | 'recurrence' | 'ruleName'>): string {
  if (!f.recurredAfter) return '';
  const place = f.recurrence?.place ?? 'unknown';
  return [
    cx(f.ruleName ? 'recurredRule' : 'recurredKind', { hash: f.recurredAfter.slice(0, 7) }),
    Object.hasOwn(PLACE, place) ? cx(PLACE[place as keyof typeof PLACE]) : '',
  ].filter(Boolean).join(' ');
}

/** One line saying what the finding is, for lists and screen readers. */
export function findingTitle(f: Pick<Finding, 'type' | 'sourceName' | 'targetName' | 'ruleName'>): string {
  // A convention finding (T5) carries its whole sentence.
  if (f.type === 'convention') return f.ruleName ?? cx('noConvention');
  const pair = `${f.sourceName} → ${f.targetName}`;
  const by = f.ruleName ? cx('byRule', { rule: f.ruleName }) : '';
  if (f.type === 'forbidden-dependency') return cx('isForbidden', { pair, by });
  if (f.type === 'missing-required-dependency') return cx('isMissing', { pair, by });
  return cx('notInDiagram', { pair });
}

/** The check to show first: the newest commit checked. */
export const latestCheck = (checks: Check[]): Check | null =>
  checks.reduce<Check | null>((best, c) => (!best || Date.parse(c.commitDate) > Date.parse(best.commitDate) ? c : best), null);

/** The commit the page opens on: the head of the default branch, since a side branch can have a later date
 * (with many of them, the head is not even among the newest checks the server lists). */
export const startCommit = (o: Pick<Overview, 'checks' | 'head'>): string | undefined =>
  o.head?.snapshotId ?? latestCheck(o.checks)?.snapshotId;

/** The problems of a commit; null when the list reached the limit, so what is not in it may still be there. */
export const problemsOf = (findings: readonly Finding[]): ReadonlySet<string> | null =>
  findings.length < FINDINGS_LIMIT ? new Set(findings.filter(f => !f.outdated && resolutionOf(f) !== 'resolved').map(f => f.key)) : null;

/**
 * Whether an open finding of an earlier commit or another branch is not a problem of the newest commit. False when that is not
 * known, as when the newest commit was itself checked under an earlier diagram or earlier rules (`atHead` is then null).
 * A commit message never changes, so a convention finding is not judged by a later commit.
 */
export function missingAtHead(f: Finding, head: Overview['head'], atHead: ReadonlySet<string> | null): boolean {
  if (!head || !atHead || f.type === 'convention' || f.snapshotId === head.snapshotId) return false;
  const status = resolutionOf(f);
  return (status === 'open' || status === 'fix_requested') && !atHead.has(f.key);
}

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/conformance`;
const json = (body: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function fetchOverview(projectId: string, signal?: AbortSignal): Promise<Overview> {
  const res = await apiRequest<{ data: Overview }>(base(projectId), { signal });
  return res.data;
}

export type FindingsQuery = { snapshotId?: string; status?: 'open' | 'decided' | 'resolved'; limit?: number };

export async function fetchFindings(projectId: string, query: FindingsQuery, signal?: AbortSignal): Promise<Finding[]> {
  const params = new URLSearchParams();
  if (query.snapshotId) params.set('snapshotId', query.snapshotId);
  if (query.status) params.set('status', query.status);
  if (query.limit) params.set('limit', String(query.limit));
  const res = await apiRequest<{ data: { findings: Finding[] } }>(`${base(projectId)}/findings?${params}`, { signal });
  return res.data.findings;
}

/** The most findings one request returns (the server's limit). */
export const FINDINGS_LIMIT = 500;

/**
 * One finding by its id, however old. The newest findings are read first; in a long history the finding of an old link is
 * beyond them, so each status is read next, then the older checked commits one by one. Null when none of them has it.
 */
export async function locateFinding(id: string, read: (query: FindingsQuery) => Promise<Finding[]>, checks: () => Promise<readonly Check[]>): Promise<Finding | null> {
  const among = (lists: readonly Finding[][]) => lists.flat().find(f => f.id === id) ?? null;
  const newest = await read({ limit: FINDINGS_LIMIT });
  const first = among([newest]);
  if (first || newest.length < FINDINGS_LIMIT) return first;
  const byStatus = among(await Promise.all((['open', 'resolved', 'decided'] as const).map(status => read({ status, limit: FINDINGS_LIMIT }))));
  if (byStatus) return byStatus;
  const reached = Math.min(...newest.map(f => Date.parse(f.commitDate)));
  const older = (await checks()).filter(c => c.counts.findings > 0 && !(Date.parse(c.commitDate) > reached));
  for (let i = 0; i < older.length; i += 5) {
    const found = among(await Promise.all(older.slice(i, i + 5).map(c => read({ snapshotId: c.snapshotId, limit: FINDINGS_LIMIT }))));
    if (found) return found;
  }
  return null;
}

/**
 * Starts the check as a background job on the server and answers at once; follow it through `Overview.job`. Commits
 * already checked against the current diagram and rules are skipped (the server's `force` is left to scripts).
 */
export async function runCheck(projectId: string): Promise<{ jobId: string }> {
  const res = await apiRequest<{ data: { jobId: string } }>(base(projectId), { method: 'POST', ...json({}) });
  return res.data;
}

export const isRunning = (job: CheckJob | null | undefined): job is CheckJob => !!job && (job.status === 'queued' || job.status === 'running');

/**
 * Why the new findings cannot be e-mailed now: a check is still running, or a check has to come first (`Waiting`). An older
 * server does not say; there, the newest commit was checked against an older diagram or older rules, so its findings may be
 * gone. The baseline itself is never checked again, so it does not count.
 */
export function mailBlocked(o: Pick<Overview, 'checks' | 'head' | 'job' | 'baselineCommit' | 'waiting'>): 'checking' | Waiting | null {
  if (isRunning(o.job)) return 'checking';
  if (o.waiting !== undefined) return o.waiting;
  const head = o.checks.find(c => c.snapshotId === o.head?.snapshotId);
  return head?.stale && !o.baselineCommit?.startsWith(head.snapshotHash) ? 'diagram' : null;
}

/**
 * Whether a commit's findings are only its history: it was checked under an earlier diagram or earlier rules and no check is
 * to come (the diagram was confirmed again after it). False for an older server, which does not say what is awaited.
 */
export function underEarlierRules(o: Pick<Overview, 'checks' | 'job' | 'waiting'>, snapshotId: string | undefined): boolean {
  return o.waiting === null && !isRunning(o.job) && !!o.checks.find(c => c.snapshotId === snapshotId)?.stale;
}

/** Why a check could not start, in words: another job for the workspace is the usual reason. */
export function startProblem(error: unknown): string {
  const status = (error as { status?: number })?.status;
  const message = error instanceof Error ? error.message : '';
  if (status === 409 && /already queued or running/i.test(message)) {
    return cx('otherJob');
  }
  return message || cx('cannotStart');
}

/** `problems`: what the e-mail lists (the same finding in several commits counts once). */
export interface NotifyResult { findings: number; problems?: number; sent: number; recipients: number; /** Findings about the code were held back. */ waiting?: Waiting | null }

/** E-mails the new findings now (same rules as the automatic e-mail after a fetch or mine: each finding once). */
export async function notifyFindings(projectId: string): Promise<NotifyResult> {
  return (await apiRequest<{ data: NotifyResult }>(`${base(projectId)}/notify`, { method: 'POST' })).data;
}

/** What to tell the project manager after pressing "E-mail new findings". */
export function notifyMessage(r: NotifyResult): { kind: 'success' | 'info' | 'warning' | 'error'; text: string } {
  if (r.waiting) {
    const held = cx(r.waiting === 'diagram' ? 'heldDiagram' : 'heldNewest');
    if (!r.findings) return { kind: 'info', text: held };
    const rest = notifyMessage({ ...r, waiting: null });
    return { kind: rest.kind === 'success' ? 'info' : rest.kind, text: `${rest.text} ${held}` };
  }
  const n = r.problems ?? r.findings;
  const findings = cx('newFindings', { count: n });
  if (!r.findings) return { kind: 'info', text: cx('nothingNew') };
  if (!r.recipients) return { kind: 'warning', text: cx('nobody', { findings }) };
  if (!r.sent) return { kind: 'error', text: cx('notSent', { findings }) };
  if (r.sent < r.recipients) {
    const text = cx('mailed', { findings, people: cx('someOf', { sent: r.sent, count: r.recipients }) });
    return { kind: 'warning', text: `${text} ${cx('mailRest', { count: r.recipients - r.sent })}` };
  }
  return { kind: 'success', text: cx('mailed', { findings, people: cx('people', { count: r.recipients }) }) };
}

/** The people a fix can be given to, as the server accepts them. */
export async function fetchAssignees(projectId: string, signal?: AbortSignal): Promise<{ userId: string; name: string }[]> {
  return (await apiRequest<{ data: { assignees: { userId: string; name: string }[] } }>(`${base(projectId)}/assignees`, { signal })).data.assignees;
}

export async function decideFinding(projectId: string, findingId: string, decision: DecisionKind | 'reopen', note = '', assigneeId?: string | null): Promise<Finding> {
  // Only a fix has an assignee; leaving it out assigns nobody.
  const body = { decision, note, ...(decision === 'fix' && assigneeId ? { assigneeId } : {}) };
  const res = await apiRequest<{ data: { finding: Finding } }>(`${base(projectId)}/findings/${encodeURIComponent(findingId)}/decision`, { method: 'PUT', ...json(body) });
  return res.data.finding;
}

export async function explainFinding(projectId: string, findingId: string, refresh = false): Promise<Finding> {
  const res = await apiRequest<{ data: { finding: Finding } }>(`${base(projectId)}/findings/${encodeURIComponent(findingId)}/explanation`, { method: 'POST', ...json({ refresh }) }, 90_000);
  return res.data.finding;
}
