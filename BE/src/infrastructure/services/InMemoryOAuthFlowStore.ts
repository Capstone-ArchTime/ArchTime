import { randomBytes } from "node:crypto";
import type { IOAuthFlowStore, OAuthFlowKind } from "../../domain/interfaces/IOAuthFlowStore.js";

/** The same store held in this process. For tests only: a restart or a second instance loses it (the app uses MongoOAuthFlowStore). */
export class InMemoryOAuthFlowStore implements IOAuthFlowStore {
  private readonly records = new Map<string, { kind: OAuthFlowKind; proof?: string; data: object; expires: number }>();

  async put<T extends object>(kind: OAuthFlowKind, data: T, { ttlMs, proof }: { ttlMs: number; proof?: string }): Promise<string | null> {
    const token = randomBytes(32).toString("base64url");
    this.records.set(token, { kind, proof, data, expires: Date.now() + ttlMs });
    return token;
  }

  async take<T extends object>(kind: OAuthFlowKind, token: string, proof?: string): Promise<T | null> {
    const found = this.records.get(token);
    if (!found || found.kind !== kind || found.proof !== proof || found.expires <= Date.now()) return null;
    this.records.delete(token);
    return found.data as T;
  }
}
