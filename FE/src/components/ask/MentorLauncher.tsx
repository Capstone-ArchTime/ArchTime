import { Tooltip } from 'antd';
import { MessageCircleQuestionMark } from 'lucide-react';
import { useAskAi, useMentorPanel } from '@/features/ask-ai-context';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages(
  { ask: 'AI Mentor', tip: 'Ask the AI mentor about this workspace, or about what you select (Ctrl+J)' },
  { ask: 'AI Mentor', tip: 'Hỏi mentor AI về không gian làm việc này, hoặc về phần bạn chọn (Ctrl+J)' },
);

/** The one button of a project that opens and closes the AI mentor. Nothing outside a workspace, or on the full-screen conversation. */
export default function MentorLauncher({ size = 'lg' }: { size?: 'sm' | 'lg' }) {
  const m = useMessages(MSG), askAi = useAskAi(), panel = useMentorPanel();
  if (!panel || (!askAi && !panel.hasEvidence && panel.access !== 'error') || panel.fullScreen) return null;
  const on = panel.open;
  return <Tooltip title={m('tip')}>
    <button type="button" onClick={askAi?.toggle ?? (panel.hasEvidence ? panel.showEvidence : panel.retryAccess)} aria-label={m('ask')} aria-pressed={on} aria-keyshortcuts="Control+J Meta+J"
      className={`flex shrink-0 items-center justify-center gap-1.5 border transition-colors ${size === 'lg' ? 'h-11 w-11 rounded-full shadow-lg md:w-auto md:px-4 !bg-[var(--at-fill)] !text-[var(--at-on-fill)]' : 'h-6 rounded px-2'} ${on
        ? 'border-[var(--at-fill)] bg-[var(--at-fill)] text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]'
        : 'border-[var(--at-line)] bg-[var(--at-panel)] text-[var(--at-text)] hover:border-[var(--at-accent)]/50'}`}>
      <MessageCircleQuestionMark size={size === 'lg' ? 18 : 13} aria-hidden="true" />
      <span className={size === 'lg' ? 'hidden text-sm md:inline' : 'hidden text-sm lg:inline'}>{m('ask')}</span>
    </button>
  </Tooltip>;
}
