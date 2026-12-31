import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { FindingDecision, FindingExplanation, IConformanceCheck, IConformanceFinding } from "../../domain/entities/ConformanceFinding.js";
import type { LineageStep } from "../../domain/architecture/findingLineage.js";
import type { CarriedState, CheckedHead, ConformanceGraph, ConformanceWait, FindingQuery, IConformanceRepository, IConformanceSnapshots, SnapshotRef } from "../../domain/interfaces/IConformanceRepository.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { ConformanceCheckModel, ConformanceFindingModel, ConformanceSeenModel } from "../database/models/ConformanceModels.js";
import { BaseReadingModel } from "../database/models/BaseReadingModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { confirmationOf } from "../../domain/architecture/canonical.js";
import { conformanceFingerprint } from "../../application/use-cases/conformance/ConformanceUseCases.js";
import type { IWorkspace } from "../../domain/entities/Workspace.js";

const toFinding = (doc: any): IConformanceFinding => {
  const { _id, __v, countClaim: _claim, ...rest } = doc;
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
const NOT_RESOLVED = { resolvedByHash: null, resolvedBySnapshotId: null, resolvedAt: null, resolvedAtMerge: false, resolvedBranchGone: false };
/** Snapshots of the default branch looked at in one go for the newest checked one. */
const HEAD_PAGE = 200;

/** What a new finding starts with: what is known of the same problem in the commit before, or nothing. */
const startOf = (before: CarriedState | undefined, now: Date) => ({
  notifiedAt: before?.notifiedAt ?? null, notifiedTo: before?.notifiedTo ?? [], since: before?.since ?? now,
  countedAt: before ? before.countedAt ?? null : null, ...(before?.notifyClaim ? { notifyClaim: before.notifyClaim } : {}),
});

export class MongoConformanceRepository implements IConformanceRepository {
  async recordCheck({ check, findings, inherited, carried, recurred, recurredFiles, continued, byDate }: Parameters<IConformanceRepository["recordCheck"]>[0]): Promise<void> {
    const { projectId, snapshotId } = check;
    const keys = findings.map(f => f.key), now = new Date();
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
            $setOnInsert: { decision: inherited.get(f.key) ?? null, explanation: null, ...startOf(carried?.get(f.key), now), recurredAfter: recurred?.get(f.key) ?? null, ...(recurredFiles?.has(f.key) ? { recurredFiles: recurredFiles.get(f.key) } : {}) },
          },
          upsert: true,
        },
      })), { ordered: false });
    }
    if (continued) await this.alignInherited(projectId, snapshotId, keys, inherited, recurred ?? new Map(), continued, recurredFiles, byDate);
    // What this check no longer finds: gone if nothing ever happened to it, kept as outdated if it was decided, resolved
    // or told to somebody (it comes back when a rule is switched on again, and is then no news).
    const gone = { projectId, snapshotId, key: { $nin: keys } };
    await ConformanceFindingModel.deleteMany({ ...gone, decision: null, resolvedByHash: null, notifiedAt: null, "notifiedTo.0": { $exists: false }, countedAt: null });
    await ConformanceFindingModel.updateMany(gone, { $set: { outdated: true } });
    await ConformanceCheckModel.updateOne({ projectId, snapshotId }, { $set: check }, { upsert: true });
  }

  /**
   * Findings an earlier check had stored, when the history before them is known better now (a gap was mined): what was
   * decided before them reaches them too, unless somebody decided on or reopened this very finding; and an inherited
   * decision that no longer reaches them, because a commit without the problem lies in between, is withdrawn, so they
   * are news again. `byDate`: the stored decisions were carried over by date, by a version that did not know the history.
   * The project managers did decide so then, and an upgrade is no reason to ask them again: those are kept for good.
   */
  private async alignInherited(projectId: string, snapshotId: string, keys: string[], inherited: ReadonlyMap<string, FindingDecision>, recurred: ReadonlyMap<string, string>, continued: ReadonlySet<string>, recurredFiles?: ReadonlyMap<string, string[]>, byDate?: boolean) {
    const scope = { projectId, snapshotId };
    const copied = { "decision.inheritedFrom": { $type: "string" }, "decision.kept": { $ne: true } };
    if (byDate) await ConformanceFindingModel.updateMany({ ...scope, key: { $in: keys.filter(k => !inherited.has(k)) }, ...copied }, { $set: { "decision.kept": true } });
    const cut = keys.filter(k => !continued.has(k)), undecided = keys.filter(k => continued.has(k) && !inherited.has(k));
    if (cut.length) await ConformanceFindingModel.updateMany({ ...scope, key: { $in: cut }, ...copied }, { $set: { decision: null, notifiedAt: null, notifiedTo: [], countedAt: null, since: new Date() } });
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

  async resolve(projectId: string, findingIds: string[], by: { snapshotId: string; hash: string; date: Date; atMerge?: boolean; branchGone?: boolean }): Promise<IConformanceFinding[]> {
    if (!findingIds.length) return [];
    const newly = await ConformanceFindingModel.find({ projectId, _id: { $in: findingIds }, resolvedByHash: null }).lean();
    const set = { resolvedByHash: by.hash, resolvedBySnapshotId: by.snapshotId, resolvedAt: by.date, resolvedAtMerge: !!by.atMerge, resolvedBranchGone: !!by.branchGone };
    await ConformanceFindingModel.updateMany({ projectId, _id: { $in: findingIds } }, { $set: set });
    return newly.map(doc => toFinding({ ...doc, ...set }));
  }

  async unresolve(projectId: string, bySnapshotId: string, keys?: string[]): Promise<void> {
    if (keys && !keys.length) return;
    await ConformanceFindingModel.updateMany(
      { projectId, resolvedBySnapshotId: bySnapshotId, ...(keys ? { key: { $in: keys } } : {}) },
      { $set: NOT_RESOLVED },
    );
  }

  async endedWithBranch(projectId: string): Promise<{ id: string; snapshotId: string }[]> {
    return (await ConformanceFindingModel.find({ projectId, resolvedBranchGone: true }).select("snapshotId").lean<{ _id: unknown; snapshotId: string }[]>()).map(f => ({ id: String(f._id), snapshotId: f.snapshotId }));
  }

  async reopenEnded(projectId: string, findingIds: string[]): Promise<void> {
    await ConformanceFindingModel.updateMany({ projectId, _id: { $in: findingIds } }, { $set: NOT_RESOLVED });
  }

  async requestedFixes(projectId: string): Promise<IConformanceFinding[]> {
    return (await ConformanceFindingModel.find({ projectId, ...UNRESOLVED, "decision.kind": "fix" }).sort({ commitDate: 1 }).lean()).map(toFinding);
  }

  async resolvers(projectId: string): Promise<string[]> {
    return (await ConformanceFindingModel.distinct("resolvedBySnapshotId", { projectId, resolvedBySnapshotId: { $type: "string" } })).map(String);
  }

  async dispute(projectId: string, bySnapshotId: string, key: string, after: string[]): Promise<void> {
    await ConformanceCheckModel.updateOne({ projectId, snapshotId: bySnapshotId }, { $addToSet: { disputed: key, unverified: key } });
    if (after.length) await ConformanceCheckModel.updateMany({ projectId, snapshotId: { $in: after } }, { $set: { lineage: "disputed" } });
  }

  async findings(projectId: string, query: FindingQuery = {}): Promise<IConformanceFinding[]> {
    // An outdated finding nobody decided on is only kept to know who was told.
    const filter: Record<string, unknown> = { projectId, $nor: [{ outdated: true, decision: null, resolvedByHash: null }] };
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

  async head(projectId: string): Promise<CheckedHead | null> {
    let line = 0;
    for (;; line += HEAD_PAGE) {
      const page = await SnapshotModel.find({ projectId, missingSince: null, timelineIndex: { $type: "number" } })
        .sort({ timelineIndex: -1 }).skip(line).limit(HEAD_PAGE).select("_id").lean<{ _id: unknown }[]>();
      if (!page.length) break;
      const ids = page.map(s => String(s._id));
      const checks = new Map((await ConformanceCheckModel.find({ projectId, snapshotId: { $in: ids } }).select("snapshotId snapshotHash commitDate -_id").lean<CheckedHead[]>()).map(c => [c.snapshotId, c]));
      const newest = ids.find(id => checks.has(id));
      if (newest) return checks.get(newest)!;
      if (page.length < HEAD_PAGE) return null;
    }
    // With a line there is no other head; mining that never read one leaves the newest commit by date.
    if (line) return null;
    return ConformanceCheckModel.findOne({ projectId }).sort({ commitDate: -1 }).select("snapshotId snapshotHash commitDate -_id").lean<CheckedHead>();
  }

  async waiting(projectId: string): Promise<ConformanceWait | null> { return (await this.standing(projectId)).waiting; }

  /**
   * The checked head, and what of it can be told. `code`: "all" when it is the newest commit known of the default branch,
   * checked against the diagram as it is now; "known", only what had been counted before, while a newer commit waits for
   * its check; "none" when it was checked against another diagram, or the newest commit is the one that was confirmed.
   */
  private async standing(projectId: string): Promise<{ head: CheckedHead | null; waiting: ConformanceWait | null; code: "all" | "known" | "none" }> {
    const known = validId(projectId);
    const [head, project, workspace] = await Promise.all([
      this.head(projectId),
      known ? ProjectModel.findById(projectId).select("timeline").lean<{ timeline?: { head?: string } }>() : null,
      known ? WorkspaceModel.findOne({ projectId }).select("diagram rules").lean<Pick<IWorkspace, "diagram" | "rules">>() : null,
    ]);
    const tip = project?.timeline?.head, baseline = confirmationOf(workspace?.diagram).baselineCommit;
    if (tip && baseline && tip.startsWith(baseline.slice(0, 7))) return { head, waiting: null, code: "none" };
    const at = head && validId(head.snapshotId) ? await SnapshotModel.findById(head.snapshotId).select("fullHash").lean<{ fullHash?: string }>() : null;
    const behind = !!tip && (!head || (!!at?.fullHash && at.fullHash !== tip));
    if (!head) return { head, waiting: behind ? "newest-commit" : null, code: "none" };
    if (workspace?.diagram) {
      const check = await ConformanceCheckModel.findOne({ projectId, snapshotId: head.snapshotId }).select("fingerprint").lean<{ fingerprint: string }>();
      if (check?.fingerprint !== conformanceFingerprint(workspace)) return { head, waiting: "diagram", code: "none" };
    }
    return behind ? { head, waiting: "newest-commit", code: "known" } : { head, waiting: null, code: "all" };
  }

  /** The problems to tell people about (IConformanceRepository), as a filter. `shown`: also those told before that a waiting check may still clear. */
  private async toTell(projectId: string, shown = false): Promise<Record<string, unknown>> {
    const { head, code } = await this.standing(projectId);
    const gone = (await SnapshotModel.find({ projectId, missingSince: { $ne: null } }).select("_id").lean<{ _id: unknown }[]>()).map(s => String(s._id));
    const places: Record<string, unknown>[] = [{ type: "convention", snapshotId: { $nin: gone } }];
    if (head && (code === "all" || shown && code === "known")) {
      const counted = code === "all" ? {} : { countedAt: { $not: { $type: "null" } } };
      places.push({ type: { $ne: "convention" }, snapshotId: head.snapshotId, ...counted });
      const left = await this.unprovenAt(projectId, head);
      if (left.length) places.push({ _id: { $in: left }, ...counted });
    }
    return { projectId, decision: null, ...UNRESOLVED, $or: places };
  }

  /** The findings the head no longer shows without its changes explaining why: each as the last commit of the line had it. */
  private async unprovenAt(projectId: string, head: CheckedHead): Promise<unknown[]> {
    const check = await ConformanceCheckModel.findOne({ projectId, snapshotId: head.snapshotId }).select("unverified").lean<{ unverified?: string[] }>();
    if (!check?.unverified?.length) return [];
    const rows = await ConformanceFindingModel.find({ projectId, key: { $in: check.unverified }, outdated: { $ne: true } }).select("key snapshotId").lean<{ _id: unknown; key: string; snapshotId: string }[]>();
    const line = new Map((await SnapshotModel.find({ _id: { $in: rows.map(r => r.snapshotId).filter(validId) }, missingSince: null, timelineIndex: { $ne: null } }).select("timelineIndex").lean<{ _id: unknown; timelineIndex: number }[]>()).map(s => [String(s._id), s.timelineIndex]));
    const last = new Map<string, unknown>();
    for (const r of rows.filter(r => line.has(r.snapshotId)).sort((a, b) => line.get(b.snapshotId)! - line.get(a.snapshotId)!)) if (!last.has(r.key)) last.set(r.key, r._id);
    return [...last.values()];
  }

  async claimUnnotified(projectId: string, at: Date, claim: string): Promise<IConformanceFinding[]> {
    await ConformanceFindingModel.updateMany({ ...await this.toTell(projectId), notifiedAt: null }, { $set: { notifiedAt: at, notifyClaim: claim } });
    const docs = await ConformanceFindingModel.find({ projectId, notifyClaim: claim }).sort({ commitDate: -1, severity: 1, key: 1 }).lean();
    return docs.map(toFinding);
  }

  async settleClaim(projectId: string, claim: string, told: string[], done: boolean): Promise<void> {
    await ConformanceFindingModel.updateMany({ projectId, notifyClaim: claim }, {
      ...(told.length ? { $addToSet: { notifiedTo: { $each: told } } } : {}), ...(done ? {} : { $set: { notifiedAt: null } }), $unset: { notifyClaim: "" },
    });
  }

  async countNew(projectId: string, at: Date): Promise<number> {
    // It is news from now on: somebody who saw it while only a side branch had it has not seen it in the default branch.
    // Absent is not null here: the version that stored such a finding had counted it.
    // Counted by the write itself, so two counts at once share nothing.
    const claim = randomUUID();
    const { modifiedCount } = await ConformanceFindingModel.updateMany({ ...await this.toTell(projectId), countedAt: { $type: "null" } }, { $set: { countedAt: at, since: at, countClaim: claim } });
    return modifiedCount ? (await ConformanceFindingModel.distinct("key", { projectId, countClaim: claim })).length : 0;
  }

  async markSeen(projectId: string, userId: string, at: Date): Promise<void> {
    await ConformanceSeenModel.updateOne({ projectId, userId }, { $max: { seenAt: at } }, { upsert: true });
  }

  async unreadCounts(userId: string, projectIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!projectIds.length) return out;
    const seen = new Map((await ConformanceSeenModel.find({ userId, projectId: { $in: projectIds } }).lean<{ projectId: string; seenAt: Date }[]>()).map(s => [s.projectId, s.seenAt]));
    await Promise.all(projectIds.map(async projectId => {
      const rows = await ConformanceFindingModel.find(await this.toTell(projectId, true)).select("key since createdAt").lean<{ key: string; since?: Date | null; createdAt: Date }[]>();
      const last = seen.get(projectId);
      const count = new Set(rows.filter(r => !last || (r.since ?? r.createdAt) > last).map(r => r.key)).size;
      if (count) out.set(projectId, count);
    }));
    return out;
  }

  async setExplanation(projectId: string, findingId: string, explanation: FindingExplanation): Promise<IConformanceFinding | null> {
    if (!validId(findingId)) return null;
    const doc = await ConformanceFindingModel.findOneAndUpdate({ _id: findingId, projectId }, { $set: { explanation } }, { new: true }).lean();
    return doc ? toFinding(doc) : null;
  }
}

/**
 * For each mined commit, what merges brought into it beside its base: the mined commits its history reaches first, through
 * commits that were not mined. One the base has too is left out: a branch may have left the line there, with nothing of its
 * own mined.
 */
function mergedParents(mined: { hash: string; base: string }[], parents: ReadonlyMap<string, string[]>): Map<string, string[]> {
  const known = new Set(mined.map(m => m.hash).filter(Boolean)), out = new Map<string, string[]>();
  for (const { hash, base } of mined) {
    const own = parents.get(hash) ?? [];
    if (!own.length || own.length === 1 && own[0] === base) continue;
    const near = new Set<string>(), seen = new Set<string>([hash]), queue = [...own];
    while (queue.length) {
      const next = queue.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      if (known.has(next)) near.add(next);
      else queue.push(...parents.get(next) ?? []);
    }
    near.delete(base);
    if (!near.size) continue;
    const under = new Set<string>(), below = [base];
    while (base && below.length) {
      const next = below.pop()!;
      if (under.has(next)) continue;
      under.add(next);
      near.delete(next);
      if (!near.size) break;
      below.push(...parents.get(next) ?? []);
    }
    if (near.size) out.set(hash, [...near].sort());
  }
  return out;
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
      timelineIndex?: number | null; branches?: string[]; author?: string; title?: string;
    };
    const read = new Set(await BaseReadingModel.distinct("fullHash", { projectId }));
    const fields = "hash fullHash date baseHash baselineStatus incompatibleBase timelineIndex branches author title";
    const [docs, gone, commits] = await Promise.all([
      SnapshotModel.find({ projectId, missingSince: null }).sort({ date: 1, _id: 1 }).select(fields).lean<Row[]>(),
      SnapshotModel.find({ projectId, missingSince: { $ne: null } }).sort({ missingSince: -1, _id: -1 }).select(fields).lean<Row[]>(),
      CommitChangeModel.find({ projectId }).select("hash parents -_id").lean(),
    ]);
    const merged = mergedParents(docs.map(d => ({ hash: d.fullHash ?? "", base: d.baseHash || d.incompatibleBase || "" })), new Map(commits.map(c => [c.hash, c.parents])));
    // An amend and a rebase keep the author and the author's date; one of the two also keeps the message or the place.
    const written = (d: Row) => `${+new Date(d.date)} ${d.author ?? ""}`, before = new Map<string, Row[]>();
    for (const d of gone) before.set(written(d), [...before.get(written(d)) ?? [], d]);
    const rewrote = (d: Row) => (before.get(written(d)) ?? []).filter(o => o.title === d.title || (o.baseHash || o.incompatibleBase || "") === (d.baseHash || d.incompatibleBase || "")).map(o => String(o._id));
    return docs.map((d): LineageStep => ({
      id: String(d._id), hash: d.hash, fullHash: d.fullHash ?? "", date: d.date,
      base: d.baseHash || d.incompatibleBase || null, comparable: d.baselineStatus !== "incompatible",
      ...(d.baselineStatus === "incompatible" && read.has(d.incompatibleBase ?? "") ? { baseReadAgain: true } : {}),
      onDefault: d.timelineIndex === undefined ? null : d.timelineIndex !== null, branches: d.branches ?? [],
      ...(merged.has(d.fullHash ?? "") ? { merged: merged.get(d.fullHash!)! } : {}), ...(rewrote(d).length ? { rewrote: rewrote(d) } : {}),
    }));
  },
  async baseReading(snapshotId) {
    if (!validId(snapshotId)) return null;
    const doc = await SnapshotModel.findById(snapshotId).select("projectId incompatibleBase").lean<{ projectId: string; incompatibleBase?: string }>();
    return doc?.incompatibleBase ? BaseReadingModel.findOne({ projectId: doc.projectId, fullHash: doc.incompatibleBase }).select("nodes edges").lean<ConformanceGraph>() : null;
  },
  async enteredDefault(projectId) {
    const [line, commits] = await Promise.all([
      SnapshotModel.find({ projectId, missingSince: null, timelineIndex: { $type: "number" } }).sort({ timelineIndex: 1 }).select("fullHash").lean<{ fullHash?: string }[]>(),
      CommitChangeModel.find({ projectId }).select("hash parents -_id").lean(),
    ]);
    const parents = new Map(commits.map(c => [c.hash, c.parents])), out = new Map<string, string>();
    for (const { fullHash } of line) {
      const queue = fullHash ? [fullHash] : [];
      while (queue.length) {
        const hash = queue.pop()!;
        if (out.has(hash)) continue;
        out.set(hash, fullHash!);
        queue.push(...parents.get(hash) ?? []);
      }
    }
    return out;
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
