import mongoose, { Schema } from "mongoose";
import type { IAgentToken, NewAgentToken } from "../../domain/entities/AgentToken.js";
import type { IAgentTokenRepository } from "../../domain/interfaces/IAgentTokenRepository.js";
import { seal, unseal } from "../llm/secrets.js";

const AgentTokenSchema = new Schema(
  {
    projectId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    prefix: { type: String, required: true },
    createdBy: { type: String, required: true },
    personal: { type: Boolean, default: false },
    taskKeys: { type: [String], default: [] },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: String, default: null },
    lastUsedAt: { type: Date, default: null },
    // The token itself, AES-256-GCM with the key of model API keys (LLM_SECRET_KEY / JWT_SECRET, see llm/secrets.ts),
    // so project managers can see it again. Only secretOf decrypts it; it never leaves this file otherwise.
    secret: { type: new Schema({ ciphertext: String, iv: String, tag: String }, { _id: false }), default: undefined },
  },
  { collection: "agent_tokens" },
);

export const AgentTokenModel = mongoose.models.AgentToken || mongoose.model("AgentToken", AgentTokenSchema);

const toToken = (doc: any): IAgentToken => {
  const { _id, __v, secret, ...rest } = doc;
  return {
    ...rest, id: String(_id), revokedAt: doc.revokedAt ?? null, revokedBy: doc.revokedBy ?? null, lastUsedAt: doc.lastUsedAt ?? null,
    revealable: Boolean(secret?.ciphertext),
  };
};

/** A token that no longer works: revoked, or past its expiry. Only these may be deleted. */
const inactive = (now: Date) => ({ $or: [{ revokedAt: { $ne: null } }, { expiresAt: { $lte: now } }] });

export class MongoAgentTokenRepository implements IAgentTokenRepository {
  async create(token: NewAgentToken, plain?: string): Promise<IAgentToken> {
    let secret: { ciphertext: string; iv: string; tag: string } | undefined;
    if (plain) { const { last4: _last4, ...sealed } = seal(plain); secret = sealed; }
    const doc = await AgentTokenModel.create({ ...token, secret });
    return toToken(doc.toObject());
  }

  async secretOf(projectId: string, tokenId: string): Promise<{ token: IAgentToken; secret: string | null } | null> {
    if (!mongoose.Types.ObjectId.isValid(tokenId)) return null;
    const doc: any = await AgentTokenModel.findOne({ _id: tokenId, projectId }).lean();
    if (!doc) return null;
    let secret: string | null = null;
    try { secret = doc.secret?.ciphertext ? unseal(doc.secret) : null; } catch { secret = null; }
    return { token: toToken(doc), secret };
  }

  async listByProject(projectId: string): Promise<IAgentToken[]> {
    return (await AgentTokenModel.find({ projectId }).sort({ createdAt: -1 }).lean()).map(toToken);
  }

  async findByHash(tokenHash: string): Promise<IAgentToken | null> {
    const doc = await AgentTokenModel.findOne({ tokenHash }).lean();
    return doc ? toToken(doc) : null;
  }

  async revoke(projectId: string, tokenId: string, by: string, at: Date): Promise<IAgentToken | null> {
    if (!mongoose.Types.ObjectId.isValid(tokenId)) return null;
    const doc = await AgentTokenModel.findOneAndUpdate({ _id: tokenId, projectId, revokedAt: null }, { $set: { revokedAt: at, revokedBy: by } }, { new: true }).lean();
    return doc ? toToken(doc) : null;
  }

  async remove(projectId: string, tokenId: string, now: Date): Promise<IAgentToken | null> {
    if (!mongoose.Types.ObjectId.isValid(tokenId)) return null;
    const doc = await AgentTokenModel.findOneAndDelete({ _id: tokenId, projectId, ...inactive(now) }).lean();
    return doc ? toToken(doc) : null;
  }

  async removeInactive(projectId: string, now: Date, createdBy?: string): Promise<number> {
    return (await AgentTokenModel.deleteMany({ projectId, ...(createdBy ? { createdBy } : {}), ...inactive(now) })).deletedCount ?? 0;
  }

  async touch(tokenId: string, at: Date): Promise<void> {
    await AgentTokenModel.updateOne({ _id: tokenId }, { $set: { lastUsedAt: at } });
  }

  async countActive(projectId: string, now: Date, personalOf?: string): Promise<number> {
    const whose = personalOf ? { createdBy: personalOf, personal: true } : { personal: { $ne: true } };
    return AgentTokenModel.countDocuments({ projectId, ...whose, revokedAt: null, expiresAt: { $gt: now } });
  }
}
