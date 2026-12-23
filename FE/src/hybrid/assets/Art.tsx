import { useState } from 'react';
import { artUrl } from './files';
import type { ArtName } from './registry';

/** A 3D picture of the registry (registry.ts), by name. Decorative: the words beside it say what it is. A plain cube stands in when the file is missing or fails. */
export default function Art({ name, size, eager, className = '' }: { name: ArtName; size: number; eager?: boolean; className?: string }) {
  const url = artUrl(name);
  const [failed, setFailed] = useState<string>();
  if (!url || failed === url) return <svg aria-hidden data-art-fallback={name} className={className} width={size} height={size} viewBox="0 0 64 64">
    <path d="M32 10 52 21v22L32 54 12 43V21z" fill="var(--at-panel-2)" stroke="var(--at-line-strong)" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M32 10 52 21 32 32 12 21z" fill="var(--at-accent)" fillOpacity=".75" /><path d="M32 32v22" stroke="var(--at-line-strong)" strokeWidth="1.5" />
  </svg>;
  return <img aria-hidden alt="" src={url} width={size} height={size} draggable={false} loading={eager ? 'eager' : 'lazy'} decoding={eager ? 'sync' : 'async'} onError={() => setFailed(url)}
    className={`hy-art shrink-0 object-contain ${className}`} style={{ width: size, height: size }} data-art={name} />;
}
