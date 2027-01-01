/** What a model may read of a project: file names and imports only, or also source code. */
export type AiModelDataAccess = "metadata" | "source";

/** A model the administrator offers to users, as an organization owner sees it when choosing. */
export interface OfferedAiModel {
  id: string;
  displayName: string;
  provider: string;
  model: string;
  /** The host the model is reached at; `external` when that host is outside the server's own network. */
  host: string;
  external: boolean;
  dataAccess: AiModelDataAccess;
}

/** An enabled model with its last health check (see /api/admin/llm-models/:id/test). */
export interface AiModelHealthRow {
  displayName: string;
  provider: string;
  isDefault?: boolean;
  health?: { status?: string; latencyMs?: number } | null;
  /** Nobody entered a price: its use is not counted as AI credit. */
  priceUnset?: boolean;
}

/** The AI models the administrator offers to users (enabled and visible), and what the server can use. */
export interface IAiModelCatalog {
  /** Every offered model, by display name. */
  listOffered(): Promise<OfferedAiModel[]>;
  /** Those of `ids` that are offered now. */
  offeredAmong(ids: string[]): Promise<string[]>;
  /** The system default model, or null when none is set. */
  systemDefaultId(): Promise<string | null>;
  /** Every enabled model, offered to users or not, with its last health check. */
  enabledWithHealth(): Promise<AiModelHealthRow[]>;
  /** The model configured in the server's environment, used when the registry has none. */
  environmentModel(): { enabled: boolean; model: string | null };
}
