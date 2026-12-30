import { useEffect, useState } from 'react';
import { mentorStore } from '@/features/mentor-store';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({ again: 'Ask again', wait: 'Ask again in {n} s' }, { again: 'Hỏi lại', wait: 'Hỏi lại sau {n} giây' });

/** Sends the question that failed once more, when the server said it may. */
export default function RetryQuestion({ projectId, at }: { projectId: string; at: number }) {
  const m = useMessages(MSG);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((at - now) / 1000));
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [left, now]);
  return <button type="button" disabled={left > 0} onClick={() => void mentorStore.retry(projectId)}
    className="mt-1 px-1 text-xs text-[var(--at-link)] underline disabled:text-[var(--at-muted)] disabled:no-underline">{left ? m('wait', { n: left }) : m('again')}</button>;
}
