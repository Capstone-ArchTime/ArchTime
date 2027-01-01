import mongoose, { type Model, Schema } from "mongoose";

import type { IChatConversation, IChatMessage } from "../../../domain/entities/ChatConversation.js";

export type { IChatConversation, IChatMessage };

const MessageSchema = new Schema<IChatMessage>(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    evidence: { type: Schema.Types.Mixed, default: null },
    model: { type: new Schema({ name: String, host: String, external: Boolean }, { _id: false }), default: undefined },
    usage: { type: new Schema({ inputTokens: Number, outputTokens: Number }, { _id: false }), default: undefined },
    labelCheck: { type: Schema.Types.Mixed, default: undefined },
    documentSources: { type: Schema.Types.Mixed, default: undefined },
    document: { type: Schema.Types.Mixed, default: undefined },
    focus: { type: Schema.Types.Mixed, default: undefined },
    snapshotId: { type: String, default: undefined },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const ChatConversationSchema = new Schema<IChatConversation>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    userId: { type: String, required: true, ref: "User" },
    title: { type: String, required: true, trim: true },
    messages: { type: [MessageSchema], default: [] },
    messageCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// "My conversations about this project, newest first" is the only list the pages ask for.
ChatConversationSchema.index({ projectId: 1, userId: 1, updatedAt: -1 });

export const ChatConversationModel: Model<IChatConversation> = mongoose.model<IChatConversation>(
  "ChatConversation",
  ChatConversationSchema,
);
