import fs from "fs";
import path from "path";
import { simpleGit } from "simple-git";
import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import { folderDepthFor, folderMapping } from "../../domain/architecture/identify.js";
import {
  HOTSPOT_WINDOW_DAYS, componentDependencies, hotspots, readingOrder,
  type FileChange, type GuideComponent,
} from "../../domain/onboarding/guide.js";
import { commitsInWindow } from "../../domain/onboarding/history.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../shared/errors/AppError.js";
import { componentOf } from "../../domain/architecture/conformance.js";
import { draftPath, type DraftLanguage } from "../../domain/onboarding/draft.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { MiningService } from "./MiningService.js";
import type { HotspotsUnavailable, OnboardingGuide, OnboardingGuideDraft } from "../../domain/onboarding/guideView.js";

const MAX_FILES = 20_000;
/** More commits than this in the window are not read: the hotspots then cover the most recent ones only. */
const MAX_COMMITS = 5_000;

export type { HotspotsUnavailable, OnboardingGuide, OnboardingGuideDraft };

/**
 * Facts for a newcomer's guide, without an AI: the reading order of the components and where the code changed most
 * in the HOTSPOT_WINDOW_DAYS days before the snapshot. Reads the mapping and the recorded history (the clone for a
 * history recorded before changed files were kept); changes nothing.
 */
export class OnboardingGuideService {
  /**
   * The files each commit touched, newest first, from the changes recorded when the history was read (MiningService
   * recordChangedFiles): the same commits as changesFromClone. Null when the snapshot's commit is not recorded yet.
   */
  static async changesFromHistory(projectId: string, rev: string, since: Date, until: Date): Promise<{ changes: FileChange[]; truncated: boolean } | null> {
    const records = await CommitChangeModel.find({ projectId }).select("hash parents date -_id").lean();
    if (!records.length) return null;
    const hashes = commitsInWindow(records, rev, since, until);
    if (!hashes) return null;
    const kept = hashes.slice(0, MAX_COMMITS);
    const rows = await CommitChangeModel.find({ projectId, hash: { $in: kept } }).select("hash date files -_id").lean();
    const byHash = new Map(rows.map(row => [row.hash, row]));
    const changes = kept.flatMap(hash => {
      const row = byHash.get(hash);
      return row ? [{ hash, date: new Date(row.date).toISOString(), files: row.files ?? [] }] : [];
    });
    return { changes, truncated: hashes.length > MAX_COMMITS };
  }

  /** The files each commit touched, newest first, from the workspace's clone; null when there is no clone. */
  static async changesFromClone(projectId: string, rev: string, since: Date, until: Date): Promise<{ changes: FileChange[]; truncated: boolean } | null> {
    const dir = MiningService.cloneDir(projectId);
    if (!fs.existsSync(path.join(dir, ".git")) && !fs.existsSync(path.join(dir, "HEAD"))) return null;
    const out = await simpleGit(dir).raw([
      "log", "--no-merges", "--no-renames", "--name-only", `--max-count=${MAX_COMMITS + 1}`,
      `--since=${since.toISOString()}`, `--until=${until.toISOString()}`, "--format=%x01%H%x09%cI", rev, "--",
    ]);
    const changes: FileChange[] = [];
    for (const block of out.split("\x01").slice(1)) {
      const [head, ...rest] = block.split("\n");
      const [hash, date] = head.split("\t");
      changes.push({ hash, date, files: rest.map(f => f.trim()).filter(Boolean) });
    }
    return { changes: changes.slice(0, MAX_COMMITS), truncated: changes.length > MAX_COMMITS };
  }

  /** The snapshot (default: the latest) with its source files and the imports between them. */
  private static async snapshotFiles(projectId: string, snapshotId?: string) {
    const query = snapshotId ? { _id: snapshotId, projectId } : { projectId };
    const snapshot = await SnapshotModel.findOne(query).sort({ date: -1 }).lean() as any;
    if (!snapshot) throw new NotFoundError(snapshotId ? "Snapshot not found" : "This workspace has no mined snapshots yet");
    const graph: SnapshotGraph = { nodes: snapshot.nodes ?? [], edges: snapshot.edges ?? [] };
    if (graph.nodes.length > MAX_FILES) throw new BadRequestError(`This snapshot has ${graph.nodes.length} files; the guide is limited to ${MAX_FILES}`);
    const { files, edges } = fileDependencies(graph);
    if (!files.length) throw new BadRequestError("This snapshot has no source files");
    return { snapshot, files, edges };
  }

  /** Hotspots of `components` in the `days` before the snapshot, or why there are none. */
  private static async hotspotsFor(projectId: string, snapshot: any, components: GuideComponent[], days: number) {
    const until = new Date(snapshot.date);
    try {
      const rev = snapshot.fullHash || snapshot.hash, since = new Date(until.getTime() - days * 86_400_000);
      // The recorded history first; the clone only for a history read before changes were recorded.
      const read = await this.changesFromHistory(projectId, rev, since, until) ?? await this.changesFromClone(projectId, rev, since, until);
      if (!read) return { report: null, unavailable: "no-clone" as HotspotsUnavailable };
      return { report: { ...hotspots(components, read.changes, { until, days }), truncated: read.truncated }, unavailable: undefined };
    } catch (error) {
      console.error(`[onboarding-guide] reading the history of project ${projectId} failed:`, error instanceof Error ? error.message : error);
      return { report: null, unavailable: "git-failed" as HotspotsUnavailable };
    }
  }

  /**
   * A first draft of a learning path over the workspace's diagram components (the ones a path step can point at): each
   * component gets the snapshot's files under its path prefixes, then the reading order and the hotspots are computed
   * on them. Nothing is saved. ConflictError when the diagram has no component with a path prefix.
   */
  static async draft(projectId: string, language: DraftLanguage): Promise<OnboardingGuideDraft> {
    const [workspace, project] = await Promise.all([
      WorkspaceModel.findOne({ projectId }).select("diagram.components decisions.id decisions.title decisions.status decisions.componentIds").lean() as Promise<any>,
      ProjectModel.findById(projectId).select("name").lean() as Promise<any>,
    ]);
    const diagram: { id: string; name: string; pathPrefixes?: string[] }[] = workspace?.diagram?.components ?? [];
    if (!diagram.some(c => (c.pathPrefixes ?? []).length)) {
      throw new ConflictError("The component diagram has no component with a path prefix yet; draw it (or map its folders) before drafting a path.");
    }
    const { snapshot, files, edges } = await this.snapshotFiles(projectId);
    const owned = new Map<string, string[]>(diagram.map(c => [c.id, []]));
    let unmappedFiles = 0;
    for (const file of files) {
      const id = componentOf(file, diagram);
      if (id) owned.get(id)!.push(file); else unmappedFiles++;
    }
    const components: GuideComponent[] = diagram.map(c => ({ id: c.id, name: c.name, files: owned.get(c.id) ?? [] }));
    const dependencies = componentDependencies(components, edges);
    const { report, unavailable } = await this.hotspotsFor(projectId, snapshot, components.filter(c => c.files.length), HOTSPOT_WINDOW_DAYS);
    const out = draftPath({
      workspaceName: project?.name ?? "this workspace",
      components: components.map(c => ({ id: c.id, name: c.name, files: c.files.length })),
      order: readingOrder(components, dependencies),
      hotspots: report,
      decisions: (workspace?.decisions ?? []).map((d: any) => ({ id: d.id, title: d.title, status: d.status ?? "", componentIds: d.componentIds ?? [] })),
      language,
    });
    return {
      ...out, unmappedFiles,
      snapshot: { id: String(snapshot._id), hash: snapshot.hash, version: snapshot.version ?? snapshot.hash, date: new Date(snapshot.date).toISOString() },
      ...(unavailable ? { hotspotsUnavailable: unavailable } : {}),
    };
  }

  static async get(projectId: string, snapshotId?: string, options: { days?: number } = {}): Promise<OnboardingGuide> {
    const { snapshot, files, edges } = await this.snapshotFiles(projectId, snapshotId);

    const mapping = await ArchitectureMappingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).lean();
    const known = new Set(files);
    const mapped: GuideComponent[] = (mapping?.components ?? [])
      .map(c => ({ id: c.id, name: c.name, files: (c.memberIds ?? []).filter(f => known.has(f)) }))
      .filter(c => c.files.length);
    const source = mapped.length ? "mapping" : "folders";
    const components: GuideComponent[] = mapped.length
      ? mapped
      : folderMapping(files, folderDepthFor(files)).map(c => ({ id: c.id, name: c.name, files: c.memberIds }));

    const dependencies = componentDependencies(components, edges);
    const days = options.days ?? HOTSPOT_WINDOW_DAYS;
    const until = new Date(snapshot.date);
    const { report, unavailable: hotspotsUnavailable } = await this.hotspotsFor(projectId, snapshot, components, days);

    return {
      snapshot: { id: String(snapshot._id), hash: snapshot.hash, version: snapshot.version ?? snapshot.hash, date: until.toISOString() },
      source,
      components: components.map(c => ({ id: c.id, name: c.name, files: c.files.length })),
      dependencies,
      readingOrder: readingOrder(components, dependencies),
      hotspots: report,
      ...(hotspotsUnavailable ? { hotspotsUnavailable } : {}),
    };
  }
}
