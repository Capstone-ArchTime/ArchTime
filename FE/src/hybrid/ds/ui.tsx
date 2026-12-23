// The small pieces the Hybrid pages are made of. What antd already does well (inputs, selects, tables, modals, drawers,
// tooltips) stays antd's, wearing the same tokens through HybridTheme; only what it has no counterpart for is here.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import Art from '../assets/Art';
import type { ArtName } from '../assets/registry';

type Look = { /** main: the one thing to do here. quiet: no edge. */ kind?: 'main' | 'quiet'; size?: 's' | 'l'; /** A square with one icon: give it an aria-label. */ icon?: boolean };
type ActionProps = Look & { children: ReactNode; className?: string } & (
  | ({ to: string } & { /** Handed to the page it opens (history state). */ state?: unknown; title?: string; 'aria-label'?: string; onClick?: () => void })
  | ({ to?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'>));
/** A button, or a link that looks like one when `to` is given. */
export function Action({ kind, size, icon, className = '', children, ...rest }: ActionProps) {
  const look = { className: `hy-btn ${className}`, 'data-kind': kind, 'data-size': size, 'data-icon': icon || undefined };
  return rest.to !== undefined ? <Link {...rest} {...look}>{children}</Link> : <button type="button" {...rest} {...look}>{children}</button>;
}

export type Tone = 'neutral' | 'accent' | 'success' | 'danger' | 'warn';
const INK: Record<Tone, string> = { neutral: 'var(--at-muted)', accent: 'var(--at-link)', success: 'var(--at-success)', danger: 'var(--at-danger)', warn: 'var(--at-warn)' };
const TINT: Record<Tone, string> = { neutral: 'var(--hy-well)', accent: 'var(--hy-accent-soft)', success: 'var(--hy-success-soft)', danger: 'var(--hy-danger-soft)', warn: 'var(--hy-warn-soft)' };
export function Badge({ tone = 'neutral', title, children, className = '', ...data }: { tone?: Tone; title?: string; children: ReactNode; className?: string }) {
  return <span title={title} className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs ${className}`} style={{ color: INK[tone], background: TINT[tone] }} {...data}>{children}</span>;
}

/** One thing to know beside a result: what is missing, or why something is not shown. Never hides the result. */
export function Notice({ tone = 'neutral', children, action, className = '', ...data }: { tone?: Tone; children: ReactNode; action?: ReactNode; className?: string }) {
  const Icon = tone === 'danger' ? CircleAlert : tone === 'warn' ? TriangleAlert : tone === 'success' ? CircleCheck : Info;
  return <div role={tone === 'danger' ? 'alert' : 'note'} className={`flex min-w-0 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] leading-5 ${className}`} style={{ background: TINT[tone] }} {...data}>
    <Icon size={15} aria-hidden className="shrink-0" style={{ color: INK[tone] }} /><span className="min-w-0 flex-1 text-[var(--at-text)]">{children}</span>{action}</div>;
}

/** A few views of one thing, one shown at a time. */
export function Segmented<T extends string>({ label, value, options, onChange, size = 'm' }: { label: string; value: T; options: readonly { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: 's' | 'm' }) {
  return <div role="group" aria-label={label} className={`flex w-fit shrink-0 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] p-0.5 ${size === 's' ? 'h-8 text-[13px]' : 'h-10 text-sm'}`}>{options.map(o =>
    <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={`hy-seg whitespace-nowrap rounded-md ${size === 's' ? 'px-2.5' : 'px-3.5'}`}>{o.label}</button>)}</div>;
}

/** Nothing to show, or not able to: what will be here, why, and what can be done. */
export function StateNote({ art, title, body, children }: { art: ArtName; title: string; body?: string; children?: ReactNode }) {
  return <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6 text-center" role="status"><Art name={art} size={132} eager /><h2 className="mt-4 text-xl font-semibold">{title}</h2>{body && <p className="mt-2 max-w-md text-[var(--at-muted)]">{body}</p>}{children && <div className="mt-5 flex flex-wrap justify-center gap-2.5">{children}</div>}</div>;
}

/** Something is being read: says so without moving what is there. */
export function Reading({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span role="status" className={`flex min-w-0 items-center gap-2 whitespace-nowrap text-[13px] text-[var(--at-muted)] ${className}`}><span aria-hidden className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--at-accent)]" /><span className="truncate">{children}</span></span>;
}
