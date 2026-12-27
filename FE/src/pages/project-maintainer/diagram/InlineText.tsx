import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Input } from 'antd';

/** A text written in place on the canvas: Enter takes it, Escape leaves the old one, clicking away takes it when it is right. */
export function InlineText({ initial, maxLength, label, style, onText, onEnd }: {
  initial: string;
  maxLength: number;
  label: string;
  style: CSSProperties;
  onText: (text: string) => string | null;
  onEnd: () => void;
}) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  // Enter and Escape take the field away, which must not count as clicking away.
  const done = useRef(false);
  const close = () => { done.current = true; onEnd(); };
  return <div className="absolute z-10" style={style}>
    <Input autoFocus value={text} maxLength={maxLength} aria-label={label} status={error ? 'error' : undefined} onFocus={e => e.target.select()}
      onChange={e => { setText(e.target.value); setError(null); }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
        else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { const problem = onText(text); if (problem) setError(problem); else close(); }
      }}
      onBlur={() => { if (!done.current) { onText(text); close(); } }} />
    {error && <p role="alert" className="mt-1 px-2 py-1 text-xs text-[var(--at-danger)] bg-[var(--at-panel)] border border-[var(--at-line)]">{error}</p>}
  </div>;
}
