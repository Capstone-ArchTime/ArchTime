import { graphOf, ready, scopeCards, type Scope, type Card } from "../../../domain/c4/diagramMentor.js";
import mongoose from "mongoose";
import { EVIDENCE_PAGE_MAX, EVIDENCE_QUERY_MAX, EVIDENCE_STATUSES, EVIDENCE_TARGETS_MAX } from "../../../domain/c4/evidencePage.js";
import type { C4Result, ComponentView, ContainerView, EvidenceStatus, FileView, RelationshipEvidence } from "../../../domain/c4/types.js";
import type { EvidencePageRequest, IContainerAnalysis } from "../../../domain/interfaces/IContainerAnalysis.js";
import type { IFeatureFlows } from "../../../domain/interfaces/IFeatureFlows.js";
import type { FeatureFlow, FlowEntryPoint } from "../../../domain/c4/flow.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";

/** Ids of relationships and evidence are made of lower-case words, digits and - : . _ (see domain/c4/assemble). */
const RELATIONSHIP_ID = /^[a-z0-9][A-Za-z0-9:._-]{0,619}$/;
/** Container ids are made of lower-case words, digits and - (see domain/c4/containers). */
const ELEMENT_ID = /^[a-z0-9][a-z0-9._-]{0,199}$/;
/** Component ids are the grouping's own ids (slugs of their names). */
const COMPONENT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
/** Entry point ids: an HTTP method and 16 hex digits (see domain/c4/flow entryIdOf). */
const ENTRY_ID = /^[a-z]{3,7}-[0-9a-f]{16}$/;

function snapshotOf(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError("Invalid snapshot ID");
  return value;
}

/** A whole number from a query parameter within [min, max], or undefined when absent. */
function intOf(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestError(`Invalid ${name}`);
  return n;
}

/**
 * The C4 views of a project (C2 containers now; C3 components next). Who may read or re-run them is decided on the
 * route; this checks the request's ids and passes it to the analysis, which only reads the repository and writes its own cache.
 */
export class C4UseCase {
  constructor(private readonly analysis: IContainerAnalysis, private readonly flows?: IFeatureFlows) {}

  async diagram(projectId: string, s: Scope) {
    const read = async (id: string) => {
      const view = s.level === "flows" ? ready(await this.flow(projectId,s.container!,s.entry!,id))
        : s.level === "files" ? ready(await this.componentFiles(projectId,s.container!,s.component!,id))
        : s.level === "components" ? ready(await this.components(projectId,s.container!,id))
        : ready(await this.containers(projectId,id));
      if ("entry" in view && (view.projectId !== projectId || view.entry.id !== s.entry || view.entry.containerId !== s.container))
        throw new BadRequestError("Incorrect flow scope");
      return graphOf(view, id, s.vi);
    };
    const target = await read(s.snapshotId);
    const base = s.baseId ? await read(s.baseId) : undefined;
    return scopeCards(s, target, base);
  }

  async enrichDiagram(projectId: string, s: Scope, items: Card[]) {
    if (s.level !== "components" && s.level !== "containers") return;
    // At most two evidence lookups, and one route list. A missing proof never becomes a fabricated reference.
    for (const item of items.filter(i=>i.type==="edge").slice(0,2)) {
      const result = await this.evidence(projectId, item.id, item.snapshotId, { limit: "1" });
      if (result.status === "ready" && result.data[0]) {
        item.file = result.data[0].source.file;
        item.line = result.data[0].source.line;
      }
    }
    const component = items.find(i=>i.component && i.route);
    if (component && this.flows) {
      const entries = await this.entrypoints(projectId,s.container!,component.snapshotId);
      if (entries.status === 'ready' && entries.data.snapshotId === component.snapshotId) {
        const hits = entries.data.entries.filter(e => e.containerId === s.container && e.method+' '+e.path === component.route &&
          e.file === component.file && e.line === component.line);
        if (hits.length === 1) component.flowId = hits[0].id;
      }
    }
  }

  timeline(projectId: string, value: unknown) {
    const id = snapshotOf(value);
    if (!id) throw new BadRequestError("Missing snapshot ID");
    return this.analysis.timeline(projectId, id);
  }

  containers(projectId: string, snapshotId?: unknown): Promise<C4Result<ContainerView>> {
    return this.analysis.containers(projectId, snapshotOf(snapshotId));
  }

  /** `status`: one status or several separated by commas; `q`: text searched in the items' files, endpoints and handlers. */
  evidence(projectId: string, relationshipId: string, snapshotId?: unknown, query: { offset?: unknown; limit?: unknown; status?: unknown; q?: unknown; targets?: unknown } = {}): Promise<C4Result<RelationshipEvidence[]>> {
    if (!RELATIONSHIP_ID.test(relationshipId)) throw new BadRequestError("Invalid relationship ID");
    const page: EvidencePageRequest = {};
    const o = intOf(query.offset, "offset", 0, 1_000_000);
    const l = intOf(query.limit, "limit", 1, EVIDENCE_PAGE_MAX);
    if (o !== undefined) page.offset = o;
    if (l !== undefined) page.limit = l;
    if (query.status !== undefined && query.status !== "") {
      const list = typeof query.status === "string" ? query.status.split(",") : null;
      if (!list || !list.every(s => (EVIDENCE_STATUSES as readonly string[]).includes(s))) throw new BadRequestError("Invalid status");
      page.status = list as EvidenceStatus[];
    }
    if (query.q !== undefined && query.q !== "") {
      if (typeof query.q !== "string" || query.q.length > EVIDENCE_QUERY_MAX) throw new BadRequestError("Invalid q");
      page.q = query.q;
    }
    // `targets`: files separated by commas; only the items reaching them (a step's scope, never the whole relationship).
    if (query.targets !== undefined && query.targets !== "") {
      const list = typeof query.targets === "string" ? query.targets.split(",") : null;
      if (!list || list.length > EVIDENCE_TARGETS_MAX || !list.every(f => f.length > 0 && f.length <= 500)) throw new BadRequestError("Invalid targets");
      page.targets = list;
    }
    return this.analysis.evidence(projectId, relationshipId, snapshotOf(snapshotId), page);
  }

  analyze(projectId: string, snapshotId?: unknown): Promise<C4Result<ContainerView>> {
    return this.analysis.analyze(projectId, snapshotOf(snapshotId));
  }

  /** C3: the components of one container, projected from the snapshot's grouping of files. */
  components(projectId: string, containerId: string, snapshotId?: unknown): Promise<C4Result<ComponentView>> {
    if (!ELEMENT_ID.test(containerId)) throw new BadRequestError("Invalid container ID");
    return this.analysis.components(projectId, containerId, snapshotOf(snapshotId));
  }

  /** The files of one component of a container and the imports around them. */
  componentFiles(projectId: string, containerId: string, componentId: string, snapshotId?: unknown): Promise<C4Result<FileView>> {
    if (!ELEMENT_ID.test(containerId)) throw new BadRequestError("Invalid container ID");
    if (!COMPONENT_ID.test(componentId)) throw new BadRequestError("Invalid component ID");
    return this.analysis.componentFiles(projectId, containerId, componentId, snapshotOf(snapshotId));
  }

  async health(projectId:string,containerId:string,value:unknown) {
    const id = snapshotOf(value);
    if (!id) throw new BadRequestError("Missing snapshot ID");
    const view = await this.components(projectId,containerId,id);
    if (!("data" in view)) return view;
    return this.analysis.health(projectId,id,view.data);
  }

  responsibilities(projectId: string, containerId: string, snapshotId?: unknown) {
    if (!ELEMENT_ID.test(containerId)) throw new BadRequestError("Invalid container ID");
    const snapshot = snapshotOf(snapshotId);
    if (!this.flows) return Promise.resolve({ status: "unavailable", reason: "feature-flow-not-available" });
    return this.flows.responsibilities(projectId, containerId, snapshot);
  }

  screens(projectId: string, containerId: string, snapshotId?: unknown) {
    if (!ELEMENT_ID.test(containerId)) throw new BadRequestError("Invalid container ID");
    const snapshot = snapshotOf(snapshotId);
    if (!this.flows) return Promise.resolve({ status: "unavailable", reason: "feature-flow-not-available" });
    return this.flows.screens(projectId, containerId, snapshot);
  }

  /** Feature Flow: the HTTP routes of a container, each with its flow id. */
  entrypoints(projectId: string, containerId: string, snapshotId?: unknown): Promise<C4Result<{ snapshotId: string; fullHash: string; entries: FlowEntryPoint[] }>> {
    if (!ELEMENT_ID.test(containerId)) throw new BadRequestError("Invalid container ID");
    const snapshot = snapshotOf(snapshotId);
    if (!this.flows) return Promise.resolve({ status: "unavailable", reason: "feature-flow-not-available" });
    return this.flows.entrypoints(projectId, containerId, snapshot);
  }

  /** Feature Flow: the calls traced from one entry point at the snapshot's commit. */
  flow(projectId: string, containerId: string, entryId: string, snapshotId?: unknown): Promise<C4Result<FeatureFlow>> {
    if (!ELEMENT_ID.test(containerId)) throw new BadRequestError("Invalid container ID");
    if (!ENTRY_ID.test(entryId)) throw new BadRequestError("Invalid entry point ID");
    const snapshot = snapshotOf(snapshotId);
    if (!this.flows) return Promise.resolve({ status: "unavailable", reason: "feature-flow-not-available" });
    return this.flows.flow(projectId, containerId, entryId, snapshot);
  }
}
