import type { ChatEvidence } from './chat-answer';
import { readFocus } from './ask-ai.ts';
import type { AskFocus } from './ask-ai.ts';
import { hx } from './helper-messages.ts';
import { formatDate } from '../i18n/format.ts';
import { readAnswerDocument, readDocumentSources } from './document-sources.ts';
import type { AnswerDocument, DocumentSource } from './document-sources.ts';

export interface ChatModelNote { name: string; host: string; external: boolean }

/** What the server's FACT / citation check changed in an answer (BE/src/domain/mentor/claimLabels.ts). */
export interface LabelCheck {
  downgraded: number; removedCitations: string[];
  /** FACTs kept because the sentence that leads their list cites the commit; points without any label. Newer servers only. */
  inherited?: number; unlabelled?: number;
  /** FACTs lowered because their counts or date are not those of the commit they cite. */
  mismatched?: number;
  /** Claims about the whole history, whatever their label: none of them keeps FACT. */
  general?: number;
  /** FACTs lowered because they give a reason in the model's own words; statements the server could label FACT itself. */
  reasons?: number; verified?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  evidence?: ChatEvidence | null;
  labelCheck?: LabelCheck | null;
  /** The documents behind the answer; absent from older ones. */
  documentSources?: DocumentSource[];
  /** Which document the answer was read from, or that the whole learning path was searched. */
  document?: AnswerDocument;
  isError?: boolean;
  /** Asking the same question again may work: when (ms since 1970), or 0 for at once. */
  retryAt?: number;
  /** The answer arrived but could not be written to the saved history. */
  unsaved?: boolean;
  /** Shown in place of the question sent (a quick explanation sends its brevity rule too). */
  shown?: string;
  /** What the question was asked about, and the snapshot the page showed then. */
  focus?: AskFocus;
  snapshotId?: string;
}

/** One row of the saved-chats list. */
export interface ConversationSummary { id: string; title: string; messageCount: number; createdAt: string; updatedAt: string }

/** A message as the server stores it. */
export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  evidence?: ChatEvidence | null;
  model?: ChatModelNote | null;
  labelCheck?: unknown;
  documentSources?: unknown;
  document?: unknown;
  /** Newer servers keep these with a question; older ones leave them out. */
  focus?: unknown;
  snapshotId?: unknown;
  createdAt: string;
}

/** The check as the server sent it, or null when there is none or it is malformed. */
export function readLabelCheck(value: unknown): LabelCheck | null {
  const v = value as { downgraded?: unknown; removedCitations?: unknown; inherited?: unknown; unlabelled?: unknown; mismatched?: unknown; general?: unknown; reasons?: unknown; verified?: unknown } | null;
  if (!v || typeof v !== 'object') return null;
  const count = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0);
  const downgraded = count(v.downgraded), inherited = count(v.inherited), unlabelled = count(v.unlabelled), mismatched = count(v.mismatched), general = count(v.general), reasons = count(v.reasons), verified = count(v.verified);
  const removedCitations = Array.isArray(v.removedCitations) ? v.removedCitations.filter((h): h is string => typeof h === 'string') : [];
  return { downgraded, removedCitations, ...(inherited ? { inherited } : {}), ...(unlabelled ? { unlabelled } : {}), ...(mismatched ? { mismatched } : {}), ...(general ? { general } : {}), ...(reasons ? { reasons } : {}), ...(verified ? { verified } : {}) };
}

/**
 * A plain note under an answer when the check changed it or left something to know about its labels, so the reader knows a
 * label was lowered or a citation dropped on purpose; null when there is nothing to say.
 */
export function labelCheckNote(check: LabelCheck | null | undefined): string | null {
  if (!check || (!check.downgraded && !check.removedCitations.length && !check.inherited && !check.unlabelled && !check.mismatched && !check.general && !check.reasons && !check.verified)) return null;
  const parts: string[] = [];
  if (check.downgraded) parts.push(hx('downgraded', { count: check.downgraded }));
  if (check.mismatched) parts.push(hx('mismatched', { count: check.mismatched }));
  if (check.general) parts.push(hx('general', { count: check.general }));
  if (check.reasons) parts.push(hx('reasons', { count: check.reasons }));
  if (check.removedCitations.length) {
    parts.push(hx('removed', { count: check.removedCitations.length, list: check.removedCitations.join(', ') }));
  }
  if (check.inherited) parts.push(hx('inherited', { count: check.inherited }));
  if (check.verified) parts.push(hx('verified', { count: check.verified }));
  if (check.unlabelled) parts.push(hx('unlabelled', { count: check.unlabelled }));
  return hx('checked', { parts: parts.join('; ') });
}

const isStored = (value: unknown): value is StoredMessage => {
  const message = value as Partial<StoredMessage> | null;
  return (message?.role === 'user' || message?.role === 'assistant') && typeof message.content === 'string';
};

const when = (iso: string): Date => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? new Date() : date;
};

/** Turns a saved conversation back into messages the chat can show; anything malformed is skipped, not shown broken. */
export function fromStored(messages: readonly unknown[], nextId: (prefix: string) => string): ChatMessage[] {
  return nameDocuments(messages.filter(isStored).map(message => {
    const focus = readFocus(message.focus);
    const documentSources = message.role === 'assistant' ? readDocumentSources(message.documentSources) : [];
    const document = message.role === 'assistant' ? readAnswerDocument(message.document) : null;
    return {
      id: nextId(message.role),
      role: message.role,
      content: message.content,
      timestamp: when(message.createdAt),
      evidence: message.role === 'assistant' ? message.evidence ?? null : null,
      ...(message.role === 'assistant' && message.labelCheck ? { labelCheck: readLabelCheck(message.labelCheck) } : {}),
      ...(documentSources.length ? { documentSources } : {}), ...(document ? { document } : {}),
      ...(focus ? { focus } : {}),
      ...(typeof message.snapshotId === 'string' && message.snapshotId ? { snapshotId: message.snapshotId } : {}),
    };
  }));
}

/** A question about a learning step carries the document its answer was read from, under the name the server gives it. */
export function nameDocuments(messages: readonly ChatMessage[]): ChatMessage[] {
  return messages.map((message, i) => {
    const read = messages[i + 1]?.document, focus = message.focus;
    if (message.role !== 'user' || focus?.kind !== 'learning' || !read || focus.fileId && focus.fileId !== read.fileId) return message;
    return { ...message, focus: { ...focus, fileId: read.fileId, name: read.name || focus.name } };
  });
}

const aboutDocument = (messages: readonly ChatMessage[], i: number): boolean => {
  const { role, focus } = messages[i], answer = messages[i + 1];
  return role === 'user' && focus?.kind === 'learning' && (!!focus.fileId || !!answer?.document || !!answer?.documentSources?.length);
};
/** The document the last question was about: the next one goes on with it. Null when that question was about something else. */
export function lastDocument(messages: readonly ChatMessage[]): AskFocus | null {
  const last = messages.findLastIndex(t => t.role === 'user');
  return last >= 0 && aboutDocument(messages, last) ? messages[last].focus! : null;
}
/** Whether any question of the conversation was about a document. */
export const hasDocument = (messages: readonly ChatMessage[]): boolean => messages.some((_, i) => aboutDocument(messages, i));

/** The model that gave the last answer of a saved conversation, for the footer note. */
export function lastModel(messages: readonly unknown[]): ChatModelNote | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i] as Partial<StoredMessage> | null;
    if (message?.role === 'assistant' && message.model) return message.model;
  }
  return null;
}

/** "Today 14:05" for chats from today, the date and time for older ones. */
export function describeWhen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === now.toDateString() ? hx('today', { time }) : `${formatDate(date)} ${time}`;
}
