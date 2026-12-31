import mongoose, { Schema } from "mongoose";

/**
 * A one-time step of the GitHub flow (see MongoOAuthFlowStore). Only the hash of its token is kept, and `data` is
 * encrypted with a key made from that token, so a copy of the database opens no sign-in.
 */
export interface IOAuthFlowDocument {
  kind: string;
  tokenHash: string;
  /** Hash of what the taker must also show; empty when the token is enough. */
  proofHash: string;
  data: string;
  expiresAt: Date;
}

const OAuthFlowSchema = new Schema<IOAuthFlowDocument>({
  kind: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true },
  proofHash: { type: String, default: "" },
  data: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
// MongoDB removes what is over about once a minute; the store checks the time itself.
OAuthFlowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
OAuthFlowSchema.index({ kind: 1, expiresAt: 1 });

export const OAuthFlowModel = mongoose.model<IOAuthFlowDocument>("OAuthFlow", OAuthFlowSchema);
