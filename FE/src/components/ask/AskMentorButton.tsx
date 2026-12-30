import { Button } from 'antd';
import { MessageCircleQuestionMark } from 'lucide-react';
import type { AskFocus } from '@/features/ask-ai';
import { useAskAi } from '@/features/ask-ai-context';

/** Opens the AI mentor beside the page on one thing, with a question to edit and send. Nothing where there is no one to ask. */
export default function AskMentorButton({ focus = null, question, label, iconOnly, size = 'small', className }: {
  focus?: AskFocus | null; question?: string; label: string; iconOnly?: boolean; size?: 'small' | 'middle'; className?: string;
}) {
  const askAi = useAskAi();
  if (!askAi) return null;
  return <Button size={size} type={iconOnly ? 'text' : 'default'} className={className} icon={<MessageCircleQuestionMark size={14} aria-hidden="true" />}
    aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}
    // Some of these sit in a row that opens when it is clicked.
    onClick={event => { event.stopPropagation(); askAi.ask(focus, question); }}>{iconOnly ? null : label}</Button>;
}
