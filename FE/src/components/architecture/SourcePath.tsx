/** A path, linked to the Git host when the link is known. */
export default function SourcePath({ path, line, link, title }: { path: string; line?: number; link?: (path: string, line?: number) => string | null; title: string }) {
  const href = link?.(path, line);
  const text = `${path}${line ? `:${line}` : ''}`;
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" title={title} className="text-[var(--at-link)] hover:underline">{text}</a> : <>{text}</>;
}
