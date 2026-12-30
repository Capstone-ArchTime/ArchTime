import mongoose from "mongoose";
import type { Readable } from "node:stream";
import type { UploadedMaterialType } from "../../domain/onboarding/materialFile.js";
import { OnboardingPathModel } from "../database/models/OnboardingPathModel.js";
import { PlanVersionModel } from "../database/models/PlanVersionModel.js";

export interface StoredMaterial { fileId: string; name: string; type: UploadedMaterialType; size: number }

/** An upload no path uses is kept this long: its writer may still be editing the path. */
const UNUSED_FOR_MS = 24 * 60 * 60_000;

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db as unknown as ConstructorParameters<typeof mongoose.mongo.GridFSBucket>[0], { bucketName: "onboarding_materials" });
const toStored = (doc: any): StoredMaterial => ({ fileId: String(doc._id), name: doc.filename, type: doc.metadata.type, size: doc.length });
const objectIds = (ids: string[]) => ids.filter(id => /^[a-f0-9]{24}$/i.test(id)).map(id => new mongoose.mongo.ObjectId(id));

/** The documents uploaded for learning paths, in GridFS. A file is only ever found through the project it belongs to. */
export class MongoMaterialStore {
  async save(projectId: string, by: string, file: { name: string; type: UploadedMaterialType; bytes: Buffer }): Promise<StoredMaterial> {
    const stream = bucket().openUploadStream(file.name, { metadata: { projectId, type: file.type, uploadedBy: by } });
    await new Promise<void>((resolve, reject) => { stream.once("error", reject).once("finish", () => resolve()); stream.end(file.bytes); });
    return { fileId: String(stream.id), name: file.name, type: file.type, size: file.bytes.length };
  }

  async find(projectId: string, fileIds: string[]): Promise<Map<string, StoredMaterial>> {
    const docs = await bucket().find({ _id: { $in: objectIds(fileIds) }, "metadata.projectId": projectId }).toArray();
    return new Map(docs.map(doc => [String(doc._id), toStored(doc)]));
  }

  async open(projectId: string, fileId: string): Promise<{ file: StoredMaterial; stream: Readable } | null> {
    const file = (await this.find(projectId, [fileId])).get(fileId.toLowerCase());
    return file ? { file, stream: bucket().openDownloadStream(new mongoose.mongo.ObjectId(file.fileId)) } : null;
  }

  async usedBytes(projectId: string): Promise<number> {
    return (await bucket().find({ "metadata.projectId": projectId }).project({ length: 1 }).toArray()).reduce((sum, doc) => sum + Number(doc.length), 0);
  }

  /** Deletes the project's files that no path and no published version uses, once they are a day old. */
  async removeUnused(projectId: string, now: Date): Promise<number> {
    const old = await bucket().find({ "metadata.projectId": projectId, uploadDate: { $lt: new Date(now.getTime() - UNUSED_FOR_MS) } }).toArray();
    if (!old.length) return 0;
    const [inPaths, inVersions] = await Promise.all([
      OnboardingPathModel.distinct("steps.material.fileId", { projectId }), PlanVersionModel.distinct("steps.material.fileId", { projectId }),
    ]);
    const used = new Set([...inPaths, ...inVersions].map(String));
    const unused = old.filter(doc => !used.has(String(doc._id)));
    for (const doc of unused) await bucket().delete(doc._id);
    return unused.length;
  }

  async removeByProject(projectId: string): Promise<void> {
    for (const doc of await bucket().find({ "metadata.projectId": projectId }).toArray()) await bucket().delete(doc._id);
  }
}
