import type { ISnapshot } from "../../domain/entities/Snapshot.js";
import type { ISnapshotRepository, SnapshotCommit, SnapshotPageOptions } from "../../domain/interfaces/ISnapshotRepository.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { chooseSnapshot, defaultSnapshot, historyQuery } from "../services/snapshotPolicy.js";

export class MongoSnapshotRepository implements ISnapshotRepository {
  async findPage(projectId: string, options: SnapshotPageOptions): Promise<{ items: Record<string, unknown>[]; total: number }> {
    let query = SnapshotModel.find({ projectId }, options.summary ? "-nodes -edges" : undefined).sort({ date: -1 });
    if (typeof options.skip === "number") query = query.skip(options.skip);
    if (typeof options.limit === "number") query = query.limit(options.limit);
    const [docs, total] = await Promise.all([query.lean(), SnapshotModel.countDocuments({ projectId })]);
    const items = docs.map((s) => ({ ...s, id: String(s._id), _id: undefined }));
    return { items, total };
  }

  /** The stored document: it is sent as it is and serializes like before (id, no storage key). */
  async findInProject(snapshotId: string, projectId: string): Promise<ISnapshot | null> {
    return (await SnapshotModel.findOne({ _id: snapshotId, projectId })) as unknown as ISnapshot | null;
  }

  async countInProject(projectId: string): Promise<number> {
    return SnapshotModel.countDocuments({ projectId });
  }

  async latestDate(projectId: string): Promise<Date | null> {
    const latest = await SnapshotModel.findOne({ projectId }).sort({ date: -1 }).select("date");
    return latest?.date ?? null;
  }

  /** The snapshot asked for, else the default one (snapshotPolicy.ts, Q-30). */
  async latestGraph(projectId: string, snapshotId?: string): Promise<{ nodes?: unknown[]; edges?: unknown[] } | null> {
    return chooseSnapshot(projectId, snapshotId, { nodes: 1, edges: 1 });
  }

  /** The stretch of history a report covers: the default branch's line when mining read it (Q-30), else by date. */
  async firstAndLatest(projectId: string): Promise<{ first: SnapshotCommit | null; latest: SnapshotCommit | null }> {
    const { filter, sort } = await historyQuery(projectId);
    const oldest = Object.fromEntries(Object.keys(sort).map(k => [k, 1])) as Record<string, 1>;
    const [first, latest] = await Promise.all([
      SnapshotModel.findOne(filter).sort(oldest).select("hash title date").lean(),
      defaultSnapshot(projectId, "hash title date"),
    ]);
    return { first: first as SnapshotCommit | null, latest: latest as SnapshotCommit | null };
  }
}
