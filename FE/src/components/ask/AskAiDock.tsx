import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowUp, Loader2, Maximize2, MessageCircleQuestionMark, Plus, X, Zap } from 'lucide-react';
import AssistantMessage from '@/components/chat/AssistantMessage';
import { backTo } from '@/components/layout/back-link';
import { aiPrivacyText } from '@/features/ai-privacy';
import { focusLabel, quickExplain, quickExplainLabel, sameFocus, suggestedQuestions } from '@/features/ask-ai';
import { useMentorPanel, useMentorSession } from '@/features/ask-ai-context';
import { labelCheckNote } from '@/features/chat-history';
import { documentPending, mentorStore, questionFocus } from '@/features/mentor-store';
import { projectHref } from '@/features/project-routes';
import Term from '@/components/Term';
import { defineMessages, useMessages } from '@/i18n/define';
import DocumentNote, { DocumentScope, WholePathNote } from './DocumentNote';
import MentorChips from './MentorChips';
import RetryQuestion from './RetryQuestion';

const MSG = defineMessages({
  title: 'AI Mentor', shortcut: 'Ctrl+J', close: 'Close', newChat: 'New conversation', fullScreen: 'Open full screen, with your saved chats',
  workspace: 'Workspace', about: 'What the question is about', back: 'the page you asked from',
  chat: 'Chat', evidence: 'Diagram evidence', modes: 'Ways to ask',
  intro: 'Answers use only what was mined here, labelled {fact}, {inference} or {unknown}. FACT means the commit it cites exists here; check the claim itself in the evidence.',
  introDocument: 'Answers about a document use only the documents chosen above, and name where in it they come from.',
  introFocus: 'Use "Ask AI" on a box, an arrow, a task, a finding or a learning step to ask about it.', quick: 'Quick explain', quickTip: 'A short answer about {name}',
  suggestions: 'Suggested questions', placeholder: 'Ask about this architecture…', placeholderFocus: 'Ask about {name}…', send: 'Send',
  reading: 'Reading the evidence…', opening: 'Opening the saved chat…', failed: 'Something went wrong. Try again.', unsaved: 'This answer could not be saved to your history.',
  askedAbout: 'about {name}', stop: 'Stop', accessFailed: 'Could not check whether you may ask here.', retry: 'Try again',
}, {
  title: 'AI Mentor', shortcut: 'Ctrl+J', close: 'Đóng', newChat: 'Cuộc trò chuyện mới', fullScreen: 'Mở toàn màn hình, cùng các cuộc trò chuyện đã lưu',
  workspace: 'Không gian làm việc', about: 'Câu hỏi nói về gì', back: 'trang bạn vừa hỏi',
  chat: 'Trò chuyện', evidence: 'Bằng chứng sơ đồ', modes: 'Cách hỏi',
  intro: 'Câu trả lời chỉ dùng dữ liệu đã mine ở đây, có nhãn {fact}, {inference} hoặc {unknown}. FACT nghĩa là commit được dẫn có thật ở đây; hãy tự đối chiếu nội dung với bằng chứng.',
  introDocument: 'Câu trả lời về tài liệu chỉ dựa vào các tài liệu chọn ở trên và nêu rõ lấy từ chỗ nào.',
  introFocus: 'Bấm "Hỏi AI" trên một ô, mũi tên, task, phát hiện hoặc bước học để hỏi về nó.', quick: 'Giải thích nhanh', quickTip: 'Câu trả lời ngắn về {name}',
  suggestions: 'Câu hỏi gợi ý', placeholder: 'Hỏi về kiến trúc này…', placeholderFocus: 'Hỏi về {name}…', send: 'Gửi',
  reading: 'Đang đọc bằng chứng…', opening: 'Đang mở cuộc trò chuyện đã lưu…', failed: 'Có lỗi xảy ra. Hãy thử lại.', unsaved: 'Không lưu được câu trả lời này vào lịch sử.',
  askedAbout: 'về {name}', stop: 'Dừng', accessFailed: 'Chưa kiểm tra được bạn có được hỏi ở đây không.', retry: 'Thử lại',
});

const iconButton = 'flex h-7 w-7 items-center justify-center rounded text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)] disabled:opacity-40';

/** The conversation, as shared with the full-screen page. */
function Chat({ projectId }: { projectId: string }) {
  const m = useMessages(MSG);
  const panel = useMentorPanel()!;
  const session = useMentorSession(projectId);
  const { messages, input, busy, opening } = session;
  const focus = questionFocus(session), fileId = focus?.fileId;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, [session.focus, fileId]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [messages, busy]);

  const language = m.language === 'vi' ? 'vi' : 'en';
  const view = panel.page?.view ?? 'start';
  const quickName = quickExplainLabel(view, focus, language);
  const label = focus ? focusLabel(focus) : null;
  const waiting = busy || opening || panel.access !== 'yes' || documentPending(session);
  const send = (text: string, shown?: string) => void mentorStore.send(projectId, text, shown);
  // Suggestions show while nothing was asked yet, and again once the person picks something else to ask about.
  const last = [...messages].reverse().find(t => t.role === 'user')?.focus;
  const showSuggestions = !waiting && (!messages.length || (focus !== null && !sameFocus(focus, last)));

  return <>
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--at-line)] px-3 py-2 text-xs" role="group" aria-label={m('about')}>
      {/* One click, a short answer: what is in focus, or else the page being looked at. */}
      <button type="button" disabled={waiting} onClick={() => send(quickExplain(view, focus, language), `${m('quick')}: ${quickName}`)} title={m('quickTip', { name: quickName })}
        className="order-last ml-auto flex shrink-0 items-center gap-1 rounded-full bg-[var(--at-fill)] px-2.5 py-1 font-semibold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)] disabled:opacity-50">
        <Zap size={12} aria-hidden="true" />{m('quick')}</button>
      {panel.page?.name && <span className="max-w-[45%] truncate rounded-full border border-[var(--at-line)] px-2 py-0.5 text-[var(--at-muted)]" title={m('workspace')}>{panel.page.name}</span>}
      <MentorChips projectId={projectId} />
      <DocumentScope projectId={projectId} />
      <DocumentNote projectId={projectId} />
    </div>

    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-live="polite">
      {panel.access === 'error' && <p role="alert" className="text-xs text-[var(--at-warn)]">{m('accessFailed')} <button type="button" onClick={panel.retryAccess} className="underline">{m('retry')}</button></p>}
      {!messages.length && <div className="space-y-2 text-xs leading-relaxed text-[var(--at-muted)]">
        <p>{fileId ? m('introDocument') : m.rich('intro', { fact: <Term key="f" id="fact" />, inference: <Term key="i" id="inference" />, unknown: <Term key="u" id="unknown" /> })}</p>
        {!focus && !session.reading && <p>{m('introFocus')}</p>}
      </div>}
      {messages.map((t, i) => t.role === 'user'
        ? <div key={t.id} className="flex flex-col items-end">
          {t.focus && <span className="mb-0.5 max-w-[90%] truncate px-1 at-caption text-[var(--at-muted)]">{m('askedAbout', { name: focusLabel(t.focus) })}</span>}
          <p className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-[var(--at-line)] bg-[var(--at-panel-2)] px-3 py-2 text-sm text-[var(--at-text)]">{t.shown ?? t.content}</p>
        </div>
        : <div key={t.id} className="min-w-0">
          {t.isError
            ? <p role="alert" className="flex gap-2 rounded-xl border border-[var(--at-danger)]/30 bg-[var(--at-danger)]/10 px-3 py-2 text-sm text-[var(--at-danger-text)]"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{t.content || m('failed')}</p>
            : <div className="rounded-2xl rounded-tl-md border border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-2"><AssistantMessage content={t.content} evidence={t.evidence} sources={t.documentSources} asked={messages[i - 1]?.focus} projectId={projectId} /></div>}
          <WholePathNote document={t.document} />
          {t.isError && t.retryAt !== undefined && !busy && i === messages.length - 1 && <RetryQuestion projectId={projectId} at={t.retryAt} />}
          {labelCheckNote(t.labelCheck) && <p className="mt-1 px-1 at-caption text-[var(--at-muted)]">{labelCheckNote(t.labelCheck)}</p>}
          {t.unsaved && <p role="status" className="px-1 at-caption text-[var(--at-warn)]">{m('unsaved')}</p>}
        </div>)}
      {(busy || opening || panel.access === 'loading') && <p role="status" className="flex items-center gap-2 text-sm text-[var(--at-muted)]"><Loader2 size={14} className="animate-spin text-[var(--at-link)]" aria-hidden="true" />{m(opening ? 'opening' : 'reading')}
        {busy && <button type="button" onClick={() => mentorStore.cancel(projectId)} className="text-xs text-[var(--at-link)] underline">{m('stop')}</button>}</p>}
      {showSuggestions && <section aria-label={m('suggestions')} className="space-y-1.5 pt-1">
        <h3 className="at-label uppercase text-[var(--at-muted)]">{m('suggestions')}</h3>
        <ul className="space-y-1.5">{suggestedQuestions(focus, language).map(q => <li key={q}>
          <button type="button" onClick={() => send(q)} className="w-full rounded-lg border border-[var(--at-line)] px-2.5 py-1.5 text-left text-xs text-[var(--at-text)] hover:border-[var(--at-accent)] hover:bg-[var(--at-hover)]">{q}</button>
        </li>)}</ul>
      </section>}
      <div ref={endRef} />
    </div>

    <form className="shrink-0 border-t border-[var(--at-line)] p-3" onSubmit={e => { e.preventDefault(); send(input); }}>
      <div className="flex items-end gap-2 rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] py-1.5 pl-3 pr-1.5 focus-within:border-[var(--at-link)]">
        <textarea ref={inputRef} rows={3} value={input} maxLength={4000} onChange={e => mentorStore.setInput(projectId, e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }}
          placeholder={label ? m('placeholderFocus', { name: label }) : m('placeholder')} aria-label={m('placeholder')}
          className="min-h-0 flex-1 resize-none bg-transparent py-1 text-sm text-[var(--at-text)] outline-none placeholder:text-[var(--at-muted)]" />
        <button type="submit" disabled={!input.trim() || waiting} aria-label={m('send')} title={m('send')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--at-fill)] text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)] disabled:opacity-40"><ArrowUp size={15} /></button>
      </div>
      <p className="mt-1.5 break-words at-caption text-[var(--at-muted)]">{aiPrivacyText(session.model)}</p>
    </form>
  </>;
}

/**
 * The AI mentor's panel: beside the page on a wide screen (the page narrows, nothing is covered), a sheet on a phone.
 * The chat asks the workspace's AI; "Diagram evidence" is the diagram's own answers, drawn here by the diagram
 * (components/c4/DiagramMentor), which call no AI unless the person ticks it. The two are never mixed.
 */
export default function AskAiDock({ canAsk }: { canAsk: boolean }) {
  const m = useMessages(MSG);
  const panel = useMentorPanel()!;
  const { projectId, mode, hasEvidence } = panel;
  const session = useMentorSession(projectId);
  const navigate = useNavigate();
  const href = projectHref(projectId, '/insights', session.conversationId ? { conversation: session.conversationId } : {});
  const chat = mode === 'chat';

  return <>
    <div aria-hidden="true" onClick={panel.close} className="fixed inset-0 z-[998] bg-black/50 md:hidden" />
    <aside aria-label={m('title')} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) panel.close(); }}
      className="fixed inset-x-0 bottom-0 z-[999] flex h-dvh flex-col border-t border-[var(--at-line)] bg-[var(--at-chrome)] text-[var(--at-text)] md:sticky md:inset-auto md:top-0 md:z-auto md:h-dvh md:w-[360px] md:shrink-0 md:rounded-none md:border-l md:border-t-0 xl:w-[380px]">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--at-line)] px-3">
        <MessageCircleQuestionMark size={15} className="text-[var(--at-link)]" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-[var(--at-text-strong)]">{m('title')}</h2>
        <kbd className="hidden rounded border border-[var(--at-line)] px-1 font-mono at-caption text-[var(--at-muted)] md:inline">{m('shortcut')}</kbd>
        <div className="ml-auto flex items-center gap-1">
          {chat && canAsk && <>
            <button type="button" onClick={() => mentorStore.reset(projectId)} disabled={!session.messages.length && !session.busy} title={m('newChat')} aria-label={m('newChat')} className={iconButton}><Plus size={15} /></button>
            {/* The way back is read when it is followed: the map keeps its place in the fragment, which the router does not report. */}
            <Link to={href} title={m('fullScreen')} aria-label={m('fullScreen')} className={iconButton}
              onClick={e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                const { pathname, search, hash } = window.location;
                navigate(href, { state: backTo(`${pathname}${search}${hash}`, panel.page?.name || m('back')) });
              }}><Maximize2 size={14} /></Link>
          </>}
          <button type="button" onClick={panel.close} title={m('close')} aria-label={m('close')} className={iconButton}><X size={15} /></button>
        </div>
      </header>
      {hasEvidence && canAsk && <div role="group" aria-label={m('modes')} className="flex shrink-0 gap-1 border-b border-[var(--at-line)] px-3 py-1.5">
        {(['chat', 'evidence'] as const).map(key => <button key={key} type="button" aria-pressed={mode === key} onClick={() => panel.setMode(key)}
          className={`rounded px-2.5 py-1 text-xs ${mode === key ? 'bg-[var(--at-panel-2)] font-semibold text-[var(--at-text-strong)]' : 'text-[var(--at-muted)] hover:text-[var(--at-text)]'}`}>{m(key)}</button>)}
      </div>}
      {chat ? canAsk && <Chat projectId={projectId} /> : <div ref={panel.setSlot} className="min-h-0 flex-1 overflow-y-auto p-3" />}
    </aside>
  </>;
}
