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
  data: mentorData,
  credits: { assertAvailable: (projectId) => AiCreditService.assertAvailable(projectId) },
  models: aiModelAccess,
};
