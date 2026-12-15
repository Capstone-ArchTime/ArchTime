import type { ISnapshot } from "../../domain/entities/Snapshot.js";
import type { ISnapshotRepository, SnapshotCommit, SnapshotPageOptions } from "../../domain/interfaces/ISnapshotRepository.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";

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

  async latestGraph(projectId: string, snapshotId?: string): Promise<{ nodes?: unknown[]; edges?: unknown[] } | null> {
    const filter = snapshotId ? { _id: snapshotId, projectId } : { projectId };
    return SnapshotModel.findOne(filter).sort({ date: -1 }).select({ nodes: 1, edges: 1 }).lean<{ nodes?: unknown[]; edges?: unknown[] } | null>();
  }

  async firstAndLatest(projectId: string): Promise<{ first: SnapshotCommit | null; latest: SnapshotCommit | null }> {
    const [first, latest] = await Promise.all([1, -1].map((order) =>
      SnapshotModel.findOne({ projectId }).sort({ date: order as 1 | -1 }).select("hash title date").lean()));
    return { first: first as SnapshotCommit | null, latest: latest as SnapshotCommit | null };
  }
}
