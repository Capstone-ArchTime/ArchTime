// The AI mentor's panel: what it is asked about (an element, a learning step, a Jira task, a finding), the questions it
// suggests, and the request it sends to the workspace's mentor (POST /projects/:id/chat, which adds a FOCUS block for the element; see
// BE/src/domain/mentor/focus.ts). Answers and the saved conversations are the same as on the AI Insights page.

import { ApiError, apiRequest } from '../api/client.ts';
import type { ChatEvidence } from './chat-answer.ts';

/** Elements of a snapshot, then records of the workspace: a step of an assigned path, a Jira task, a conformance finding. */
export type AskFocusKind = 'component' | 'file' | 'dependency' | 'learning' | 'jira' | 'finding';
const ELEMENT_KINDS: readonly string[] = ['component', 'file', 'dependency'];
const RECORD_KINDS: readonly string[] = ['learning', 'jira', 'finding'];
export const isElementFocus = (focus: { kind: AskFocusKind }) => ELEMENT_KINDS.includes(focus.kind);
export interface AskFocusPart { id: string; name: string; files?: string[] }
/** What the person was looking at when they asked; the server describes it from the snapshot, or from the record's id. */
export interface AskFocus extends AskFocusPart {
  kind: AskFocusKind; to?: AskFocusPart; snapshotId?: string;
  /** The assigned path a learning step belongs to. */
  pathId?: string;
  /** The uploaded document the question is about. The server finds its step, so `id` may then be empty. */
  fileId?: string;
  /** The person asked for every document of the learning path; without it only that one is read. */
  scope?: 'path';
}

/** An open document as a focus: the same one from the reader, from its step and from an answer's source. */
export const documentFocus = (document: { fileId: string; name: string; stepId?: string }, pathId: string): AskFocus =>
  ({ kind: 'learning', id: document.stepId ?? '', name: document.name, pathId, fileId: document.fileId });

/** Whether two focuses are about the same thing. */
export const sameFocus = (a: AskFocus | null | undefined, b: AskFocus | null | undefined): boolean =>
  (!a || !b ? !a && !b : a.fileId || b.fileId ? a.fileId === b.fileId : a.kind === b.kind && a.id === b.id && a.to?.id === b.to?.id);

/** As the server accepts them (FOCUS_LIMITS in BE/src/domain/mentor/focus.ts). */
export const FOCUS_FILE_LIMIT = 400;
export const ASK_TIMEOUT_MS = 120_000;

/** The last segment of a path, for a short label. */
const base = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** The words on the focus chip: a component's name, a file's name, "A → B", a task's key, or a record's title. */
export function focusLabel(focus: AskFocus): string {
  if (focus.kind === 'dependency') return `${focus.name} → ${focus.to?.name ?? ''}`;
  if (focus.kind === 'jira') return focus.id;
  return focus.kind === 'file' ? base(focus.name || focus.id) : focus.name || focus.id;
}

type Language = 'en' | 'vi';
const SUGGESTIONS: Record<AskFocusKind | 'workspace' | 'document', Record<Language, string[]>> = {
  workspace: {
    en: ['Explain this architecture to someone new to the project.', 'Which parts should I read first, and why?', 'What changed most in the architecture recently?'],
    vi: ['Giải thích kiến trúc này cho người mới vào dự án.', 'Nên đọc phần nào trước, vì sao?', 'Gần đây kiến trúc thay đổi nhiều nhất ở đâu?'],
  },
  component: {
    en: ['What does {name} do?', 'Who uses {name}, and what does it depend on?', 'What would changing {name} affect?', 'How has {name} changed recently?'],
    vi: ['{name} làm gì?', 'Ai dùng {name}, và nó phụ thuộc vào gì?', 'Sửa {name} thì ảnh hưởng tới đâu?', 'Gần đây {name} thay đổi thế nào?'],
  },
  file: {
    en: ['Explain {name}.', 'Which part of the architecture does {name} belong to?', 'What would changing {name} affect?'],
    vi: ['Giải thích {name}.', '{name} thuộc phần nào của kiến trúc?', 'Sửa {name} thì ảnh hưởng tới đâu?'],
  },
  dependency: {
    en: ['Why does {name} depend on {to}?', 'Which files make {name} depend on {to}?', 'Is this dependency expected in this architecture?'],
    vi: ['Vì sao {name} phụ thuộc vào {to}?', 'Những file nào làm {name} phụ thuộc vào {to}?', 'Phụ thuộc này có hợp với kiến trúc không?'],
  },
  learning: {
    en: ['What should I take away from this step?', 'How does this step relate to the rest of the architecture?', 'Give me a hint, not the answer.'],
    vi: ['Cần nắm được gì từ bước này?', 'Bước này liên quan thế nào tới phần còn lại của kiến trúc?', 'Cho tôi một gợi ý, đừng cho đáp án.'],
  },
  document: {
    en: ['What are the main points of {name}?', 'What should I remember after reading {name}?', 'Compare {name} with the other documents of this learning path.'],
    vi: ['Các ý chính của {name} là gì?', 'Cần nhớ gì sau khi đọc {name}?', 'So sánh {name} với các tài liệu khác trong lộ trình này.'],
  },
  jira: {
    en: ['What did the commits of {name} change in the architecture?', 'Which components does {name} touch?', 'What should I check before continuing {name}?'],
    vi: ['Các commit của {name} đã thay đổi gì trong kiến trúc?', '{name} động tới những thành phần nào?', 'Cần kiểm tra gì trước khi làm tiếp {name}?'],
  },
  finding: {
    en: ['Why is this a problem for the architecture?', 'What is the smallest change that would resolve it?', 'What could that change affect?'],
    vi: ['Vì sao đây là vấn đề với kiến trúc?', 'Thay đổi nhỏ nhất để xử lý nó là gì?', 'Thay đổi đó có thể ảnh hưởng tới đâu?'],
  },
};

/** What the panel sits beside: a tab of the workspace, or another of its pages. */
export type AskView = 'start' | 'containers' | 'components' | 'screens' | 'flows' | 'dependencies' | 'compare' | 'tasks' | 'findings';

const VIEW_NAME: Record<AskView, Record<Language, string>> = {
  start: { en: 'this architecture', vi: 'kiến trúc này' },
  containers: { en: 'the Containers (C2) view', vi: 'góc nhìn Container (C2)' },
  components: { en: 'the Components (C3) view', vi: 'góc nhìn Thành phần (C3)' },
  screens: { en: 'the Screens view', vi: 'góc nhìn Màn hình' },
  flows: { en: 'the Feature Flow view', vi: 'góc nhìn Luồng chức năng' },
  dependencies: { en: 'the Dependencies map', vi: 'bản đồ Phụ thuộc' },
  compare: { en: 'the recent changes', vi: 'các thay đổi gần đây' },
  tasks: { en: 'the Jira tasks', vi: 'các task Jira' },
  findings: { en: 'the conformance findings', vi: 'các phát hiện về tuân thủ kiến trúc' },
};
const VIEW_ASK: Record<AskView, Record<Language, string>> = {
  start: { en: 'the main parts and what to read first', vi: 'các phần chính và nên đọc gì trước' },
  containers: { en: 'the applications, data stores and external systems, and how they talk', vi: 'các ứng dụng, kho dữ liệu, hệ thống ngoài và cách chúng nói chuyện với nhau' },
  components: { en: 'the main components and which ones the others depend on', vi: 'các thành phần chính và thành phần nào được các phần khác dựa vào' },
  screens: { en: 'the main screens and which backend calls they make', vi: 'các màn hình chính và lời gọi backend của chúng' },
  flows: { en: 'how a request goes from its endpoint through handler, use case, service and data, with one example', vi: 'một request đi từ endpoint qua handler, use case, service tới dữ liệu thế nào, kèm một ví dụ' },
  dependencies: { en: 'the main groups and the heaviest dependencies between them', vi: 'các nhóm chính và những phụ thuộc nặng nhất giữa chúng' },
  compare: { en: 'what changed in the architecture and which commits did it', vi: 'kiến trúc đã thay đổi gì và commit nào làm việc đó' },
  tasks: { en: 'what the linked commits changed in the architecture', vi: 'các commit được liên kết đã thay đổi gì trong kiến trúc' },
  findings: { en: 'which rules are broken, and where', vi: 'quy tắc nào bị vi phạm, và ở đâu' },
};
const BRIEF: Record<Language, string> = {
  en: 'Answer in at most 4 short bullet points, under 80 words.',
  vi: 'Trả lời tối đa 4 gạch đầu dòng ngắn, dưới 80 từ.',
};

/** What the "Quick explain" button names: the element in focus, else the tab. */
export function quickExplainLabel(view: AskView, focus: AskFocus | null, language: Language): string {
  return focus ? focusLabel(focus) : VIEW_NAME[view][language];
}

/** The question "Quick explain" sends: short by request, about the element in focus or else the tab being looked at. */
export function quickExplain(view: AskView, focus: AskFocus | null, language: Language): string {
  if (focus) {
    const name = focusLabel(focus);
    const what = focus.kind === 'dependency'
      ? (language === 'vi' ? `Giải thích nhanh vì sao có phụ thuộc ${name}.` : `Quickly explain why ${name} exists.`)
      : focus.fileId
      ? (language === 'vi' ? `Tóm tắt nhanh tài liệu "${name}": nói về gì và các ý chính.` : `Quickly sum up the document "${name}": what it is about and its main points.`)
      : focus.kind === 'learning'
      ? (language === 'vi' ? `Tóm tắt nhanh bước học "${name}": cần hiểu điều gì. Nếu là câu hỏi, chỉ gợi ý, không nêu đáp án.` : `Quickly sum up the learning step "${name}": what to understand. If it is a question, give a hint, not the answer.`)
      : focus.kind === 'jira'
      ? (language === 'vi' ? `Giải thích nhanh task ${name}: các commit của nó đã thay đổi gì trong kiến trúc.` : `Quickly explain task ${name}: what its commits changed in the architecture.`)
      : focus.kind === 'finding'
      ? (language === 'vi' ? `Giải thích nhanh phát hiện "${name}": vì sao bị báo và nên xử lý từ đâu.` : `Quickly explain the finding "${name}": why it was raised and where to start fixing it.`)
      : (language === 'vi' ? `Giải thích nhanh ${name}: nó làm gì, dùng gì, ai dùng nó.` : `Quickly explain ${name}: what it does, what it uses, what uses it.`);
    return `${what} ${BRIEF[language]}`;
  }
  const what = language === 'vi'
    ? `Giải thích nhanh ${VIEW_NAME[view].vi}: ${VIEW_ASK[view].vi}.`
    : `Quickly explain ${VIEW_NAME[view].en}: ${VIEW_ASK[view].en}.`;
  return `${what} ${BRIEF[language]}`;
}

/** The questions the dock offers for the element in focus, or for the workspace as a whole. */
export function suggestedQuestions(focus: AskFocus | null, language: Language): string[] {
  const list = SUGGESTIONS[focus?.fileId ? 'document' : focus?.kind ?? 'workspace'][language];
  if (!focus) return list;
  const name = focus.kind === 'dependency' ? focus.name || focus.id : focusLabel(focus);
  return list.map(q => q.replaceAll('{name}', name).replaceAll('{to}', focus.to?.name ?? ''));
}

/** The focus as the server reads it: files capped, empty parts left out. */
export function focusPayload(focus: AskFocus): Record<string, unknown> {
  // A record is looked up by the server from its id: besides its name, nothing the page knows about it is sent.
  if (!isElementFocus(focus)) {
    const learning = focus.kind === 'learning';
    return {
      kind: focus.kind, ...(focus.id || !focus.fileId ? { id: focus.id } : {}), ...(focus.name ? { name: focus.name } : {}),
      ...(learning && focus.pathId ? { pathId: focus.pathId } : {}), ...(learning && focus.fileId ? { fileId: focus.fileId } : {}), ...(learning && focus.fileId && focus.scope ? { scope: focus.scope } : {}),
    };
  }
  const part = (p: AskFocusPart) => ({ id: p.id, name: p.name, ...(p.files?.length ? { files: p.files.slice(0, FOCUS_FILE_LIMIT) } : {}) });
  return {
    kind: focus.kind, ...part(focus),
    ...(focus.kind === 'dependency' && focus.to ? { to: part(focus.to) } : {}),
    ...(focus.snapshotId ? { snapshotId: focus.snapshotId } : {}),
  };
}

/** The focus of a saved message; null when there is none, or none this page knows. */
export function readFocus(value: unknown): AskFocus | null {
  const v = value as Partial<AskFocus> | null;
  if (!v || typeof v !== 'object' || typeof v.kind !== 'string') return null;
  const fileId = v.kind === 'learning' && typeof v.fileId === 'string' && v.fileId ? v.fileId : undefined, id = typeof v.id === 'string' ? v.id : fileId ? '' : null;
  if (id === null) return null;
  if (!ELEMENT_KINDS.includes(v.kind) && !RECORD_KINDS.includes(v.kind)) return null;
  const to = v.to && typeof v.to.id === 'string' ? { id: v.to.id, name: typeof v.to.name === 'string' ? v.to.name : v.to.id } : null;
  return {
    kind: v.kind, id, name: typeof v.name === 'string' ? v.name : id, ...(to ? { to } : {}),
    ...(typeof v.snapshotId === 'string' ? { snapshotId: v.snapshotId } : {}), ...(typeof v.pathId === 'string' ? { pathId: v.pathId } : {}), ...(fileId ? { fileId } : {}), ...(fileId && v.scope === 'path' ? { scope: 'path' as const } : {}),
  };
}

export interface AskTurn { role: 'user' | 'assistant'; content: string }
export interface AskAnswer {
  answer: string;
  evidence: ChatEvidence | null;
  model: { name: string; host: string; external: boolean };
  labelCheck?: unknown;
  /** Newer servers name the documents behind the answer; read with readDocumentSources. */
  documentSources?: unknown;
  /** And which document was read, or that the whole path was; read with readAnswerDocument. */
  document?: unknown;
  conversation: { id: string; title: string } | null;
}

/**
 * The body of one question: the conversation so far, where it is saved, the snapshot on the page and what is in focus.
 * `leavesDocument`: the conversation was about a document and this question is not. Without a word about it the server goes
 * on with that document, so it is told.
 */
export function askBody(turns: readonly AskTurn[], conversationId: string | null, focus: AskFocus | null, snapshotId?: string, leavesDocument = false) {
  return { messages: turns, ...(conversationId ? { conversationId } : {}), ...(snapshotId ? { snapshotId } : {}), ...(focus ? { focus: focusPayload(focus) } : leavesDocument ? { focus: null } : {}) };
}

export async function askMentor(projectId: string, body: ReturnType<typeof askBody>, signal?: AbortSignal): Promise<AskAnswer> {
  const res = await apiRequest<{ data: AskAnswer }>(`/projects/${encodeURIComponent(projectId)}/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  }, ASK_TIMEOUT_MS);
  return res.data;
}

/** Whether the account may ask here: 'no' when the server says so, or does not show it the workspace; 'error' when the server could not be asked. */
export type MentorAccess = 'loading' | 'yes' | 'no' | 'error';
export async function fetchMentorAccess(projectId: string, signal?: AbortSignal): Promise<'yes' | 'no' | 'error'> {
  try {
    const res = await apiRequest<{ data?: { canChat?: unknown } }>(`/projects/${encodeURIComponent(projectId)}/chat/capabilities`, { signal });
    return res.data?.canChat === true ? 'yes' : 'no';
  } catch (error) {
    return error instanceof ApiError && [401, 403, 404].includes(error.status) ? 'no' : 'error';
  }
}

/** Ctrl+J (Cmd+J on a Mac) opens and closes the panel. */
export function isDockShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j';
}

type ViewLike = { components: readonly { id: string; name: string }[]; classes: readonly { componentId: string; path: string }[] };
/** The files of a component on the map, once each (a class view lists a file once per class). */
const filesOf = (view: ViewLike, componentId: string) => [...new Set(view.classes.filter(c => c.componentId === componentId).map(c => c.path))];

/** A component of the map as a focus, with its files (the server prefers its own grouping when it knows the id). */
export function componentFocus(view: ViewLike, componentId: string): AskFocus | null {
  const component = view.components.find(c => c.id === componentId);
  return component ? { kind: 'component', id: component.id, name: component.name, files: filesOf(view, component.id) } : null;
}

/** The arrow from one component to another as a focus. */
export function dependencyFocus(view: ViewLike, source: string, target: string): AskFocus | null {
  const from = componentFocus(view, source);
  const to = componentFocus(view, target);
  return from && to ? { ...from, kind: 'dependency', to: { id: to.id, name: to.name, files: to.files } } : null;
}

/** A source file as a focus. */
export const fileFocus = (path: string): AskFocus => ({ kind: 'file', id: path, name: path });
