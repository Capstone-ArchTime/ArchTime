import mongoose from "mongoose";
import type { FindingDecision, FindingExplanation, IConformanceCheck, IConformanceFinding } from "../../domain/entities/ConformanceFinding.js";
import type { LineageStep } from "../../domain/architecture/findingLineage.js";
import type { ConformanceGraph, FindingQuery, IConformanceRepository, IConformanceSnapshots, SnapshotRef } from "../../domain/interfaces/IConformanceRepository.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { ConformanceCheckModel, ConformanceFindingModel, ConformanceSeenModel } from "../database/models/ConformanceModels.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";

const toFinding = (doc: any): IConformanceFinding => {
  const { _id, __v, ...rest } = doc;
  return {
    ...rest, id: String(_id), decision: doc.decision ?? null, explanation: doc.explanation ?? null, notifiedAt: doc.notifiedAt ?? null, outdated: !!doc.outdated,
    resolvedByHash: doc.resolvedByHash ?? null, resolvedBySnapshotId: doc.resolvedBySnapshotId ?? null, resolvedAt: doc.resolvedAt ?? null,
    recurredAfter: doc.recurredAfter ?? null, ...(doc.recurredFiles?.length ? { recurredFiles: doc.recurredFiles } : {}), reopenedAt: doc.reopenedAt ?? null,
  };
};
const toCheck = (doc: any): IConformanceCheck => {
  const { _id, __v, ...rest } = doc;
  return rest;
};
const validId = (id: string) => mongoose.Types.ObjectId.isValid(id);

/** The code still has the problem, as far as the checks know. */
const UNRESOLVED = { resolvedByHash: null, outdated: { $ne: true } };
/** Still a question or a task: undecided, or a fix that was asked for and is not in the code yet. */
const OPEN = { ...UNRESOLVED, $or: [{ decision: null }, { "decision.kind": "fix" }] };
const SETTLED = ["accept", "dismiss"];

export class MongoConformanceRepository implements IConformanceRepository {
  async recordCheck({ check, findings, inherited, told, recurred, recurredFiles, continued }: Parameters<IConformanceRepository["recordCheck"]>[0]): Promise<void> {
    const { projectId, snapshotId } = check;
    const keys = findings.map(f => f.key);
    if (findings.length) {
      await ConformanceFindingModel.bulkWrite(findings.map(f => ({
        updateOne: {
          filter: { projectId, snapshotId, key: f.key },
          update: {
            $set: {
              snapshotHash: check.snapshotHash, commitDate: check.commitDate, type: f.type, ruleId: f.ruleId, ruleName: f.ruleName,
              severity: f.severity, source: f.source, target: f.target, sourceName: f.sourceName, targetName: f.targetName,
              imports: f.imports, importCount: f.importCount, files: f.files, outdated: false,
            },
            $setOnInsert: { decision: inherited.get(f.key) ?? null, explanation: null, notifiedAt: told?.get(f.key) ?? null, recurredAfter: recurred?.get(f.key) ?? null, ...(recurredFiles?.has(f.key) ? { recurredFiles: recurredFiles.get(f.key) } : {}) },
          },
          upsert: true,
        },
      })), { ordered: false });
    }
    if (continued) await this.alignInherited(projectId, snapshotId, keys, inherited, recurred ?? new Map(), continued, recurredFiles);
    // What this check no longer finds: gone if nothing ever happened to it, kept as outdated if it was decided or resolved.
    const gone = { projectId, snapshotId, key: { $nin: keys } };
    await ConformanceFindingModel.deleteMany({ ...gone, decision: null, resolvedByHash: null });
    await ConformanceFindingModel.updateMany(gone, { $set: { outdated: true } });
    await ConformanceCheckModel.updateOne({ projectId, snapshotId }, { $set: check }, { upsert: true });
  }

  /**
   * Findings an earlier check had stored, when the history before them is known better now (a gap was mined): what was
   * decided before them reaches them too, unless somebody decided on or reopened this very finding; and an inherited
   * decision that no longer reaches them, because a commit without the problem lies in between, is withdrawn, so they
   * are news again.
   */
  private async alignInherited(projectId: string, snapshotId: string, keys: string[], inherited: ReadonlyMap<string, FindingDecision>, recurred: ReadonlyMap<string, string>, continued: ReadonlySet<string>, recurredFiles?: ReadonlyMap<string, string[]>) {
    const scope = { projectId, snapshotId };
    const copied = { "decision.inheritedFrom": { $type: "string" } };
    const cut = keys.filter(k => !continued.has(k)), undecided = keys.filter(k => continued.has(k) && !inherited.has(k));
    if (cut.length) await ConformanceFindingModel.updateMany({ ...scope, key: { $in: cut }, ...copied }, { $set: { decision: null, notifiedAt: null } });
    if (undecided.length) await ConformanceFindingModel.updateMany({ ...scope, key: { $in: undecided }, ...copied }, { $set: { decision: null } });
    const writes = [
      ...[...recurred].map(([key, hash]) => ({ updateOne: { filter: { ...scope, key }, update: { $set: { recurredAfter: hash, ...(recurredFiles?.has(key) ? { recurredFiles: recurredFiles.get(key) } : {}) } } } })),
      ...[...inherited].map(([key, decision]) => ({ updateOne: { filter: { ...scope, key, reopenedAt: null, $or: [{ decision: null }, copied] }, update: { $set: { decision } } } })),
    ];
    if (writes.length) await ConformanceFindingModel.bulkWrite(writes as any, { ordered: false });
  }

  async checksOf(projectId: string, limit = 100): Promise<IConformanceCheck[]> {
    return (await ConformanceCheckModel.find({ projectId }).sort({ commitDate: -1 }).limit(limit).lean()).map(toCheck);
  }

  async checkOf(projectId: string, snapshotId: string): Promise<IConformanceCheck | null> {
    const doc = await ConformanceCheckModel.findOne({ projectId, snapshotId }).lean();
    return doc ? toCheck(doc) : null;
  }

  async withKeys(projectId: string, keys: string[]): Promise<IConformanceFinding[]> {
    if (!keys.length) return [];
    return (await ConformanceFindingModel.find({ projectId, key: { $in: keys }, outdated: { $ne: true } }).lean()).map(toFinding);
  }

  async ofSnapshot(projectId: string, snapshotId: string): Promise<IConformanceFinding[]> {
    return (await ConformanceFindingModel.find({ projectId, snapshotId, outdated: { $ne: true } }).lean()).map(toFinding);
  }

  async resolve(projectId: string, findingIds: string[], by: { snapshotId: string; hash: string; date: Date }): Promise<IConformanceFinding[]> {
    if (!findingIds.length) return [];
    const newly = await ConformanceFindingModel.find({ projectId, _id: { $in: findingIds }, resolvedByHash: null }).lean();
    const set = { resolvedByHash: by.hash, resolvedBySnapshotId: by.snapshotId, resolvedAt: by.date };
    await ConformanceFindingModel.updateMany({ projectId, _id: { $in: findingIds } }, { $set: set });
    return newly.map(doc => toFinding({ ...doc, ...set }));
  }

  async unresolve(projectId: string, bySnapshotId: string, keys?: string[]): Promise<void> {
    if (keys && !keys.length) return;
    await ConformanceFindingModel.updateMany(
      { projectId, resolvedBySnapshotId: bySnapshotId, ...(keys ? { key: { $in: keys } } : {}) },
      { $set: { resolvedByHash: null, resolvedBySnapshotId: null, resolvedAt: null } },
    );
  }

  async resolvers(projectId: string): Promise<string[]> {
    return (await ConformanceFindingModel.distinct("resolvedBySnapshotId", { projectId, resolvedBySnapshotId: { $type: "string" } })).map(String);
  }

  async dispute(projectId: string, bySnapshotId: string, key: string, after: string[]): Promise<void> {
    await ConformanceCheckModel.updateOne({ projectId, snapshotId: bySnapshotId }, { $addToSet: { disputed: key, unverified: key } });
    if (after.length) await ConformanceCheckModel.updateMany({ projectId, snapshotId: { $in: after } }, { $unset: { lineage: "" } });
  }

  async findings(projectId: string, query: FindingQuery = {}): Promise<IConformanceFinding[]> {
    const filter: Record<string, unknown> = { projectId };
    if (query.snapshotId) filter.snapshotId = query.snapshotId;
    if (query.type) filter.type = query.type;
    if (query.status === "open") Object.assign(filter, OPEN);
    if (query.status === "decided") filter.$or = [{ "decision.kind": { $in: SETTLED } }, { "decision.kind": "fix", outdated: true, resolvedByHash: null }];
    if (query.status === "resolved") Object.assign(filter, { resolvedByHash: { $ne: null }, "decision.kind": { $nin: SETTLED } });
    const docs = await ConformanceFindingModel.find(filter).sort({ commitDate: -1, severity: 1, key: 1 }).limit(query.limit ?? 200).lean();
    return docs.map(toFinding);
  }

  async findById(projectId: string, findingId: string): Promise<IConformanceFinding | null> {
    if (!validId(findingId)) return null;
    const doc = await ConformanceFindingModel.findOne({ _id: findingId, projectId }).lean();
    return doc ? toFinding(doc) : null;
  }

  async setDecision(projectId: string, findingId: string, decision: FindingDecision | null, reopenedAt?: Date | null): Promise<IConformanceFinding | null> {
    if (!validId(findingId)) return null;
    const set = { decision, ...(reopenedAt !== undefined ? { reopenedAt } : {}) };
    const doc = await ConformanceFindingModel.findOneAndUpdate({ _id: findingId, projectId }, { $set: set }, { new: true }).lean();
    return doc ? toFinding(doc) : null;
  }

  async setDecisions(projectId: string, findingIds: string[], decision: FindingDecision | null): Promise<number> {
    if (!findingIds.length) return 0;
    return (await ConformanceFindingModel.updateMany({ projectId, _id: { $in: findingIds } }, { $set: { decision } })).modifiedCount;
  }

  async claimUnnotified(projectId: string, at: Date): Promise<IConformanceFinding[]> {
    await ConformanceFindingModel.updateMany({ projectId, notifiedAt: null, decision: null, ...UNRESOLVED }, { $set: { notifiedAt: at } });
    const docs = await ConformanceFindingModel.find({ projectId, notifiedAt: at }).sort({ commitDate: -1, severity: 1, key: 1 }).lean();
    return docs.map(toFinding);
  }

  async releaseClaim(projectId: string, at: Date): Promise<void> {
    await ConformanceFindingModel.updateMany({ projectId, notifiedAt: at }, { $set: { notifiedAt: null } });
  }

  async markSeen(projectId: string, userId: string, at: Date): Promise<void> {
    await ConformanceSeenModel.updateOne({ projectId, userId }, { $max: { seenAt: at } }, { upsert: true });
  }

  async unreadCounts(userId: string, projectIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!projectIds.length) return out;
    const seen = new Map((await ConformanceSeenModel.find({ userId, projectId: { $in: projectIds } }).lean<{ projectId: string; seenAt: Date }[]>()).map(s => [s.projectId, s.seenAt]));
    const rows = await ConformanceFindingModel.aggregate<{ _id: string; count: number }>([
      { $match: { projectId: { $in: projectIds }, decision: null, ...UNRESOLVED } },
      { $project: { projectId: 1, key: 1, createdAt: 1 } },
      { $match: { $or: projectIds.map(p => ({ projectId: p, ...(seen.get(p) ? { createdAt: { $gt: seen.get(p) } } : {}) })) } },
      // One problem found again in every later commit is one unread problem, not one per commit.
      { $group: { _id: { projectId: "$projectId", key: "$key" } } },
      { $group: { _id: "$_id.projectId", count: { $sum: 1 } } },
    ]);
    for (const r of rows) if (r.count > 0) out.set(r._id, r.count);
    return out;
  }

  async setExplanation(projectId: string, findingId: string, explanation: FindingExplanation): Promise<IConformanceFinding | null> {
    if (!validId(findingId)) return null;
    const doc = await ConformanceFindingModel.findOneAndUpdate({ _id: findingId, projectId }, { $set: { explanation } }, { new: true }).lean();
    return doc ? toFinding(doc) : null;
  }
}

/** Snapshots as the check reads them: still in the history (not missing), ordered by commit date. */
export const mongoConformanceSnapshots: Required<IConformanceSnapshots> = {
  async dateOf(projectId, hash) {
    const short = hash.slice(0, 7);
    const doc = await SnapshotModel.findOne({ projectId, missingSince: null, $or: [{ hash: short }, { fullHash: hash }] }).select("date").lean<{ date: Date }>();
    return doc?.date ?? null;
  },
  async after(projectId, after) {
    const docs = await SnapshotModel.find({ projectId, missingSince: null, ...(after ? { date: { $gt: after } } : {}) })
      .sort({ date: 1, _id: 1 }).select("hash date extractor graphHash").lean<{ _id: unknown; hash: string; date: Date; extractor?: string; graphHash?: string }[]>();
    return docs.map((d): SnapshotRef => ({ id: String(d._id), hash: d.hash, date: d.date, ...(d.extractor && d.graphHash ? { read: `${d.extractor}:${d.graphHash}` } : {}) }));
  },
  async graph(snapshotId) {
    if (!validId(snapshotId)) return null;
    return SnapshotModel.findById(snapshotId).select("nodes edges").lean<ConformanceGraph>();
  },
  async commit(snapshotId) {
    if (!validId(snapshotId)) return null;
    const doc = await SnapshotModel.findById(snapshotId).select("projectId title trailers baseHash").lean<{ projectId: string; title: string; trailers?: string[]; baseHash?: string }>();
    if (!doc) return null;
    // baseHash "" (or absent, on snapshots counted before the rule) means there is no base to compare with.
    const before = doc.baseHash
      ? await SnapshotModel.findOne({ projectId: doc.projectId, fullHash: doc.baseHash }).select("nodes edges").lean<{ nodes: { id: string }[]; edges: { source: string; target: string }[] }>()
      : null;
    return { title: doc.title ?? "", trailers: doc.trailers ?? [], before: before ?? null };
  },
  async lineage(projectId) {
    type Row = {
      _id: unknown; hash: string; fullHash?: string; date: Date; baseHash?: string; baselineStatus?: string; incompatibleBase?: string;
      timelineIndex?: number | null; branches?: string[];
    };
    const docs = await SnapshotModel.find({ projectId, missingSince: null }).sort({ date: 1, _id: 1 })
      .select("hash fullHash date baseHash baselineStatus incompatibleBase timelineIndex branches").lean<Row[]>();
    return docs.map((d): LineageStep => ({
      id: String(d._id), hash: d.hash, fullHash: d.fullHash ?? "", date: d.date,
      base: d.baseHash || d.incompatibleBase || null, comparable: d.baselineStatus !== "incompatible",
      onDefault: d.timelineIndex === undefined ? null : d.timelineIndex !== null, branches: d.branches ?? [],
    }));
  },
  async changedBetween(projectId, base, hash) {
    // The commits `hash` reaches and `base` does not. A merge lists no file of its own: its files are those of the
    // commits it brought in.
    const own = await CommitChangeModel.findOne({ projectId, hash }).select("parents files filesTruncated -_id").lean();
    if (!own) return null;
    if (own.parents.length === 1 && own.parents[0] === base) return own.filesTruncated ? null : new Set(own.files);
    const parents = new Map((await CommitChangeModel.find({ projectId }).select("hash parents -_id").lean()).map(c => [c.hash, c.parents]));
    const reach = (start: string, stop: ReadonlySet<string>): Set<string> | null => {
      const seen = new Set<string>(), queue = [start];
      while (queue.length) {
        const h = queue.pop()!;
        if (seen.has(h) || stop.has(h)) continue;
        const above = parents.get(h);
        if (!above) return null;
        seen.add(h);
        queue.push(...above);
      }
      return seen;
    };
    const older = reach(base, new Set());
    const between = older && reach(hash, older);
    if (!between) return null;
    const changes = await CommitChangeModel.find({ projectId, hash: { $in: [...between] } }).select("files filesTruncated -_id").lean();
    if (changes.length !== between.size || changes.some(c => c.filesTruncated)) return null;
    return new Set(changes.flatMap(c => c.files));
  },
};
