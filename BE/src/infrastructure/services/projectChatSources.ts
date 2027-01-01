import { MENTOR_CONTEXT_VERSION, type ChatEvidence, type ChatSnapshot, type MentorContextVersion } from "../../application/use-cases/llm/ProjectChatContext.js";
import type {
  ChatRunLog, ChatSources, MinedCommit, MentorDataSource, MentorMappedSnapshot, MentorSnapshotGraph, MinedCommitLookup, ViewerQuestionCount,
} from "../../application/use-cases/llm/ProjectChatUseCase.js";
import type { ContextComponent, TopChange } from "../../domain/mentor/architectureContext.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { EvidenceModel } from "../database/models/EvidenceModel.js";
import { LlmRunModel } from "../database/models/LlmRunModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { AiCreditService } from "./AiCreditService.js";
import { ArchitectureService } from "./ArchitectureService.js";
import { LlmRunService } from "./LlmRunService.js";
import { aiModelAccess } from "./architecturePorts.js";
import { evidenceBasis } from "../../config/method.js";
import { defaultSnapshot, historyQuery } from "./snapshotPolicy.js";
import { chatFocusSource } from "./chatFocusSource.js";
import { snapshotViewSource } from "./snapshotViewSource.js";

// What the mentor (ProjectChatUseCase) reads and writes, on MongoDB. Shared with the RQ2 scripts through mentorData, so
// both see the same project data.

export const mentorData: MentorDataSource = {
  recentSnapshots: (projectId, limit) =>
    SnapshotModel.find({ projectId }).sort({ date: -1 }).limit(limit).select("-nodes -edges").lean<ChatSnapshot[]>(),
  countSnapshots: (projectId) => SnapshotModel.countDocuments({ projectId }),
  recentEvidences: (projectId, limit) =>
    EvidenceModel.find({ projectId }).sort({ date: -1 }).limit(limit).select("-diffBefore -diffAfter").lean<ChatEvidence[]>(),
  countEvidences: (projectId) => EvidenceModel.countDocuments({ projectId }),
  latestGraph: (projectId) =>
    SnapshotModel.findOne({ projectId }).sort({ date: -1 }).select("hash title nodes edges").lean<MentorSnapshotGraph | null>(),
  mappings: (projectId) =>
    ArchitectureMappingModel.find({ projectId }).select("snapshotId generator components").lean<{ snapshotId: string; generator?: string; components: ContextComponent[] }[]>(),
  mappedSnapshots: (projectId, snapshotIds) =>
    SnapshotModel.find({ projectId, _id: { $in: snapshotIds } }).select("hash date version nodes edges").sort({ date: 1 }).lean<MentorMappedSnapshot[]>(),
  topChanges: (projectId, limit) => SnapshotModel.aggregate<TopChange>([
    { $match: { projectId, missingSince: null } },
    { $addFields: { total: { $add: [{ $ifNull: ["$depAdded", 0] }, { $ifNull: ["$depRemoved", 0] }] } } },
    { $match: { total: { $gt: 0 } } },
    { $sort: { total: -1, date: -1 } },
    { $limit: limit },
    { $project: { _id: 0, hash: 1, date: 1, author: 1, title: 1, depAdded: 1, depRemoved: 1, files: 1 } },
  ]),
};

/** The largest raw dependency changes among `scope`'s snapshots (as mentorData.topChanges ranks them). */
const rawTopChanges = (scope: Record<string, unknown>, limit: number) => SnapshotModel.aggregate<TopChange>([
  { $match: scope },
  { $addFields: { total: { $add: [{ $ifNull: ["$depAdded", 0] }, { $ifNull: ["$depRemoved", 0] }] } } },
  { $match: { total: { $gt: 0 } } },
  { $sort: { total: -1, date: -1 } },
  { $limit: limit },
  { $project: { _id: 0, hash: 1, date: 1, author: 1, title: 1, depAdded: 1, depRemoved: 1, files: 1, extractor: 1 } },
]);

/** The commits of `scope` with the largest resolved file-dependency change (Snapshot.resolvedAdded / resolvedRemoved). */
const resolvedTopChanges = (scope: Record<string, unknown>, limit: number) => SnapshotModel.aggregate<TopChange>([
  { $match: { ...scope, resolvedAdded: { $type: "number" }, resolvedRemoved: { $type: "number" } } },
  { $addFields: { total: { $add: ["$resolvedAdded", "$resolvedRemoved"] } } },
  { $match: { total: { $gt: 0 } } },
  { $sort: { total: -1, date: -1 } },
  { $limit: limit },
  // TopChange (domain/mentor, frozen) names its counts depAdded / depRemoved; here they carry the file dependencies.
  { $project: { _id: 0, hash: 1, date: 1, author: 1, title: 1, depAdded: "$resolvedAdded", depRemoved: "$resolvedRemoved", files: 1, extractor: 1 } },
]);

/**
 * The commits of the project that left the repository (a force-push, a deleted branch): the citation check knows none of
 * them, so their evidence is not given either. None under ARCHTIME_METHOD=v1, which lists every record as published.
 */
async function vanishedCommits(projectId: string): Promise<string[]> {
  if (evidenceBasis() === "raw") return [];
  return (await SnapshotModel.find({ projectId, missingSince: { $ne: null } }).select("hash").lean<{ hash: string }[]>()).map(s => s.hash);
}

/**
 * What the product's mentor reads: the research data source with
 * - file dependencies first (decision Q-29): under ARCHTIME_METHOD=v1 the product reads raw too, and a workspace mined
 *   before file dependencies were counted keeps the raw ranking of its largest changes (the context says so);
 * - the project's timeline (decision Q-30, snapshotPolicy.ts): the snapshots, the latest graph, the groupings followed and
 *   the largest changes are those of the default branch's first-parent line once mining read it, else every snapshot
 *   still in the repository by date; never a commit a force-push removed. The change evidence covers every branch.
 * The research scripts keep `mentorData` (every snapshot by date, raw counts, as published).
 */
export const productMentorData: MentorDataSource = {
  ...mentorData,
  async recentSnapshots(projectId, limit) {
    const { filter, sort } = await historyQuery(projectId);
    return SnapshotModel.find(filter).sort(sort).limit(limit).select("-nodes -edges").lean<ChatSnapshot[]>();
  },
  async countSnapshots(projectId) {
    return SnapshotModel.countDocuments((await historyQuery(projectId)).filter);
  },
  async recentEvidences(projectId, limit) {
    const gone = await vanishedCommits(projectId);
    if (!gone.length) return mentorData.recentEvidences(projectId, limit);
    return EvidenceModel.find({ projectId, commit: { $nin: gone } }).sort({ date: -1 }).limit(limit).select("-diffBefore -diffAfter").lean<ChatEvidence[]>();
  },
  async countEvidences(projectId) {
    const gone = await vanishedCommits(projectId);
    return gone.length ? EvidenceModel.countDocuments({ projectId, commit: { $nin: gone } }) : mentorData.countEvidences(projectId);
  },
  latestGraph: (projectId) => defaultSnapshot<MentorSnapshotGraph>(projectId, "hash title nodes edges"),
  async mappedSnapshots(projectId, snapshotIds) {
    // Oldest first, as mentorData gives them: along the line, or by date before mining read it.
    const { filter, basis } = await historyQuery(projectId);
    const oldestFirst: Record<string, 1> = basis === "default-branch" ? { timelineIndex: 1 } : { date: 1 };
    return SnapshotModel.find({ ...filter, _id: { $in: snapshotIds } }).select("hash date version extractor nodes edges").sort(oldestFirst).lean<MentorMappedSnapshot[]>();
  },
  async topChanges(projectId, limit) {
    return rawTopChanges((await historyQuery(projectId)).filter, limit);
  },
  get countBasis() { return evidenceBasis(); },
  groupingSteps: (projectId, snapshotIds) => ArchitectureService.groupingSteps(projectId, snapshotIds),
  // ARCHTIME_METHOD=v1 keeps the project data (and with them the citation check) of the published answers.
  get contextVersion(): MentorContextVersion { return evidenceBasis() === "raw" ? "1.3" : MENTOR_CONTEXT_VERSION; },
  async countedTopChanges(projectId, limit) {
    const { filter } = await historyQuery(projectId);
    const counted = await SnapshotModel.exists({ ...filter, resolvedAdded: { $type: "number" } });
    return counted ? { basis: "resolved", changes: await resolvedTopChanges(filter, limit) } : { basis: "raw", changes: await rawTopChanges(filter, limit) };
  },
  async changeHistory(projectId, limit) {
    const { filter, sort } = await historyQuery(projectId), back = Object.fromEntries(Object.keys(sort).map(k => [k, 1 as const]));
    const resolved = await SnapshotModel.countDocuments({ ...filter, resolvedAdded: { $type: "number" } }) > 0;
    const [a, r] = resolved ? ["resolvedAdded", "resolvedRemoved"] : ["depAdded", "depRemoved"];
    const changed = { ...filter, $or: [{ [a]: { $gt: 0 } }, { [r]: { $gt: 0 } }] }, removed = { ...filter, [r]: { $gt: 0 } };
    type Row = { hash: string; date: Date; title?: string; files?: number } & Record<string, number | null | undefined>;
    const pick = (q: Record<string, unknown>, by: Record<string, 1 | -1>, n: number) => SnapshotModel.find(q).sort(by).limit(n).select(`hash date title files ${a} ${r}`).lean<Row[]>();
    const total = await SnapshotModel.countDocuments(changed);
    const [newest, oldest, lastRemoval, head, start, largest, removing] = await Promise.all([
      pick(changed, sort, limit), pick(changed, back, 1), pick(removed, sort, 1), pick(filter, sort, 1), pick(filter, back, 1),
      total ? (resolved ? resolvedTopChanges : rawTopChanges)(filter, 1) : [], SnapshotModel.countDocuments(removed),
    ]);
    const of = (x?: Row) => (x ? { hash: x.hash, date: x.date, title: x.title, files: x.files, added: x[a] ?? 0, removed: x[r] ?? 0 } : null), [top] = largest;
    return {
      basis: resolved ? "resolved" : "raw", total, removing, newest: newest.map(x => of(x)!), oldest: of(oldest[0]), lastRemoval: of(lastRemoval[0]), head: of(head[0]), start: of(start[0]),
      largest: top ? { hash: top.hash, date: top.date, title: top.title, added: top.depAdded, removed: top.depRemoved } : null,
    };
  },
  // A commit the question names keeps its data whatever its branch (the lists above follow the default branch).
  async namedSnapshots(projectId, shortHashes) {
    if (!shortHashes.length) return [];
    return SnapshotModel.find({ projectId, hash: { $in: shortHashes }, missingSince: null }).sort({ date: -1 }).select("-nodes -edges").lean<ChatSnapshot[]>();
  },
};

export const chatRunLog: ChatRunLog = { record: input => LlmRunService.recordChat(input) };

export const minedCommits: MinedCommitLookup = {
  async among(projectId, hashes) {
    if (!hashes.length) return [];
    const shorts = [...new Set(hashes.map(h => h.slice(0, 7)))];
    return SnapshotModel.find({ projectId, hash: { $in: shorts }, missingSince: null }).select("hash fullHash date title author depAdded depRemoved resolvedAdded resolvedRemoved files").lean<MinedCommit[]>();
  },
};

export const viewerQuestions: ViewerQuestionCount = {
  async today(projectId, userId) {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    return LlmRunModel.countDocuments({ projectId, userId, mode: "chat", createdAt: { $gte: start } });
  },
};

export const chatSources: ChatSources = {
  data: productMentorData,
  focus: chatFocusSource,
  snapshot: snapshotViewSource,
  credits: {
    assertAvailable: (projectId) => AiCreditService.assertAvailable(projectId),
    holdRun: (projectId, model) => AiCreditService.holdRun(projectId, model),
  },
  models: aiModelAccess,
};
