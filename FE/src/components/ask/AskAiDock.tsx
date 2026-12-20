import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUp, Boxes, FileCode2, Loader2, Maximize2, MessageCircleQuestionMark, Plus, Waypoints, X, Zap } from 'lucide-react';
import AssistantMessage from '@/components/chat/AssistantMessage';
import { askBody, askMentor, focusLabel, quickExplain, quickExplainLabel, suggestedQuestions } from '@/features/ask-ai';
import type { AskFocus, AskView } from '@/features/ask-ai';
import type { ChatEvidence } from '@/features/chat-answer';
import { labelCheckNote, readLabelCheck } from '@/features/chat-history';
import type { LabelCheck } from '@/features/chat-history';
import { mentorHref } from '@/features/onboarding-context';
import Term from '@/components/Term';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Ask AI', shortcut: 'Ctrl+J', close: 'Close', newChat: 'New conversation', fullScreen: 'Open in AI Insights',
  workspace: 'Workspace', about: 'About', clearFocus: 'Ask about the whole workspace instead',
  intro: 'Answers use only what was mined here, labelled {fact}, {inference} or {unknown}.',
  introFocus: 'Select a box or an arrow to ask about it.', quick: 'Quick explain', quickTip: 'A short answer about {name}',
  suggestions: 'Suggested questions', placeholder: 'Ask about this architecture…', placeholderFocus: 'Ask about {name}…', send: 'Send',
  reading: 'Reading the evidence…', failed: 'Something went wrong. Try again.', unsaved: 'This answer could not be saved to your history.',
  askedAbout: 'about {name}',
}, {
  title: 'Hỏi AI', shortcut: 'Ctrl+J', close: 'Đóng', newChat: 'Cuộc trò chuyện mới', fullScreen: 'Mở trong AI Insights',
  workspace: 'Không gian làm việc', about: 'Về', clearFocus: 'Hỏi về cả không gian làm việc',
  intro: 'Câu trả lời chỉ dùng dữ liệu đã mine ở đây, có nhãn {fact}, {inference} hoặc {unknown}.',
  introFocus: 'Chọn một ô hoặc một mũi tên để hỏi về nó.', quick: 'Giải thích nhanh', quickTip: 'Câu trả lời ngắn về {name}',
  suggestions: 'Câu hỏi gợi ý', placeholder: 'Hỏi về kiến trúc này…', placeholderFocus: 'Hỏi về {name}…', send: 'Gửi',
  reading: 'Đang đọc bằng chứng…', failed: 'Có lỗi xảy ra. Hãy thử lại.', unsaved: 'Không lưu được câu trả lời này vào lịch sử.',
  askedAbout: 'về {name}',
});

interface Turn {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  /** Shown in place of the question sent (a quick explanation sends its brevity rule too). */
  shown?: string;
  /** The element the question was asked about, shown above it. */
  about?: string;
  evidence?: ChatEvidence | null;
  labelCheck?: LabelCheck | null;
  error?: boolean;
  unsaved?: boolean;
}

const KIND_ICON = { component: Boxes, file: FileCode2, dependency: Waypoints } as const;

/**
 * The Ask-AI dock of a workspace: a panel beside the drawing (which narrows, never covered) for questions about the
 * workspace or the element in focus. The conversation is saved like the ones on AI Insights and continues there.
 */
export default function AskAiDock({ projectId, projectName, view = 'start', open, focus, draft, onClearFocus, onClose }: {
  projectId: string;
  projectName: string;
  /** The tab beside the dock: what "Quick explain" explains when nothing is in focus. */
  view?: AskView;
  open: boolean;
  focus: AskFocus | null;
  /** A question to put in the box; `key` changes each time one is given. */
  draft: { text: string; key: number };
  onClearFocus: () => void;
  onClose: () => void;
}) {
  const m = useMessages(MSG);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const nextId = useRef(0);

  // A question handed over (from "Start here", or a button) replaces what is in the box, and the box takes the focus.
  const [draftSeen, setDraftSeen] = useState(0);
  if (draft.key !== draftSeen) {
    setDraftSeen(draft.key);
    setInput(draft.text);
  }
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open, focus, draft.key]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [turns, busy]);
  useEffect(() => () => request.current?.abort(), []);

  const reset = () => {
    request.current?.abort();
    request.current = null;
    setTurns([]);
    setConversationId(null);
    setBusy(false);
    setInput('');
  };

  const send = async (text: string, shown?: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const asked: Turn = { id: nextId.current++, role: 'user', content: question, ...(shown ? { shown } : {}), ...(focus ? { about: focusLabel(focus) } : {}) };
    const history = [...turns, asked].filter(t => !t.error).map(t => ({ role: t.role, content: t.content }));
    setTurns(prev => [...prev, asked]);
    setInput('');
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const res = await askMentor(projectId, askBody(history, conversationId, focus), controller.signal);
      if (controller.signal.aborted) return;
      if (res.conversation) setConversationId(res.conversation.id);
      setTurns(prev => [...prev, { id: nextId.current++, role: 'assistant', content: res.answer, evidence: res.evidence, labelCheck: readLabelCheck(res.labelCheck), unsaved: !res.conversation }]);
    } catch (error) {
      if (controller.signal.aborted) return;
      setTurns(prev => [...prev, { id: nextId.current++, role: 'assistant', error: true, content: error instanceof Error && error.message ? error.message : m('failed') }]);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  };

  const language = m.language === 'vi' ? 'vi' : 'en';
  const quickName = quickExplainLabel(view, focus, language);
  const suggestions = suggestedQuestions(focus, language);
  const label = focus ? focusLabel(focus) : null;
  const FocusIcon = focus ? KIND_ICON[focus.kind] : null;
  // Suggestions show while nothing was asked yet, and again once the person picks another element.
  const lastAbout = [...turns].reverse().find(t => t.role === 'user')?.about ?? null;
  const showSuggestions = !busy && (!turns.length || (label !== null && label !== lastAbout));

  return <aside aria-label={m('title')} aria-hidden={!open}
    className={`${open ? 'flex' : 'hidden'} h-full w-full shrink-0 flex-col border-l border-[var(--at-line)] bg-[var(--at-chrome)] sm:w-[380px]`}>
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--at-line)] px-3">
      <MessageCircleQuestionMark size={15} className="text-[var(--at-link)]" aria-hidden="true" />
      <h2 className="text-sm font-semibold text-[var(--at-text-strong)]">{m('title')}</h2>
      <kbd className="hidden rounded border border-[var(--at-line)] px-1 font-mono at-caption text-[var(--at-muted)] sm:inline">{m('shortcut')}</kbd>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" onClick={reset} disabled={!turns.length && !busy} title={m('newChat')} aria-label={m('newChat')}
          className="flex h-7 w-7 items-center justify-center rounded text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)] disabled:opacity-40"><Plus size={15} /></button>
        <Link to={mentorHref(projectId, '')} title={m('fullScreen')} aria-label={m('fullScreen')}
          className="flex h-7 w-7 items-center justify-center rounded text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)]"><Maximize2 size={14} /></Link>
        <button type="button" onClick={onClose} title={m('close')} aria-label={m('close')}
          className="flex h-7 w-7 items-center justify-center rounded text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)]"><X size={15} /></button>
      </div>
    </header>

    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--at-line)] px-3 py-2 text-xs" aria-label={m('about')}>
      {/* One click, a short answer: the element in focus, or else the tab being looked at. */}
      <button type="button" disabled={busy} onClick={() => void send(quickExplain(view, focus, language), `${m('quick')}: ${quickName}`)} title={m('quickTip', { name: quickName })}
        className="order-last ml-auto flex shrink-0 items-center gap-1 rounded-full bg-[var(--at-fill)] px-2.5 py-1 font-semibold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)] disabled:opacity-50">
        <Zap size={12} aria-hidden="true" />{m('quick')}</button>
      <span className="max-w-[45%] truncate rounded-full border border-[var(--at-line)] px-2 py-0.5 text-[var(--at-muted)]" title={m('workspace')}>{projectName}</span>
      {focus && FocusIcon && label && <span className="flex min-w-0 max-w-full items-center gap-1 rounded-full border border-[var(--at-accent)]/50 bg-[var(--at-accent)]/10 py-0.5 pl-2 pr-1 text-[var(--at-text)]">
        <FocusIcon size={12} className="shrink-0 text-[var(--at-link)]" aria-hidden="true" />
        <span className="truncate" title={focus.kind === 'file' ? focus.id : label}>{label}</span>
        <button type="button" onClick={onClearFocus} aria-label={m('clearFocus')} title={m('clearFocus')} className="shrink-0 rounded-full p-0.5 text-[var(--at-muted)] hover:text-[var(--at-text)]"><X size={11} /></button>
      </span>}
    </div>

    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-live="polite">
      {!turns.length && <div className="space-y-2 text-xs leading-relaxed text-[var(--at-muted)]">
        <p>{m.rich('intro', { fact: <Term key="f" id="fact" />, inference: <Term key="i" id="inference" />, unknown: <Term key="u" id="unknown" /> })}</p>
        {!focus && <p>{m('introFocus')}</p>}
      </div>}
      {turns.map(t => t.role === 'user'
        ? <div key={t.id} className="flex flex-col items-end">
          {t.about && <span className="mb-0.5 max-w-[90%] truncate px-1 at-caption text-[var(--at-muted)]">{m('askedAbout', { name: t.about })}</span>}
          <p className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-[var(--at-line)] bg-[var(--at-panel-2)] px-3 py-2 text-sm text-[var(--at-text)]">{t.shown ?? t.content}</p>
        </div>
        : <div key={t.id} className="min-w-0">
          {t.error
            ? <p role="alert" className="flex gap-2 rounded-xl border border-[var(--at-danger)]/30 bg-[var(--at-danger)]/10 px-3 py-2 text-sm text-[var(--at-danger-text)]"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{t.content}</p>
            : <div className="rounded-2xl rounded-tl-md border border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-2"><AssistantMessage content={t.content} evidence={t.evidence} projectId={projectId} /></div>}
          {labelCheckNote(t.labelCheck) && <p className="mt-1 px-1 at-caption text-[var(--at-muted)]">{labelCheckNote(t.labelCheck)}</p>}
          {t.unsaved && <p role="status" className="px-1 at-caption text-[var(--at-warn)]">{m('unsaved')}</p>}
        </div>)}
      {busy && <p role="status" className="flex items-center gap-2 text-sm text-[var(--at-muted)]"><Loader2 size={14} className="animate-spin text-[var(--at-link)]" aria-hidden="true" />{m('reading')}</p>}
      {showSuggestions && <section aria-label={m('suggestions')} className="space-y-1.5 pt-1">
        <h3 className="at-label uppercase text-[var(--at-muted)]">{m('suggestions')}</h3>
        <ul className="space-y-1.5">{suggestions.map(q => <li key={q}>
          <button type="button" onClick={() => void send(q)} className="w-full rounded-lg border border-[var(--at-line)] px-2.5 py-1.5 text-left text-xs text-[var(--at-text)] hover:border-[var(--at-accent)] hover:bg-[var(--at-hover)]">{q}</button>
        </li>)}</ul>
      </section>}
      <div ref={endRef} />
    </div>

    <form className="shrink-0 border-t border-[var(--at-line)] p-3" onSubmit={e => { e.preventDefault(); void send(input); }}>
      <div className="flex items-end gap-2 rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] py-1.5 pl-3 pr-1.5 focus-within:border-[var(--at-link)]">
        <textarea ref={inputRef} rows={3} value={input} maxLength={4000} onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }}
          placeholder={label ? m('placeholderFocus', { name: label }) : m('placeholder')} aria-label={m('placeholder')}
          className="min-h-0 flex-1 resize-none bg-transparent py-1 text-sm text-[var(--at-text)] outline-none placeholder:text-[var(--at-muted)]" />
        <button type="submit" disabled={!input.trim() || busy} aria-label={m('send')} title={m('send')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--at-fill)] text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)] disabled:opacity-40"><ArrowUp size={15} /></button>
      </div>
    </form>
  </aside>;
}

