// The AI mentor's conversations, kept above the pages so that moving between them (or to the full-screen AI Insights)
// neither loses nor repeats one. One session per account and workspace: nothing of one is ever read by another.

import { ApiError, apiRequest } from '../api/client.ts';
import { isAiUnavailable } from '../i18n/index.ts';
import { askBody, askMentor, isElementFocus } from './ask-ai.ts';
import type { AskAnswer, AskFocus } from './ask-ai.ts';
import { fromStored, lastModel, readLabelCheck } from './chat-history.ts';
import type { ChatMessage, ChatModelNote } from './chat-history.ts';
import { readDocumentSources } from './document-sources.ts';

export interface MentorSession {
  messages: ChatMessage[];
  conversationId: string | null;
  /** What is typed and not sent yet. */
  input: string;
  /** An answer is on its way. */
  busy: boolean;
  /** A saved conversation is being read. */
  opening: boolean;
  model: ChatModelNote | null;
  /** Why a saved conversation could not be opened. */
  notice: string;
  /** What the next question is about, and the page (its path) it was chosen on. */
  focus: { value: AskFocus; page: string } | null;
  /** The snapshot the page shows; `off` once the person took it out of the question. */
  snapshot: { id: string; label: string; page: string; off: boolean } | null;
  /** Goes up each time an exchange is saved, so a list of saved chats knows to read itself again. */
  saves: number;
}

export const EMPTY_SESSION: MentorSession = Object.freeze({
  messages: [], conversationId: null, input: '', busy: false, opening: false, model: null, notice: '', focus: null, snapshot: null, saves: 0,
}) as MentorSession;

export interface MentorTransport {
  ask(projectId: string, body: ReturnType<typeof askBody>, signal: AbortSignal): Promise<AskAnswer>;
  load(projectId: string, conversationId: string, signal: AbortSignal): Promise<readonly unknown[]>;
}

const server: MentorTransport = {
  ask: askMentor,
  load: async (projectId, conversationId, signal) => (await apiRequest<{ data: { conversation: { messages: unknown[] } } }>(
    `/projects/${encodeURIComponent(projectId)}/chat/conversations/${encodeURIComponent(conversationId)}`, { signal })).data.conversation.messages,
};

const reason = (error: unknown) => (error instanceof Error ? error.message : '');
/** When the same question may be asked again; undefined when the server refused the question itself (400, 402, 403, 404) or its AI is not set up. */
function retryAt(error: unknown): number | undefined {
  if (!(error instanceof ApiError)) return 0;
  if (error.status !== 429 && error.status < 500 || isAiUnavailable(error)) return undefined;
  return error.retryAfter ? Date.now() + error.retryAfter * 1000 : 0;
}
/** The exchanges the server is told about. A question that got no answer is left out with its error, so turns stay in pairs. */
const answered = (messages: readonly ChatMessage[]) => messages.filter((m, i) => !m.isError && !(m.role === 'user' && messages[i + 1]?.isError));

export function createMentorStore(transport: MentorTransport = server) {
  let account: string | null = null;
  let project = '';
  let counter = 0;
  const sessions = new Map<string, MentorSession>();
  const requests = new Map<string, AbortController>();
  const listeners = new Set<() => void>();
  const tell = () => { for (const listener of listeners) listener(); };
  const nextId = (prefix: string) => `${prefix}-${++counter}`;

  const get = (projectId: string): MentorSession => sessions.get(projectId) ?? EMPTY_SESSION;
  const patch = (projectId: string, change: Partial<MentorSession>) => {
    if (!account || !projectId) return;
    sessions.set(projectId, { ...get(projectId), ...change });
    tell();
  };
  /** Starts a request of this workspace, ending the one before it. */
  const begin = (projectId: string) => {
    requests.get(projectId)?.abort();
    const controller = new AbortController();
    requests.set(projectId, controller);
    return controller;
  };
  const finish = (projectId: string, controller: AbortController) => { if (requests.get(projectId) === controller) requests.delete(projectId); };

  /** Ends what is under way. A question left without its answer goes back to the box, so the conversation stays in pairs. */
  function cancel(projectId: string) {
    requests.get(projectId)?.abort();
    requests.delete(projectId);
    const s = get(projectId), last = s.messages[s.messages.length - 1];
    if (!s.busy && !s.opening) return;
    const unanswered = s.busy && last?.role === 'user' ? last : null;
    patch(projectId, {
      busy: false, opening: false,
      ...(unanswered ? { messages: s.messages.slice(0, -1), input: s.input || (unanswered.shown ? '' : unanswered.content) } : {}),
    });
  }

  async function ask(projectId: string, asked: ChatMessage, change: Partial<MentorSession> = {}): Promise<void> {
    const s = get(projectId);
    const messages = [...s.messages, asked];
    const turns = answered(messages).map(m => ({ role: m.role, content: m.content }));
    patch(projectId, { messages, busy: true, notice: '', ...change });
    const controller = begin(projectId);
    try {
      const res = await transport.ask(projectId, askBody(turns, s.conversationId, asked.focus ?? null, asked.snapshotId), controller.signal);
      if (controller.signal.aborted) return;
      const now = get(projectId), documentSources = readDocumentSources(res.documentSources);
      patch(projectId, {
        busy: false, model: res.model ?? now.model, conversationId: res.conversation?.id ?? now.conversationId, saves: now.saves + (res.conversation ? 1 : 0),
        messages: [...now.messages, {
          id: nextId('assistant'), role: 'assistant', content: res.answer, timestamp: new Date(), evidence: res.evidence,
          labelCheck: readLabelCheck(res.labelCheck), unsaved: !res.conversation,
          ...(documentSources.length ? { documentSources } : {}),
        }],
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      // Empty when there is nothing to say about it: the page then says so in its own words.
      patch(projectId, { busy: false, messages: [...get(projectId).messages, { id: nextId('error'), role: 'assistant', isError: true, timestamp: new Date(), content: reason(error), retryAt: retryAt(error) }] });
    } finally { finish(projectId, controller); }
  }

  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    get,

    /** Whose conversations these are. Another account, or none (signed out), starts with nothing of the one before. */
    setAccount(next: string | null) {
      if (next === account) return;
      for (const controller of requests.values()) controller.abort();
      requests.clear();
      sessions.clear();
      account = next;
      tell();
    },
    account: () => account,

    /**
     * The page now open. Leaving a workspace ends its question; what a question was about goes with the page it was
     * chosen on. The full-screen page is the same conversation, larger, so nothing is dropped on the way there.
     */
    setRoute(projectId: string, path: string, fullScreen = false) {
      if (project && project !== projectId) cancel(project);
      project = projectId;
      for (const [id, s] of sessions) {
        if (fullScreen && id === projectId) continue;
        const focus = s.focus?.page === path ? s.focus : null, snapshot = s.snapshot?.page === path ? s.snapshot : null;
        if (focus !== s.focus || snapshot !== s.snapshot) patch(id, { focus, snapshot });
      }
    },

    /** The snapshot the page shows. An element of another one is no longer what the person is looking at. */
    setSnapshot(projectId: string, page: string, id: string | undefined, label = '') {
      const s = get(projectId), now = s.snapshot;
      if (!id) { if (now) patch(projectId, { snapshot: null, focus: null }); return; }
      if (now && now.id === id && now.page === page) { if (now.label !== label) patch(projectId, { snapshot: { ...now, label } }); return; }
      const stale = !!s.focus && isElementFocus(s.focus.value) && !!s.focus.value.snapshotId && s.focus.value.snapshotId !== id;
      patch(projectId, { snapshot: { id, label, page, off: false }, ...(stale ? { focus: null } : {}) });
    },
    dropSnapshot(projectId: string) {
      const s = get(projectId);
      if (s.snapshot) patch(projectId, { snapshot: { ...s.snapshot, off: true } });
    },

    setFocus(projectId: string, page: string, focus: AskFocus | null) {
      const snapshotId = focus && isElementFocus(focus) ? focus.snapshotId ?? get(projectId).snapshot?.id : undefined;
      patch(projectId, { focus: focus ? { value: { ...focus, ...(snapshotId ? { snapshotId } : {}) }, page } : null });
    },
    setInput(projectId: string, input: string) { patch(projectId, { input }); },

    /** A new conversation; what the page is about stays. */
    reset(projectId: string) {
      requests.get(projectId)?.abort();
      requests.delete(projectId);
      patch(projectId, { messages: [], conversationId: null, input: '', busy: false, opening: false, model: null, notice: '' });
    },
    cancel,

    async send(projectId: string, text: string, shown?: string): Promise<void> {
      const question = text.trim(), s = get(projectId);
      if (!account || !projectId || !question || s.busy || s.opening) return;
      const snapshotId = s.snapshot && !s.snapshot.off ? s.snapshot.id : undefined;
      const kept = s.focus?.value ?? null;
      // Taken out of the question, the snapshot goes with the element too: the server then reads its newest one.
      const focus = kept && s.snapshot?.off ? { ...kept, snapshotId: undefined } : kept;
      const asked: ChatMessage = {
        id: nextId('user'), role: 'user', content: question, timestamp: new Date(),
        ...(shown ? { shown } : {}), ...(focus ? { focus } : {}), ...(snapshotId ? { snapshotId } : {}),
      };
      await ask(projectId, asked, shown ? {} : { input: '' });
    },

    /** Asks the last question again after it failed, about the same thing as then. */
    async retry(projectId: string): Promise<void> {
      const s = get(projectId), failed = s.messages[s.messages.length - 1], asked = s.messages[s.messages.length - 2];
      if (!account || s.busy || s.opening || !failed?.isError || failed.retryAt === undefined || failed.retryAt > Date.now() || asked?.role !== 'user') return;
      patch(projectId, { messages: s.messages.slice(0, -2) });
      await ask(projectId, { ...asked, id: nextId('user'), timestamp: new Date() });
    },

    /** Puts a saved conversation back; asking again continues it. False when it could not be read (the one shown stays). */
    async open(projectId: string, conversationId: string): Promise<boolean> {
      if (!account || !projectId || get(projectId).busy) return false;
      const controller = begin(projectId);
      patch(projectId, { opening: true, notice: '' });
      try {
        const stored = await transport.load(projectId, conversationId, controller.signal);
        if (controller.signal.aborted) return false;
        patch(projectId, { opening: false, conversationId, focus:null, input:'', messages: fromStored(stored, nextId), model: lastModel(stored) });
        return true;
      } catch (error) {
        if (!controller.signal.aborted) patch(projectId, { opening: false, notice: reason(error) || 'error' });
        return false;
      } finally { finish(projectId, controller); }
    },
  };
}

export type MentorStore = ReturnType<typeof createMentorStore>;
export const mentorStore = createMentorStore();
