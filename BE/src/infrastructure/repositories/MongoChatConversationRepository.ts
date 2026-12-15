import type { IChatMessage } from "../../domain/entities/ChatConversation.js";
import type { ChatConversationRow, IChatConversationRepository } from "../../domain/interfaces/IChatConversationRepository.js";
import { ChatConversationModel } from "../database/models/ChatConversationModel.js";

type Row = { _id: unknown; title: string; messageCount?: number; createdAt: Date; updatedAt: Date; messages?: IChatMessage[] };
const rowOf = ({ _id, ...rest }: Row): ChatConversationRow => ({ ...rest, id: String(_id) });

export class MongoChatConversationRepository implements IChatConversationRepository {
  async messageCount(conversationId: string, projectId: string, userId: string): Promise<number | null> {
    const row = await ChatConversationModel.findOne({ _id: conversationId, projectId, userId }).select("messageCount").lean<{ messageCount?: number } | null>();
    return row ? row.messageCount ?? 0 : null;
  }

  async append(conversationId: string, projectId: string, userId: string, messages: IChatMessage[], maxMessages: number): Promise<{ id: string; title: string } | null> {
    const row = await ChatConversationModel.findOneAndUpdate(
      { _id: conversationId, projectId, userId, messageCount: { $lte: maxMessages - messages.length } },
      { $push: { messages: { $each: messages } }, $inc: { messageCount: messages.length } },
      { new: true },
    ).select("title").lean<{ _id: unknown; title: string } | null>();
    return row ? { id: String(row._id), title: row.title } : null;
  }

  async create(conversation: { projectId: string; userId: string; title: string; messages: IChatMessage[] }): Promise<{ id: string; title: string }> {
    const created = await ChatConversationModel.create({ ...conversation, messageCount: conversation.messages.length });
    return { id: String(created._id), title: created.title };
  }

  async list(projectId: string, userId: string, limit: number): Promise<ChatConversationRow[]> {
    const rows = await ChatConversationModel.find({ projectId, userId }).sort({ updatedAt: -1 }).limit(limit)
      .select("title messageCount createdAt updatedAt").lean<Row[]>();
    return rows.map(rowOf);
  }

  async find(conversationId: string, projectId: string, userId: string): Promise<ChatConversationRow | null> {
    const row = await ChatConversationModel.findOne({ _id: conversationId, projectId, userId }).lean<Row | null>();
    return row ? rowOf(row) : null;
  }

  async delete(conversationId: string, projectId: string, userId: string): Promise<boolean> {
    const result = await ChatConversationModel.deleteOne({ _id: conversationId, projectId, userId });
    return result.deletedCount !== 0;
  }
}
