/**
 * A long path or name cut in the middle: the start of the folder gives way first, the last part (the file or class)
 * always stays whole, and the full text is in the hover text. Used in the narrow details panel instead of making it
 * scroll sideways.
 */
export function MiddleText({ text, className = '' }: { text: string; className?: string }) {
  const cut = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'));
  const at = cut > 0 ? cut + 1 : -1;
  if (at < 0) return <span className={`inline-block max-w-full truncate align-bottom ${className}`} title={text}>{text}</span>;
  return <span className={`inline-flex max-w-full min-w-0 align-bottom ${className}`} title={text}>
    <span className="truncate">{text.slice(0, at)}</span><span className="shrink-0">{text.slice(at)}</span>
  </span>;
}

/** A path, linked to the Git host when the link is known. */
export default function SourcePath({ path, line, link, title }: { path: string; line?: number; link?: (path: string, line?: number) => string | null; title: string }) {
  const href = link?.(path, line);
  const text = `${path}${line ? `:${line}` : ''}`;
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" title={title} className="inline-flex max-w-full min-w-0 text-[var(--at-link)] hover:underline"><MiddleText text={text} /></a>
    : <MiddleText text={text} />;
}
