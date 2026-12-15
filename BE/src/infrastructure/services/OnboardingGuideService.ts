import fs from "fs";
import path from "path";
import { simpleGit } from "simple-git";
import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import {
  HOTSPOT_WINDOW_DAYS, componentDependencies, folderGroups, hotspots, readingOrder,
  type FileChange, type GuideComponent, type HotspotReport, type ReadingStep,
} from "../../domain/onboarding/guide.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../shared/errors/AppError.js";
import { componentOf } from "../../domain/architecture/conformance.js";
import { draftPath, type DraftChange, type DraftLanguage, type PathDraftOut } from "../../domain/onboarding/draft.js";
import type { ChangeKindName } from "../../domain/architecture/versions.js";
import { ArchitectureVersionModel, ChangeReviewModel } from "../database/models/ArchitectureReviewModels.js";
import { ArchitectureService } from "./ArchitectureService.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { MiningService } from "./MiningService.js";

const MAX_FILES = 20_000;
/** More commits than this in the window are not read: the hotspots then cover the most recent ones only. */
const MAX_COMMITS = 5_000;

export type HotspotsUnavailable = "no-clone" | "git-failed";

export interface OnboardingGuide {
  snapshot: { id: string; hash: string; version: string; date: string };
  /** Where the components come from: the architecture mapping of the snapshot, else its folders. */
  source: "mapping" | "folders";
  components: { id: string; name: string; files: number }[];
  dependencies: { from: string; to: string; imports: number }[];
  readingOrder: ReadingStep[];
  hotspots: (HotspotReport & { truncated: boolean }) | null;
  /** Why there are no hotspots: the clone is gone (it is needed for the files each commit changed) or git failed. */
  hotspotsUnavailable?: HotspotsUnavailable;
}

/**
 * Facts for a newcomer's guide, without an AI: the reading order of the components and where the code changed most
 * in the HOTSPOT_WINDOW_DAYS days before the snapshot. Reads the mapping and the clone; changes nothing.
 */
export class OnboardingGuideService {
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
      const read = await this.changesFromClone(projectId, snapshot.fullHash || snapshot.hash, new Date(until.getTime() - days * 86_400_000), until);
      if (!read) return { report: null, unavailable: "no-clone" as HotspotsUnavailable };
      return { report: { ...hotspots(components, read.changes, { until, days }), truncated: read.truncated }, unavailable: undefined };
    } catch (error) {
      console.error(`[onboarding-guide] reading the history of project ${projectId} failed:`, error instanceof Error ? error.message : error);
      return { report: null, unavailable: "git-failed" as HotspotsUnavailable };
    }
  }

  /**
   * What a draft is made from: the workspace's diagram components (the ones a path step can point at), each with the
   * snapshot's files under its path prefixes, the dependencies between them, the hotspots, the decisions and the changes a
   * manager confirmed. J2 gives the same facts to the AI and checks its sentences against them.
   * ConflictError when the diagram has no component with a path prefix.
   */
  static async draftFacts(projectId: string) {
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
    return {
      workspaceName: (project?.name as string | undefined) ?? "this workspace",
      components, dependencies, hotspots: report, hotspotsUnavailable: unavailable, unmappedFiles,
      decisions: ((workspace?.decisions ?? []) as any[]).map((d): { id: string; title: string; status: string; componentIds: string[] } => ({ id: d.id, title: d.title, status: d.status ?? "", componentIds: d.componentIds ?? [] })),
      changes: await this.confirmedChanges(projectId, diagram),
      snapshot: { id: String(snapshot._id), hash: snapshot.hash as string, version: (snapshot.version ?? snapshot.hash) as string, date: new Date(snapshot.date).toISOString() },
    };
  }

  /** A first draft of a learning path from draftFacts (reading order, hotspots, decisions, confirmed changes). Nothing is saved. */
  static draftFrom(facts: Awaited<ReturnType<typeof OnboardingGuideService.draftFacts>>, language: DraftLanguage): PathDraftOut & { hotspotsUnavailable?: HotspotsUnavailable; unmappedFiles: number; snapshot: OnboardingGuide["snapshot"] } {
    const out = draftPath({
      workspaceName: facts.workspaceName,
      components: facts.components.map(c => ({ id: c.id, name: c.name, files: c.files.length })),
      order: readingOrder(facts.components, facts.dependencies),
      hotspots: facts.hotspots,
      decisions: facts.decisions,
      changes: facts.changes,
      language,
    });
    return {
      ...out, unmappedFiles: facts.unmappedFiles, snapshot: facts.snapshot,
      ...(facts.hotspotsUnavailable ? { hotspotsUnavailable: facts.hotspotsUnavailable } : {}),
    };
  }

  /** A first draft of a learning path over the workspace's diagram components. ConflictError without a mapped diagram. */
  static async draft(projectId: string, language: DraftLanguage) {
    return this.draftFrom(await this.draftFacts(projectId), language);
  }

  /** Most confirmed changes looked at when drafting; each costs a comparison of two snapshots. */
  private static readonly MAX_REVIEWED_CHANGES = 40;

  /**
   * J3: the changes a manager confirmed, with their sizes and names from Compare and the diagram components their files
   * fall under. A pair of snapshots that can no longer be compared (its components were removed) is left out.
   */
  private static async confirmedChanges(projectId: string, diagram: { id: string; name: string; pathPrefixes?: string[] }[]): Promise<DraftChange[]> {
    const reviews = await ChangeReviewModel.find({ projectId, status: "confirmed" }).sort({ updatedAt: -1 }).limit(this.MAX_REVIEWED_CHANGES).lean();
    if (!reviews.length) return [];
    const afterIds = [...new Set(reviews.map(r => r.afterSnapshotId))];
    const snapshotIds = [...new Set(reviews.flatMap(r => [r.beforeSnapshotId, r.afterSnapshotId]))];
    const [versions, mappings] = await Promise.all([
      ArchitectureVersionModel.find({ projectId, snapshotId: { $in: afterIds }, confirmedAt: { $ne: null } }, { snapshotId: 1 }).lean(),
      ArchitectureMappingModel.find({ projectId, snapshotId: { $in: snapshotIds } }, { snapshotId: 1, "components.id": 1, "components.memberIds": 1 }).lean() as Promise<any[]>,
    ]);
    const confirmedVersions = new Set(versions.map(v => String(v.snapshotId)));
    const members = new Map<string, string[]>();
    for (const m of mappings) for (const c of m.components ?? []) members.set(`${m.snapshotId}|${c.id}`, c.memberIds ?? []);
    const matches = new Map<string, Awaited<ReturnType<typeof ArchitectureService.match>> | null>();
    const out: DraftChange[] = [];
    for (const review of reviews) {
      const parsed = /^([a-z]+):([^>]*)>(.*)$/.exec(review.changeKey);
      if (!parsed) continue;
      const pair = `${review.beforeSnapshotId}|${review.afterSnapshotId}`;
      if (!matches.has(pair)) {
        matches.set(pair, await ArchitectureService.match(projectId, review.beforeSnapshotId, review.afterSnapshotId).catch(() => null));
      }
      const match = matches.get(pair);
      if (!match) continue;
      const split = (ids: string) => ids.split(",").filter(Boolean);
      const sides = (ids: string[], side: typeof match.before) => ids.map(id => {
        const c = side.components.find(x => x.id === id);
        return { id, name: c?.name ?? id, files: c?.files ?? 0 };
      });
      const beforeIds = split(parsed[2]), afterList = split(parsed[3]);
      const sideOf = (snapshotId: string) => (match.before.snapshot.id === snapshotId ? match.before : match.after);
      const touched = new Map<string, number>();
      const count = (snapshotId: string, ids: string[]) => {
        for (const id of ids) for (const file of members.get(`${snapshotId}|${id}`) ?? []) {
          const component = componentOf(file, diagram);
          if (component) touched.set(component, (touched.get(component) ?? 0) + 1);
        }
      };
      count(review.beforeSnapshotId, beforeIds);
      count(review.afterSnapshotId, afterList);
      const after = await SnapshotModel.findOne({ _id: review.afterSnapshotId, projectId }, { hash: 1, fullHash: 1, title: 1, date: 1 }).lean() as any;
      if (!after) continue;
      out.push({
        kind: parsed[1] as ChangeKindName,
        status: "confirmed",
        before: sides(beforeIds, sideOf(review.beforeSnapshotId)),
        after: sides(afterList, sideOf(review.afterSnapshotId)),
        commit: { hash: after.hash, fullHash: after.fullHash ?? after.hash, title: after.title, date: after.date },
        componentIds: [...touched.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id),
        confirmedVersion: confirmedVersions.has(review.afterSnapshotId),
      });
    }
    return out;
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
      : folderGroups(files);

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
