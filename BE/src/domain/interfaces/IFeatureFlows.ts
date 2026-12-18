import type { FeatureFlow, FlowEntryPoint } from "../c4/flow.js";
import type { C4Result } from "../c4/types.js";

/** The entry points of a container and the flow traced from one (infrastructure/c4/FeatureFlowService.ts). */
export interface IFeatureFlows {
  responsibilities(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<import("../c4/responsibility.js").ResponsibilityView>>;
  screens(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<import("../c4/screens.js").ScreenView>>;
  /** The HTTP routes a container declares (from the stored C2 analysis), each with its flow id. */
  entrypoints(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<{ snapshotId: string; fullHash: string; entries: FlowEntryPoint[] }>>;
  /** The flow traced from one entry point at the snapshot's commit (computed on demand, kept in memory only). */
  flow(projectId: string, containerId: string, entryId: string, snapshotId?: string): Promise<C4Result<FeatureFlow>>;
}
