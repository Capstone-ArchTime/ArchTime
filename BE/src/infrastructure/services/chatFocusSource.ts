import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import { focusContext, focusFiles, FOCUS_LIMITS, type ElementFocus, type FocusCommit, type FocusComponent, type FocusContext } from "../../domain/mentor/focus.js";
import type { FocusDescriber } from "../../application/use-cases/llm/ProjectChatUseCase.js";
import { evidenceBasis } from "../../config/method.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { chooseSnapshot } from "./snapshotPolicy.js";

/** More files than this in one snapshot are not read for a focus (as the onboarding guide). */
const MAX_FILES = 20_000;

/**
 * What the mentor is told about the element a question was asked from: the snapshot shown (the default one when none is
 * given), its imports, the stored grouping, the canonical map's ADRs and the recorded commits that changed its files.
 * Reads only; null when the workspace has no such snapshot.
 */
export const chatFocusSource: FocusDescriber = {
  async describe(projectId: string, focus: ElementFocus): Promise<FocusContext | null> {
    const snapshot = await chooseSnapshot<{ _id: unknown; hash: string; date: Date; nodes?: SnapshotGraph["nodes"]; edges?: SnapshotGraph["edges"] }>(
      projectId, focus.snapshotId, "hash date nodes edges");
    if (!snapshot || (snapshot.nodes?.length ?? 0) > MAX_FILES) return null;
    const { files, edges } = fileDependencies({ nodes: snapshot.nodes ?? [], edges: snapshot.edges ?? [] });

    const [mapping, workspace] = await Promise.all([
      ArchitectureMappingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).select("components").lean<{ components?: FocusComponent[] } | null>(),
      WorkspaceModel.findOne({ projectId }).select("diagram.components decisions.number decisions.title decisions.status decisions.componentIds")
        .lean<{ diagram?: { components?: { id: string; name: string; pathPrefixes?: string[] }[] }; decisions?: { number: number; title: string; status: string; componentIds?: string[] }[] } | null>(),
    ]);
    const components: FocusComponent[] = (mapping?.components ?? []).map(c => ({
      id: c.id, name: c.name, role: c.role, description: c.description, memberIds: c.memberIds ?? [],
    }));

    // The commits worth naming are those that changed the focus's files, up to the snapshot shown. CommitChange records
    // every commit of the history, but the citation check knows the mined ones still in the repository only, so no other
    // commit is given. ARCHTIME_METHOD=v1 names every recorded commit, as published.
    const scope = { files, components };
    const ends = focus.kind === "dependency"
      ? [...focusFiles(focus, "component", scope).files, ...focusFiles(focus.to!, "component", scope).files]
      : focusFiles(focus, focus.kind, scope).files;
    const watched = [...new Set(ends)].slice(0, FOCUS_LIMITS.files);
    const mined = watched.length && evidenceBasis() !== "raw"
      ? await SnapshotModel.find({ projectId, missingSince: null }).select("hash fullHash title -_id").lean<{ hash: string; fullHash?: string; title?: string }[]>()
      : null;
    // Full hashes, so that the index is used; snapshots mined long ago kept only the first seven characters.
    const citable = mined ? { hash: { $in: mined.map(s => s.fullHash || new RegExp(`^${s.hash}`)) } } : {};
    const changes = watched.length
      ? await CommitChangeModel.find({ projectId, files: { $in: watched }, date: { $lte: snapshot.date }, ...citable })
        .sort({ date: -1 }).limit(FOCUS_LIMITS.commits * 4).select("hash date files -_id").lean<{ hash: string; date: Date; files: string[] }[]>()
      : [];
    const titles = mined ?? (changes.length
      ? await SnapshotModel.find({ projectId, hash: { $in: [...new Set(changes.map(c => c.hash.slice(0, 7)))] } }).select("hash title -_id").lean<{ hash: string; title?: string }[]>()
      : []);
    const titleOf = new Map(titles.map(t => [t.hash, t.title]));
    const commits: FocusCommit[] = changes.map(c => ({ hash: c.hash, date: c.date, title: titleOf.get(c.hash.slice(0, 7)), files: c.files ?? [] }));

    return focusContext({
      focus, snapshot: { hash: snapshot.hash }, files, edges, components,
      diagram: workspace?.diagram?.components ?? [],
      decisions: (workspace?.decisions ?? []).map(d => ({ number: d.number, title: d.title, status: d.status, componentIds: d.componentIds ?? [] })),
      commits, ...(mined ? { minedOnly: true } : {}),
    });
  },
};
