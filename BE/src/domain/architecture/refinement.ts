import type { MappingComponent } from './buildView.js';
import type { GroupingChanges, GroupingComparison } from './changes.js';
import type { AiFailure, RefineReceipt } from './llm/types.js';

/**
 * One AI refinement of a snapshot's components, kept whatever became of it. An answer that passed verification is a proposal
 * (`pending`) until a person applies or discards it; a later one that passes takes its place (`superseded`). The stored
 * components change only when a proposal is applied.
 */
export const REFINEMENT_STATUSES = ['pending', 'applied', 'discarded', 'superseded', 'rejected', 'failed', 'cancelled'] as const;
export type RefinementStatus = typeof REFINEMENT_STATUSES[number];

/** `rejected`: the answers did not pass verification. `failed`: the provider gave none. */
export function refinementStatusOf(receipt: RefineReceipt): RefinementStatus {
  if (receipt.accepted) return 'pending';
  return receipt.fallback?.code === 'cancelled' ? 'cancelled' : receipt.fallback?.code === 'verification' ? 'rejected' : 'failed';
}

/** What a person has to agree to before a proposal takes the place of the stored components. */
export type Acknowledgement = 'replaces-manual' | 'replaces-ai' | 'replaces-confirmed' | 'unsupported-moves';
export function acknowledgements(current: { generator: string; confirmed: boolean }, audit: Pick<GroupingChanges, 'unsupported'>): Acknowledgement[] {
  return [
    ...(current.generator === 'manual' ? ['replaces-manual' as const] : current.generator === 'cluster+llm' ? ['replaces-ai' as const] : []),
    ...(current.confirmed ? ['replaces-confirmed' as const] : []),
    ...(audit.unsupported ? ['unsupported-moves' as const] : []),
  ];
}

export interface RefinementSummary {
  id: string;
  status: RefinementStatus;
  createdAt: Date;
  decidedAt: Date | null;
  mode: RefineReceipt['mode'];
  model: string;
  provider: string;
  fallback: AiFailure | null;
  fallbackReason: string | null;
}
export interface RefinementHistoryRow extends RefinementSummary {
  createdBy: string | null;
  accepted: boolean;
  movedRatio: number | null;
  attempts: number;
  /** Problems the verifier found, over all attempts. */
  issues: number;
}
export interface RefinementDetail {
  id: string;
  status: RefinementStatus;
  snapshotId: string;
  createdAt: Date;
  createdBy: string | null;
  decidedAt: Date | null;
  decidedBy: string | null;
  mode: RefineReceipt['mode'];
  receipt: RefineReceipt;
  components: Pick<MappingComponent, 'id' | 'name' | 'role' | 'description' | 'memberIds'>[] | null;
  /** What the model moved, against the grouping by dependencies it was given. */
  audit: GroupingChanges | null;
  /** The proposal against the components stored now. */
  comparison: (GroupingComparison & { current: { generator: string; confirmed: boolean; savedAt: Date; components: number } }) | null;
  requires: Acknowledgement[];
  /** Why it can no longer be applied. */
  blocked: { code: 'SNAPSHOT_CHANGED' | 'GROUPING_CHANGED'; message: string } | null;
}
