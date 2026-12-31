import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import type { IOAuthFlowStore, OAuthFlowKind } from "../../domain/interfaces/IOAuthFlowStore.js";
import { OAuthFlowModel } from "../database/models/OAuthFlowModel.js";

/**
 * Records of each kind that may wait at once: starting a sign-in needs no account, so a flood must not fill the database. The
 * kinds are counted apart, so that starts nobody finishes never stand in the way of who is already back from GitHub or is linking an account.
 */
export const MAX_WAITING_FLOWS: Record<OAuthFlowKind, number> = { state: 5_000, handoff: 2_000, link: 1_000, "link-confirm": 1_000 };

const hash = (text: string) => createHash("sha256").update(text).digest("base64url");
const keyOf = (token: string, kind: string) => Buffer.from(hkdfSync("sha256", token, "archtime-oauth-flow", kind, 32));

function seal(token: string, kind: string, data: object): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", keyOf(token, kind), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
function open<T>(token: string, kind: string, sealed: string): T {
  const raw = Buffer.from(sealed, "base64url"), decipher = createDecipheriv("aes-256-gcm", keyOf(token, kind), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as T;
}

/** The one-time steps of the GitHub flow in MongoDB, shared by every server instance and kept over a restart. */
export class MongoOAuthFlowStore implements IOAuthFlowStore {
  constructor(private readonly now: () => number = Date.now, private readonly max: Record<OAuthFlowKind, number> = MAX_WAITING_FLOWS) {}

  async put<T extends object>(kind: OAuthFlowKind, data: T, { ttlMs, proof }: { ttlMs: number; proof?: string }): Promise<string | null> {
    const now = this.now();
    const max = this.max[kind];
    if (await OAuthFlowModel.countDocuments({ kind, expiresAt: { $gt: new Date(now) } }).limit(max) >= max) return null;
    const token = randomBytes(32).toString("base64url");
    await OAuthFlowModel.create({ kind, tokenHash: hash(token), proofHash: proof ? hash(proof) : "", data: seal(token, kind, data), expiresAt: new Date(now + ttlMs) });
    return token;
  }

  async take<T extends object>(kind: OAuthFlowKind, token: string, proof?: string): Promise<T | null> {
    if (!token) return null;
    // One statement finds and removes it: a second taker, in this process or another, finds nothing.
    const doc = await OAuthFlowModel.findOneAndDelete({
      kind, tokenHash: hash(token), proofHash: proof ? hash(proof) : "", expiresAt: { $gt: new Date(this.now()) },
    }).lean();
    return doc ? open<T>(token, kind, doc.data) : null;
  }
}
