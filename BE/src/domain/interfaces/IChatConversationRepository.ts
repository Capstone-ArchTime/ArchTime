import type { IChatMessage } from "../entities/ChatConversation.js";

/** A stored conversation as listed or read back; `messages` only when it was read whole. */
export interface ChatConversationRow {
  id: string;
  title: string;
  messageCount?: number;
  createdAt: Date;
  updatedAt: Date;
  messages?: IChatMessage[];
}

/** Saved Project Chat conversations. Every call is scoped to the project and to the user who had the conversation. */
export interface IChatConversationRepository {
  /** How many messages the conversation holds; null when it is not this user's conversation in this project. */
  messageCount(conversationId: string, projectId: string, userId: string): Promise<number | null>;
  /**
   * Appends messages while the conversation stays at or under `maxMessages`; null when it is not this user's conversation
   * in this project, or it is full.
   */
  append(conversationId: string, projectId: string, userId: string, messages: IChatMessage[], maxMessages: number): Promise<{ id: string; title: string } | null>;
  create(conversation: { projectId: string; userId: string; title: string; messages: IChatMessage[] }): Promise<{ id: string; title: string }>;
  /** The user's conversations in the project, most recently updated first, without their messages. */
  list(projectId: string, userId: string, limit: number): Promise<ChatConversationRow[]>;
  find(conversationId: string, projectId: string, userId: string): Promise<ChatConversationRow | null>;
  /** False when there was no such conversation of this user in this project. */
  delete(conversationId: string, projectId: string, userId: string): Promise<boolean>;
}
