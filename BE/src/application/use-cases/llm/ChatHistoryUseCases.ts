import type { AnsweredDocument, DocumentSource, IChatMessage } from "../../../domain/entities/ChatConversation.js";
import type { ChatConversationRow, IChatConversationRepository } from "../../../domain/interfaces/IChatConversationRepository.js";
import { BadRequestError, NotFoundError } from "../../../shared/errors/AppError.js";
import type { ChatCitations } from "./ProjectChatContext.js";
import type { ChatFocus } from "../../../domain/mentor/focus.js";
import { anonymous, contributorNames, withoutEmails } from "../../../domain/mentor/contributors.js";
import { DOCUMENT_REF } from "../../../domain/mentor/documentFollowUp.js";
import type { LabelCheck } from "../../../domain/mentor/claimLabels.js";

/** One exchange is two messages; a conversation stops growing here so a single document stays small. */
export const MAX_STORED_MESSAGES = 100;
const TITLE_CHARS = 80;
const LIST_LIMIT = 50;
const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** The first question, on one line, is what the history list shows. */
export function conversationTitle(firstQuestion: string): string {
  const flat = firstQuestion.replace(/\s+/g, " ").trim();
  if (!flat) return "Untitled chat";
  return flat.length > TITLE_CHARS ? `${flat.slice(0, TITLE_CHARS - 1)}…` : flat;
}

/** The conversation a browser asked to continue, or null when it is starting a new one. */
export function parseConversationId(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !OBJECT_ID.test(value)) throw new BadRequestError("conversationId is not valid.");
  // One spelling everywhere (ObjectIds are stored lower-case), so the same conversation is never two different strings.
  return value.toLowerCase();
}

export interface SavedAnswer {
  content: string;
  evidence: ChatCitations | null;
  model: { name: string; host: string; external: boolean };
  usage: { inputTokens: number; outputTokens: number } | null;
  /** What the FACT / citation check changed, kept with the answer as its record. */
  labelCheck?: LabelCheck;
  documentSources?: DocumentSource[];
  document?: AnsweredDocument;
}

export interface ConversationSummary { id: string; title: string; messageCount: number; createdAt: Date; updatedAt: Date }
export interface ConversationDetail extends ConversationSummary {
  messages: { role: "user" | "assistant"; content: string; evidence: ChatCitations | null; model: IChatMessage["model"] | null; createdAt: Date; labelCheck?: IChatMessage["labelCheck"]; documentSources?: DocumentSource[]; document?: AnsweredDocument; focus?: ChatFocus; snapshotId?: string }[];
}

const summaryOf = (row: ChatConversationRow): ConversationSummary => ({
  id: row.id, title: row.title, messageCount: row.messageCount ?? row.messages?.length ?? 0, createdAt: row.createdAt, updatedAt: row.updatedAt,
});

/**
 * Saved Project Chat conversations. Every query is scoped to the project and to the user who had the conversation,
 * so nobody reads or deletes another person's chat, whatever id they send.
 */
export class ChatHistoryUseCases {
  constructor(private readonly conversations: IChatConversationRepository) {}

  /** Checked before the model is asked, so a wrong id or a full conversation costs nothing. */
  async assertCanAppend(conversationId: string, projectId: string, userId: string): Promise<void> {
    const count = await this.conversations.messageCount(conversationId, projectId, userId);
    if (count === null) throw new NotFoundError("Conversation not found.");
    if (count + 2 > MAX_STORED_MESSAGES) throw new BadRequestError("This conversation is full. Start a new chat to keep asking.");
  }

  /** Adds one question and its answer, creating the conversation when there is none yet. */
  async append(input: { conversationId: string | null; projectId: string; userId: string; question: string; askedAt: Date; answer: SavedAnswer; focus?: ChatFocus | null; snapshotId?: string | null }): Promise<{ id: string; title: string }> {
    const entries = [
      {
        role: "user", content: input.question, createdAt: input.askedAt,
        ...(input.focus ? { focus: input.focus } : {}), ...(input.snapshotId ? { snapshotId: input.snapshotId } : {}),
      },
      {
        role: "assistant", content: input.answer.content, evidence: input.answer.evidence, createdAt: new Date(),
        model: input.answer.model, ...(input.answer.usage ? { usage: input.answer.usage } : {}),
        ...(input.answer.labelCheck ? { labelCheck: input.answer.labelCheck } : {}),
        ...(input.answer.documentSources?.length ? { documentSources: input.answer.documentSources } : {}),
        ...(input.answer.document ? { document: input.answer.document } : {}),
      },
    ] as IChatMessage[];

    if (input.conversationId) {
      const row = await this.conversations.append(input.conversationId, input.projectId, input.userId, entries, MAX_STORED_MESSAGES);
      if (!row) throw new NotFoundError("Conversation not found.");
      return row;
    }
    return this.conversations.create({
      projectId: input.projectId, userId: input.userId, title: conversationTitle(input.question), messages: entries,
    });
  }

  async list(projectId: string, userId: string): Promise<ConversationSummary[]> {
    return (await this.conversations.list(projectId, userId, LIST_LIMIT)).map(summaryOf);
  }

  async get(projectId: string, userId: string, conversationId: string): Promise<ConversationDetail> {
    if (!OBJECT_ID.test(conversationId)) throw new NotFoundError("Conversation not found.");
    const row = await this.conversations.find(conversationId, projectId, userId);
    if (!row) throw new NotFoundError("Conversation not found.");
    const name = contributorNames(projectId);
    return {
      ...summaryOf(row),
      messages: (row.messages ?? []).map(m => ({
        // Answers saved before authors had codes still hold addresses. A document's own words stay as they are.
        role: m.role, content: m.role === "assistant" && !m.content.includes(DOCUMENT_REF) ? withoutEmails(m.content, name) : m.content,
        evidence: m.evidence ? { ...m.evidence, items: (m.evidence.items ?? []).map(i => anonymous(i, name)) } : null, model: m.model ?? null, createdAt: m.createdAt,
        ...(m.labelCheck ? { labelCheck: m.labelCheck } : {}),
        ...(m.documentSources?.length ? { documentSources: m.documentSources } : {}),
        ...(m.document ? { document: m.document } : {}),
        ...(m.focus ? { focus: m.focus } : {}), ...(m.snapshotId ? { snapshotId: m.snapshotId } : {}),
      })),
    };
  }

  async remove(projectId: string, userId: string, conversationId: string): Promise<void> {
    if (!OBJECT_ID.test(conversationId)) throw new NotFoundError("Conversation not found.");
    if (!(await this.conversations.delete(conversationId, projectId, userId))) throw new NotFoundError("Conversation not found.");
  }
}
