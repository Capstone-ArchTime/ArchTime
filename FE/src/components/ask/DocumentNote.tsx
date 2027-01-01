import { useMentorSession } from '@/features/ask-ai-context';
import type { AnswerDocument } from '@/features/document-sources';
import { mentorStore, questionFocus } from '@/features/mentor-store';
import { readerStore } from '@/features/reader-store';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  finding: 'Checking which learning path {name} is in. You can ask in a moment.',
  none: '{name} is in none of the learning paths assigned to you, so the AI mentor cannot read it.',
  failed: 'Could not check which learning path {name} is in, so it cannot be asked about yet.',
  off: 'Your questions are about the workspace, not about the open document.', again: 'Ask about {name}', general: 'Ask about the workspace instead', retry: 'Try again',
  scope: 'Which documents to read', one: 'This document', all: 'Whole learning path', allCount: 'Whole learning path ({count} documents)',
  whole: 'Searched the whole learning path, not only {name}.', wholePlain: 'Searched the whole learning path.',
}, {
  finding: 'Đang kiểm tra {name} thuộc lộ trình nào. Bạn hỏi được ngay sau đó.',
  none: '{name} không thuộc lộ trình nào được giao cho bạn, nên AI Mentor không đọc được.',
  failed: 'Chưa kiểm tra được {name} thuộc lộ trình nào, nên chưa hỏi về tài liệu này được.',
  off: 'Câu hỏi của bạn đang nói về dự án, không phải tài liệu đang mở.', again: 'Hỏi về {name}', general: 'Hỏi về dự án thay vào đó', retry: 'Thử lại',
  scope: 'Đọc những tài liệu nào', one: 'Tài liệu này', all: 'Cả lộ trình', allCount: 'Cả lộ trình ({count} tài liệu)',
  whole: 'Đã tìm trong cả lộ trình, không chỉ {name}.', wholePlain: 'Đã tìm trong cả lộ trình.',
});
const link = 'text-[var(--at-link)] underline';

/** Beside an open document: why it cannot be asked about, or that the questions are not about it. Nothing when they are. */
export default function DocumentNote({ projectId }: { projectId: string }) {
  const m = useMessages(MSG);
  const { reading } = useMentorSession(projectId);
  if (!reading || !reading.off && reading.state === 'ready') return null;
  const { name, state, off } = reading;
  return <p role="status" className="w-full break-words text-xs text-[var(--at-muted)]">
    {off ? m('off') : m(state === 'ready' ? 'finding' : state, { name })}{' '}
    {off ? <button type="button" className={link} onClick={() => mentorStore.askReading(projectId)}>{m('again', { name })}</button>
      : state !== 'finding' && <>
        {state === 'failed' && <><button type="button" className={link} onClick={() => readerStore.again()}>{m('retry')}</button>{' · '}</>}
        <button type="button" className={link} onClick={() => mentorStore.dropFocus(projectId)}>{m('general')}</button></>}
  </p>;
}

/** Whether a question about a document is answered from it alone or from every document of its learning path. Nothing for other questions. */
export function DocumentScope({ projectId }: { projectId: string }) {
  const m = useMessages(MSG);
  const session = useMentorSession(projectId), focus = questionFocus(session);
  const count = session.reading && !session.reading.off ? session.reading.documents : undefined;
  if (!focus?.fileId || count === 1) return null;
  return <div role="group" aria-label={m('scope')} className="flex w-full min-w-0 flex-wrap gap-1 text-xs">
    {[false, true].map(whole => <button key={String(whole)} type="button" aria-pressed={(focus.scope === 'path') === whole} onClick={() => mentorStore.setWholePath(projectId, whole)}
      className="rounded border border-[var(--at-line)] px-2 py-0.5 text-[var(--at-muted)] hover:bg-[var(--at-hover)] aria-pressed:border-[var(--at-accent)] aria-pressed:bg-[var(--at-panel-2)] aria-pressed:font-semibold aria-pressed:text-[var(--at-text-strong)]">
      {!whole ? m('one') : count ? m('allCount', { count }) : m('all')}</button>)}
  </div>;
}

/** Under an answer that was not read from the open document alone. */
export function WholePathNote({ document }: { document?: AnswerDocument }) {
  const m = useMessages(MSG);
  if (document?.scope !== 'path') return null;
  return <p className="mt-1 px-1 at-caption text-[var(--at-muted)]">{document.name ? m('whole', { name: document.name }) : m('wholePlain')}</p>;
}
