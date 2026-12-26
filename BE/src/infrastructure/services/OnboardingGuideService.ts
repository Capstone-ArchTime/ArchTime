import fs from "fs";
import path from "path";
import { simpleGit } from "simple-git";
import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import {
  HOTSPOT_WINDOW_DAYS, componentDependencies, folderGroups, hotspotWindow, hotspots, readingOrder,
  type FileChange, type GuideComponent,
} from "../../domain/onboarding/guide.js";
import { commitsInWindow } from "../../domain/onboarding/history.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { chooseSnapshot } from "./snapshotPolicy.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../shared/errors/AppError.js";
import { componentOf } from "../../domain/architecture/conformance.js";
import { draftPath, type DraftChange, type DraftLanguage } from "../../domain/onboarding/draft.js";
import type { ChangeKindName } from "../../domain/architecture/versions.js";
import { ArchitectureVersionModel, ChangeReviewModel } from "../database/models/ArchitectureReviewModels.js";
import { ArchitectureService } from "./ArchitectureService.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { basisOf, chooseArchitecture } from "./OnboardingArchitecture.js";
import { MiningService, plainPaths } from "./MiningService.js";
import type { HotspotsUnavailable, OnboardingGuide, OnboardingGuideDraft, SnapshotChanges } from "../../domain/onboarding/guideView.js";

const MAX_FILES = 20_000;
/** More commits than this in the window are not read: the hotspots then cover the most recent ones only. */
const MAX_COMMITS = 5_000;

export type { HotspotsUnavailable, OnboardingGuide, OnboardingGuideDraft, SnapshotChanges };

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
      ...plainPaths(), "log", "--no-merges", "--no-renames", "--name-only", `--max-count=${MAX_COMMITS + 1}`,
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
    // The snapshot asked for, else the one the Architecture Map shows by default (snapshotPolicy.ts, Q-30).
    const snapshot = await chooseSnapshot(projectId, snapshotId);
    if (!snapshot) throw new NotFoundError(snapshotId ? "Snapshot not found" : "This workspace has no mined snapshots yet");
    const graph: SnapshotGraph = { nodes: snapshot.nodes ?? [], edges: snapshot.edges ?? [] };
    if (graph.nodes.length > MAX_FILES) throw new BadRequestError(`This snapshot has ${graph.nodes.length} files; the guide is limited to ${MAX_FILES}`);
    const { files, edges } = fileDependencies(graph);
    if (!files.length) throw new BadRequestError("This snapshot has no source files");
    return { snapshot, files, edges };
  }

  /** The files each commit in the `days` before the snapshot changed, newest first, or why they cannot be read. */
  private static async changesBefore(projectId: string, snapshot: any, days: number): Promise<{ changes: FileChange[]; truncated: boolean } | HotspotsUnavailable> {
    const until = new Date(snapshot.date);
    try {
      const rev = snapshot.fullHash || snapshot.hash, since = new Date(until.getTime() - days * 86_400_000);
      // The recorded history first; the clone only for a history read before changes were recorded.
      return await this.changesFromHistory(projectId, rev, since, until) ?? await this.changesFromClone(projectId, rev, since, until) ?? "no-clone";
    } catch (error) {
      console.error(`[onboarding-guide] reading the history of project ${projectId} failed:`, error instanceof Error ? error.message : error);
      return "git-failed";
    }
  }

  /** Hotspots of `components` in the `days` before the snapshot, or why there are none. */
  private static async hotspotsFor(projectId: string, snapshot: any, components: GuideComponent[], days: number) {
    const read = await this.changesBefore(projectId, snapshot, days);
    if (typeof read === "string") return { report: null, unavailable: read };
    return { report: { ...hotspots(components, read.changes, { until: new Date(snapshot.date), days }), truncated: read.truncated }, unavailable: undefined };
  }

  /**
   * The snapshot's files each commit in the `days` (default HOTSPOT_WINDOW_DAYS) before it changed, so the architecture
   * page can count hotspots on the components it draws with the same rule as the guide. Commits that changed none of
   * the snapshot's files are left out; files are sent once and referred to by index.
   */
  static async changes(projectId: string, snapshotId?: string, options: { days?: number } = {}): Promise<SnapshotChanges> {
    const { snapshot, files } = await this.snapshotFiles(projectId, snapshotId);
    const window = hotspotWindow(snapshot.date, options.days);
    const head = {
      snapshot: { id: String(snapshot._id), hash: snapshot.hash, date: window.to.toISOString() },
      window: { from: window.from.toISOString(), to: window.to.toISOString(), days: window.days },
    };
    const read = await this.changesBefore(projectId, snapshot, window.days);
    if (typeof read === "string") return { ...head, files: [], changes: [], truncated: false, unavailable: read };
    const known = new Set(files);
    const index = new Map<string, number>();
    const changed: string[] = [];
    const changes: number[][] = [];
    for (const change of read.changes) {
      if (!window.holds(change.date)) continue;
      const ids = [...new Set(change.files)].filter(f => known.has(f)).map(f => {
        let i = index.get(f);
        if (i === undefined) { i = changed.length; changed.push(f); index.set(f, i); }
        return i;
      });
      if (ids.length) changes.push(ids);
    }
    return { ...head, files: changed, changes, truncated: read.truncated };
  }

  /**
   * What a draft is made from: the workspace's diagram components (the ones a path step can point at), each with the
   * snapshot's files under its path prefixes, the dependencies between them, the hotspots, the decisions and the changes a
   * manager confirmed. J2 gives the same facts to the AI and checks its sentences against them.
   * ConflictError when the diagram has no component with a path prefix.
   */
  static async draftFacts(projectId: string) {
    const [choice, workspace] = await Promise.all([
      chooseArchitecture(projectId),
      WorkspaceModel.findOne({ projectId }).select("decisions.id decisions.title decisions.status decisions.componentIds").lean() as Promise<any>,
    ]);
    if (choice.source === "none") {
      throw new ConflictError("This workspace has neither a component diagram nor a mined architecture yet; analyze the repository (or draw the diagram) before drafting a path.");
    }
    // Which component a file belongs to: under a drawn component's path prefixes, or a member of a mined component.
    let ownerOf: (file: string) => string | null;
    if (choice.source === "diagram") {
      const diagram = choice.components;
      if (!diagram.some(c => (c.pathPrefixes ?? []).length)) {
        throw new ConflictError("The component diagram has no component with a path prefix yet; draw it (or map its folders) before drafting a path.");
      }
      ownerOf = file => componentOf(file, diagram);
    } else {
      const members = new Map<string, string>();
      for (const c of choice.components) for (const file of c.memberIds) members.set(file, c.id);
      ownerOf = file => members.get(file) ?? null;
    }
    // A mined architecture is read on the snapshot it was mined from; a drawn one on the snapshot the pages show.
    const { snapshot, files, edges } = await this.snapshotFiles(projectId, choice.source === "mined" ? choice.snapshot.id : undefined);
    const owned = new Map<string, string[]>(choice.components.map(c => [c.id, []]));
    let unmappedFiles = 0;
    for (const file of files) {
      const id = ownerOf(file);
      if (id && owned.has(id)) owned.get(id)!.push(file); else unmappedFiles++;
    }
    const components: GuideComponent[] = choice.components.map(c => ({ id: c.id, name: c.name, files: owned.get(c.id) ?? [] }));
    const dependencies = componentDependencies(components, edges);
    const { report, unavailable } = await this.hotspotsFor(projectId, snapshot, components.filter(c => c.files.length), HOTSPOT_WINDOW_DAYS);
    const snapshotOut = { id: String(snapshot._id), hash: snapshot.hash as string, version: (snapshot.version ?? snapshot.hash) as string, date: new Date(snapshot.date).toISOString() };
    return {
      workspaceName: choice.workspaceName,
      architecture: basisOf(projectId, choice, snapshotOut),
      components, dependencies, hotspots: report, hotspotsUnavailable: unavailable, unmappedFiles,
      decisions: ((workspace?.decisions ?? []) as any[]).map((d): { id: string; title: string; status: string; componentIds: string[] } => ({ id: d.id, title: d.title, status: d.status ?? "", componentIds: d.componentIds ?? [] })),
      changes: await this.confirmedChanges(projectId, ownerOf),
      snapshot: snapshotOut,
    };
  }

  /** A first draft of a learning path from draftFacts (reading order, hotspots, decisions, confirmed changes). Nothing is saved. */
  static draftFrom(facts: Awaited<ReturnType<typeof OnboardingGuideService.draftFacts>>, language: DraftLanguage): OnboardingGuideDraft {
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
      ...out, unmappedFiles: facts.unmappedFiles, snapshot: facts.snapshot, architecture: facts.architecture,
      ...(facts.hotspotsUnavailable ? { hotspotsUnavailable: facts.hotspotsUnavailable } : {}),
    };
  }

  /** A first draft of a learning path over the workspace's diagram components. ConflictError without a mapped diagram. */
  static async draft(projectId: string, language: DraftLanguage): Promise<OnboardingGuideDraft> {
    return this.draftFrom(await this.draftFacts(projectId), language);
  }

  /** Most confirmed changes looked at when drafting; each costs a comparison of two snapshots. */
  private static readonly MAX_REVIEWED_CHANGES = 40;

  /**
   * J3: the changes a manager confirmed, with their sizes and names from Compare and the diagram components their files
   * fall under. A pair of snapshots that can no longer be compared (its components were removed, or ArchTime made the two
   * groupings in ways that do not compare) is left out.
   */
  private static async confirmedChanges(projectId: string, ownerOf: (file: string) => string | null): Promise<DraftChange[]> {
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
        matches.set(pair, await ArchitectureService.match(projectId, review.beforeSnapshotId, review.afterSnapshotId, { askGit: false }).catch(() => null));
      }
      const match = matches.get(pair);
      if (!match || match.regrouped) continue;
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
          const component = ownerOf(file);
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
