import type { Material, MaterialType } from './onboarding-api';

// Documents in learning paths: a link to where the team keeps them, or a file uploaded to ArchTime. A link is only ever
// opened when it is https, and the page shows which site it leads to.

export const MAX_MATERIAL_BYTES = 10_000_000;

const MIME: Record<Exclude<MaterialType, 'link'>, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const MATERIAL_ACCEPT = '.pdf,.docx,.pptx';

/** The address as it will be opened, or null when it is not a plain https link. */
export function safeMaterialUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** The site a link leads to, shown beside it. */
export function materialHost(value: unknown): string {
  const url = safeMaterialUrl(value);
  return url ? new URL(url).hostname : '';
}

const extension = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
const documentType = (ext: string): Exclude<MaterialType, 'link'> | null => (Object.hasOwn(MIME, ext) ? ext as Exclude<MaterialType, 'link'> : null);

/** What a link points at, from the end of its path; a page like any other when that says nothing. */
export function linkType(value: unknown): MaterialType {
  const url = safeMaterialUrl(value);
  return (url && documentType(extension(new URL(url).pathname))) || 'link';
}

/** Whether a chosen file can be uploaded, and the type it is sent as. The server looks at the content again. */
export function checkFile(file: { name: string; size: number }): { mime: string } | { problem: 'type' | 'size' | 'empty' } {
  const type = documentType(extension(file.name));
  if (!type) return { problem: 'type' };
  if (!file.size) return { problem: 'empty' };
  return file.size > MAX_MATERIAL_BYTES ? { problem: 'size' } : { mime: MIME[type] };
}

export const blankMaterial = (): Material => ({ source: 'link', url: '', name: '', type: 'link' });

/** What is sent for a step: only the fields its source uses. */
export function materialPayload(m: Material): Material {
  if (m.source === 'upload') return { source: 'upload', fileId: m.fileId, name: m.name, type: m.type, ...(m.size ? { size: m.size } : {}) };
  const url = safeMaterialUrl(m.url) ?? (m.url ?? '').trim();
  return { source: 'link', url, name: m.name.trim() || materialHost(url), type: linkType(url) };
}

/** Jira keys a commit message names (KAN-12), each once, at most five. */
export function taskKeys(text: string | undefined): string[] {
  return [...new Set((text ?? '').match(/\b[A-Z][A-Z0-9]{1,9}-[1-9]\d{0,6}\b/g) ?? [])].slice(0, 5);
}

type LinkedTask = { key: string; removed: boolean; commits: readonly { hash: string; fullHash: string | null }[] };

/**
 * The tasks of the workspace a step is about: those its texts name, and those its commit is linked to. Only tasks that
 * are there, so no link is dead; when the board could not be read (null), the keys the commit message seems to name.
 */
export function tasksOfStep(tasks: readonly LinkedTask[] | null, texts: readonly (string | undefined)[], commitTitle?: string, commit?: string): string[] {
  if (!tasks) return taskKeys(commitTitle);
  const words = new Set([...texts, commitTitle].join(' ').split(/[^A-Za-z0-9-]+/).map(w => w.replace(/^-+|-+$/g, '')));
  const same = (hash: string | null) => !!hash && !!commit && Math.min(hash.length, commit.length) >= 7 && (hash.startsWith(commit) || commit.startsWith(hash));
  return tasks.filter(t => !t.removed && (words.has(t.key) || t.commits.some(c => same(c.fullHash ?? c.hash)))).map(t => t.key).slice(0, 5);
}

export function fileSize(bytes: number | undefined): string {
  if (!bytes) return '';
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}
