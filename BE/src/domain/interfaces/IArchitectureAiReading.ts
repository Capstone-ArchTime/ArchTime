/** An AI model's reading of a snapshot's architectural pattern: a product hint, never a research result. */
export interface ArchitectureAiReading {
  snapshotId: string;
  language: string;
  model: unknown;
  systems: unknown[];
  attempts: number;
  usage: unknown;
  latencyMs: number;
  createdAt: Date;
}

export interface IArchitectureAiReading {
  /** The stored reading of a snapshot (default: the latest), or null when nobody has asked yet. */
  get(projectId: string, snapshotId?: string): Promise<ArchitectureAiReading | null>;
  /** Asks the model, checks the answer against the code and stores it. */
  read(projectId: string, userId: string, input: { snapshotId?: string; modelId?: string; language?: "en" | "vi"; signal?: AbortSignal }): Promise<ArchitectureAiReading | null>;
}
