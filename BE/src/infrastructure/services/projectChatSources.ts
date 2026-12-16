import type { ChatEvidence, ChatSnapshot } from "../../application/use-cases/llm/ProjectChatContext.js";
import type {
  ChatRunLog, ChatSources, MentorDataSource, MentorMappedSnapshot, MentorSnapshotGraph, MinedCommitLookup, ViewerQuestionCount,
} from "../../application/use-cases/llm/ProjectChatUseCase.js";
import type { ContextComponent, TopChange } from "../../domain/mentor/architectureContext.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { EvidenceModel } from "../database/models/EvidenceModel.js";
import { LlmRunModel } from "../database/models/LlmRunModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { AiCreditService } from "./AiCreditService.js";
import { LlmRunService } from "./LlmRunService.js";
import { aiModelAccess } from "./architecturePorts.js";
import { evidenceBasis } from "../../config/method.js";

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

/** The commits of the mined history with the largest resolved file-dependency change (Snapshot.resolvedAdded / resolvedRemoved). */
const resolvedTopChanges = (projectId: string, limit: number) => SnapshotModel.aggregate<TopChange>([
  { $match: { projectId, missingSince: null, resolvedAdded: { $type: "number" }, resolvedRemoved: { $type: "number" } } },
  { $addFields: { total: { $add: ["$resolvedAdded", "$resolvedRemoved"] } } },
  { $match: { total: { $gt: 0 } } },
  { $sort: { total: -1, date: -1 } },
  { $limit: limit },
  // TopChange (domain/mentor, frozen) names its counts depAdded / depRemoved; here they carry the file dependencies.
  { $project: { _id: 0, hash: 1, date: 1, author: 1, title: 1, depAdded: "$resolvedAdded", depRemoved: "$resolvedRemoved", files: 1 } },
]);

/**
 * What the product's mentor reads (decision Q-29): the research data source with file dependencies first. The research
 * scripts keep `mentorData` (raw, as published); under ARCHTIME_METHOD=v1 the product reads raw too. A workspace mined
 * before file dependencies were counted keeps the raw ranking of its largest changes, and the context says so.
 */
export const productMentorData: MentorDataSource = {
  ...mentorData,
  get countBasis() { return evidenceBasis(); },
  async countedTopChanges(projectId, limit) {
    const counted = await SnapshotModel.exists({ projectId, missingSince: null, resolvedAdded: { $type: "number" } });
    return counted ? { basis: "resolved", changes: await resolvedTopChanges(projectId, limit) } : { basis: "raw", changes: await mentorData.topChanges(projectId, limit) };
  },
};

export const chatRunLog: ChatRunLog = { record: input => LlmRunService.recordChat(input) };

export const minedCommits: MinedCommitLookup = {
  async among(projectId, hashes) {
    if (!hashes.length) return [];
    const shorts = [...new Set(hashes.map(h => h.slice(0, 7)))];
    return SnapshotModel.find({ projectId, hash: { $in: shorts }, missingSince: null }).select("hash fullHash").lean<{ hash: string; fullHash?: string }[]>();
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
  credits: { assertAvailable: (projectId) => AiCreditService.assertAvailable(projectId) },
  models: aiModelAccess,
};
