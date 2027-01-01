import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { chooseSnapshot } from "./snapshotPolicy.js";
import { ArchitectureAiReadingModel } from "../database/models/ArchitectureAiReadingModel.js";
import { fileDependencies } from "../../domain/architecture/buildView.js";
import type { SnapshotGraph } from "../../domain/architecture/buildView.js";
import { identifyArchitecture } from "../../domain/architecture/identify.js";
import { identifyWithAi } from "../../domain/architecture/llm/identifyAi.js";
import { LlmModelRegistry } from "../llm/registry.js";
import { AiCreditService, type Release } from "./AiCreditService.js";
import { LlmRunService } from "./LlmRunService.js";
import { aiFailure } from "../../application/services/aiFailure.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../shared/errors/AppError.js";

const MAX_FILES = 20_000;
/** Readings in progress, so a second click does not ask the same model the same question while the first is running. */
const running = new Set<string>();

/** What the API returns: the reading without internal ids. */
function present(doc: any) {
  if (!doc) return null;
  return {
    snapshotId: doc.snapshotId, language: doc.language, model: doc.model, systems: doc.systems ?? [],
    attempts: doc.attempts, usage: doc.usage ?? null, latencyMs: doc.latencyMs ?? 0, createdAt: doc.updatedAt ?? doc.createdAt,
  };
}

/**
 * AI reading of a snapshot's architectural pattern (a product hint beside the rule-based identification; never a research
 * result). Only a model on this server's own network may be asked: the folder structure does not leave it.
 */
export class ArchitectureAiReadingService {
  private static async snapshot(projectId: string, snapshotId?: string) {
    // The snapshot asked for, else the one the Architecture Map shows by default (snapshotPolicy.ts, Q-30).
    const snapshot = await chooseSnapshot(projectId, snapshotId);
    if (!snapshot) throw new NotFoundError(snapshotId ? "Snapshot not found" : "This workspace has no mined snapshots yet");
    return snapshot;
  }

  /** The stored reading of a snapshot (default: the latest), or null when nobody has asked yet. */
  static async get(projectId: string, snapshotId?: string) {
    const snapshot = await this.snapshot(projectId, snapshotId);
    const doc = await ArchitectureAiReadingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).lean();
    return present(doc);
  }

  static async read(projectId: string, userId: string, input: { snapshotId?: string; modelId?: string; language?: "en" | "vi"; signal?: AbortSignal }) {
    // FE-17: a space with no AI credit left gets no reading, as with a refinement.
    await AiCreditService.assertAvailable(projectId);
    const model = await LlmModelRegistry.resolveForProject(projectId, input.modelId, { forUser: true });
    // Any model the organization allows may read (PO decision 14/12/2026): the prompt holds folder paths and import counts
    // only (see identifyAi.ts), which is the "metadata" level every model has. The client asks before using an external one.
    const { info } = model.client;
    const snapshot = await this.snapshot(projectId, input.snapshotId);
    const graph: SnapshotGraph = { nodes: (snapshot.nodes ?? []) as SnapshotGraph["nodes"], edges: (snapshot.edges ?? []) as SnapshotGraph["edges"] };
    if (graph.nodes.length > MAX_FILES) throw new BadRequestError(`This snapshot has ${graph.nodes.length} files; reading it with AI is limited to ${MAX_FILES}`);
    const { files, edges } = fileDependencies(graph);
    if (!files.length) throw new BadRequestError("This snapshot has no source files to read");

    const key = `${projectId}:${String(snapshot._id)}`;
    if (running.has(key)) throw new ConflictError("The AI is already reading this snapshot; wait for it to finish.");
    running.add(key);
    let release: Release | undefined;
    try {
      release = await AiCreditService.holdRun(projectId, model);
      const language = input.language === "vi" ? "vi" : "en";
      const started = Date.now();
      const result = await identifyWithAi({ client: model.client, files, edges, rules: identifyArchitecture({ files, edges }), language, signal: input.signal });
      // Accounted like every other request to a model (tokens, time, cost at the model's price), whether or not it was usable.
      const last = result.attempts.at(-1);
      await LlmRunService.recordChat({
        projectId, userId, mode: "identify", snapshotId: String(snapshot._id), model,
        status: result.accepted ? "accepted" : "failed", ...(last?.errorKind ? { errorKind: last.errorKind } : {}),
        usage: { ...result.usage }, latencyMs: result.latencyMs, wallMs: Date.now() - started,
      });
      if (!result.accepted && last?.errorKind) throw aiFailure(last.errorKind, { detail: result.failure });
      if (!result.accepted) throw new BadRequestError(`The model gave no usable answer: ${result.failure ?? "unknown reason"}`);
      const doc = await ArchitectureAiReadingModel.findOneAndUpdate(
        { projectId, snapshotId: String(snapshot._id) },
        { $set: {
          language,
          model: { modelId: model.modelId, modelKey: model.modelKey, provider: info.provider, model: info.model, host: info.host, external: info.external, displayName: model.capability.displayName ?? null },
          systems: result.systems, attempts: result.attempts.length, usage: result.usage, latencyMs: result.latencyMs, createdBy: userId,
        } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      return present(doc);
    } finally {
      running.delete(key);
      await release?.();
    }
  }
}
