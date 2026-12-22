import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import { componentDependencies } from "../../domain/onboarding/guide.js";
import type { PathArchitecture, PathArchitectureBasis } from "../../domain/onboarding/guideView.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { defaultSnapshot } from "./snapshotPolicy.js";

/**
 * Which architecture a workspace's learning paths are written against. The component diagram a manager drew comes first
 * (a path written against it keeps meaning the same thing); without one, the architecture mined from the repository: the
 * mapping of the snapshot the pages show by default, else the most recent mapping. Reads only.
 */

export interface DiagramComponent { id: string; name: string; kind?: string; description?: string; pathPrefixes?: string[] }
export interface MinedComponent { id: string; name: string; kind: string; description: string; memberIds: string[] }

export type ArchitectureChoice =
  | { source: "diagram"; workspaceName: string; components: DiagramComponent[]; dependencies: { id: string; source: string; target: string; label: string }[] }
  | { source: "mined"; workspaceName: string; components: MinedComponent[]; snapshot: NonNullable<PathArchitectureBasis["snapshot"]> }
  | { source: "none"; workspaceName: string };

const snapshotView = (s: any) => ({ id: String(s._id), hash: s.hash as string, version: (s.version ?? s.hash) as string, date: new Date(s.date).toISOString() });

/** The mined mapping a path is written against (with its snapshot), or null when nothing is mined and mapped yet. */
export async function latestMinedArchitecture(projectId: string) {
  const shown = await defaultSnapshot<{ _id: unknown }>(projectId, "_id");
  const own = shown ? await ArchitectureMappingModel.findOne({ projectId, snapshotId: String(shown._id) }).lean() : null;
  const candidates = own ? [own] : await ArchitectureMappingModel.find({ projectId }).sort({ updatedAt: -1 }).limit(5).lean();
  for (const mapping of candidates) {
    if (!mapping.components?.length) continue;
    const snapshot = await SnapshotModel.findOne({ _id: mapping.snapshotId, projectId }).select("hash fullHash version date").lean();
    if (snapshot) return { mapping, snapshot };
  }
  return null;
}

export async function chooseArchitecture(projectId: string): Promise<ArchitectureChoice> {
  const [workspace, project] = await Promise.all([
    WorkspaceModel.findOne({ projectId }).select("diagram.components diagram.dependencies").lean() as Promise<any>,
    ProjectModel.findById(projectId).select("name").lean() as Promise<any>,
  ]);
  const workspaceName = (project?.name as string | undefined) ?? "this workspace";
  const drawn: DiagramComponent[] = workspace?.diagram?.components ?? [];
  if (drawn.length) return { source: "diagram", workspaceName, components: drawn, dependencies: workspace?.diagram?.dependencies ?? [] };
  const mined = await latestMinedArchitecture(projectId);
  if (!mined) return { source: "none", workspaceName };
  return {
    source: "mined", workspaceName, snapshot: snapshotView(mined.snapshot),
    components: mined.mapping.components.map(c => ({ id: c.id, name: c.name, kind: c.role ?? "", description: c.description ?? "", memberIds: c.memberIds ?? [] })),
  };
}

/** The basis a page names: which workspace, which kind of architecture, which commit. */
export const basisOf = (projectId: string, choice: ArchitectureChoice, snapshot?: PathArchitectureBasis["snapshot"]): PathArchitectureBasis => ({
  source: choice.source,
  workspace: { id: projectId, name: choice.workspaceName },
  snapshot: choice.source === "mined" ? choice.snapshot : snapshot ?? null,
});

/** The dependencies between mined components, from the imports between their files in the mined snapshot. */
async function minedDependencies(snapshotId: string, components: MinedComponent[]) {
  const snapshot = await SnapshotModel.findById(snapshotId).select("nodes edges").lean() as any;
  if (!snapshot) return [];
  const graph: SnapshotGraph = { nodes: snapshot.nodes ?? [], edges: snapshot.edges ?? [] };
  const { edges } = fileDependencies(graph);
  const deps = componentDependencies(components.map(c => ({ id: c.id, name: c.name, files: c.memberIds })), edges);
  return deps.map(d => ({ id: `${d.from}>${d.to}`, source: d.from, target: d.to, label: d.imports === 1 ? "1 import" : `${d.imports} imports` }));
}

/** GET /onboarding/architecture: the components a step can point at, and where they come from. */
export async function pathArchitecture(projectId: string): Promise<PathArchitecture> {
  const choice = await chooseArchitecture(projectId);
  const basis = basisOf(projectId, choice);
  if (choice.source === "none") return { ...basis, components: [], dependencies: [] };
  if (choice.source === "diagram") {
    return {
      ...basis,
      components: choice.components.map(c => ({ id: c.id, name: c.name, kind: c.kind ?? "", description: c.description ?? "", files: 0 })),
      dependencies: choice.dependencies.map(d => ({ id: d.id, source: d.source, target: d.target, label: d.label ?? "" })),
    };
  }
  return {
    ...basis,
    components: choice.components.map(c => ({ id: c.id, name: c.name, kind: c.kind, description: c.description, files: c.memberIds.length })),
    dependencies: await minedDependencies(choice.snapshot.id, choice.components),
  };
}
