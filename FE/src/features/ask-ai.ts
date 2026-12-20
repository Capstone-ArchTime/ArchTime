// The Ask-AI dock of a workspace: what it is asked about (the element in focus), the questions it suggests, and the
// request it sends to the workspace's mentor (POST /projects/:id/chat, which adds a FOCUS block for the element; see
// BE/src/domain/mentor/focus.ts). Answers and the saved conversations are the same as on the AI Insights page.

import { apiRequest } from '../api/client.ts';
import type { ChatEvidence } from './chat-answer.ts';

export type AskFocusKind = 'component' | 'file' | 'dependency';
export interface AskFocusPart { id: string; name: string; files?: string[] }
/** What the person was looking at when they asked; the server describes it from the snapshot. */
export interface AskFocus extends AskFocusPart { kind: AskFocusKind; to?: AskFocusPart; snapshotId?: string }

/** As the server accepts them (FOCUS_LIMITS in BE/src/domain/mentor/focus.ts). */
export const FOCUS_FILE_LIMIT = 400;
export const ASK_TIMEOUT_MS = 120_000;

/** The last segment of a path, for a short label. */
const base = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** The words on the focus chip: a component's name, a file's name, or "A → B". */
export function focusLabel(focus: AskFocus): string {
  if (focus.kind === 'dependency') return `${focus.name} → ${focus.to?.name ?? ''}`;
  return focus.kind === 'file' ? base(focus.name || focus.id) : focus.name || focus.id;
}

type Language = 'en' | 'vi';
const SUGGESTIONS: Record<AskFocusKind | 'workspace', Record<Language, string[]>> = {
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
};

/** The questions the dock offers for the element in focus, or for the workspace as a whole. */
export function suggestedQuestions(focus: AskFocus | null, language: Language): string[] {
  const list = SUGGESTIONS[focus?.kind ?? 'workspace'][language];
  if (!focus) return list;
  const name = focus.kind === 'file' ? base(focus.name || focus.id) : focus.name || focus.id;
  return list.map(q => q.replaceAll('{name}', name).replaceAll('{to}', focus.to?.name ?? ''));
}

/** The focus as the server reads it: files capped, empty parts left out. */
export function focusPayload(focus: AskFocus): Record<string, unknown> {
  const part = (p: AskFocusPart) => ({ id: p.id, name: p.name, ...(p.files?.length ? { files: p.files.slice(0, FOCUS_FILE_LIMIT) } : {}) });
  return {
    kind: focus.kind, ...part(focus),
    ...(focus.kind === 'dependency' && focus.to ? { to: part(focus.to) } : {}),
    ...(focus.snapshotId ? { snapshotId: focus.snapshotId } : {}),
  };
}

export interface AskTurn { role: 'user' | 'assistant'; content: string }
export interface AskAnswer {
  answer: string;
  evidence: ChatEvidence | null;
  model: { name: string; host: string; external: boolean };
  labelCheck?: unknown;
  conversation: { id: string; title: string } | null;
}

/** The body of one question: the conversation so far, where it is saved, and the element in focus. */
export function askBody(turns: readonly AskTurn[], conversationId: string | null, focus: AskFocus | null) {
  return { messages: turns, ...(conversationId ? { conversationId } : {}), ...(focus ? { focus: focusPayload(focus) } : {}) };
}

export async function askMentor(projectId: string, body: ReturnType<typeof askBody>, signal?: AbortSignal): Promise<AskAnswer> {
  const res = await apiRequest<{ data: AskAnswer }>(`/projects/${encodeURIComponent(projectId)}/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  }, ASK_TIMEOUT_MS);
  return res.data;
}

/** Ctrl+J (Cmd+J on a Mac) opens and closes the dock, except while typing in a field that is not the dock's own. */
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
