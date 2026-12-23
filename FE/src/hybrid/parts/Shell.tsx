import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, CirclePlay, Clock3, GitBranch, GraduationCap, House, Map as MapIcon, Search, Settings, ShieldCheck, FileSearch, Waypoints, Database, FolderGit2 } from 'lucide-react';
import { useAuth } from '@/auth/auth-context';
import LanguageSwitch from '@/components/LanguageSwitch';
import ThemeSwitch from '@/components/ThemeSwitch';
import NotificationBell from '@/components/layout/NotificationBell';
import { localizeContainerView } from '@/features/c4/localize';
import { coverageRows, missingRanges, summarizeCoverage } from '@/features/mining-coverage';
import { projectHref } from '@/features/project-routes';
import { useThemeDefinition } from '@/features/ui-theme';
import { useMessages } from '@/i18n/define';
import { formatDate, formatNumber } from '@/i18n/format';
import { readView, type Hybrid } from '../data/useHybrid';
import HybridTheme from '../ds/HybridTheme';
import { Action, Segmented } from '../ds/ui';
import { usePop } from '../ds/usePop';
import { hybridHref, type Place, type Screen } from '../place';
import { HY } from '../words';

export function Mark({ size = 30 }: { size?: number }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 32 32"><path d="M13.6 4h4.8L30 28h-7.2L16 13.2 11.4 23H19l2.3 5H2z" fill="var(--at-accent)" /></svg>;
}

/** How much of the history the drawings rest on. Nothing when it is all there: only a gap is news. */
function Coverage({ h, expert }: { h: Hybrid; expert: boolean }) {
  const m = useMessages(HY);
  const { open, setOpen, root } = usePop();
  if (h.sample && !h.mining) return null;
  const o = h.mining, c = o ? summarizeCoverage(o) : undefined;
  if (o?.activeJob) return <span className="hidden h-8 items-center gap-2 rounded-lg border border-[var(--at-line)] px-3 text-[13px] text-[var(--at-muted)] md:inline-flex" role="status"><span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--at-line)]"><span className="block h-full bg-[var(--at-accent)]" style={{ width: `${o.activeJob.progress}%` }} /></span>{m(expert ? 'covActive' : 'covActiveS', { pct: Math.round(o.activeJob.progress) })}</span>;
  if (c?.kind === 'complete' && !h.offLine) return null;
  if (c?.kind === 'complete' || c?.kind === 'empty') return null;
  const text = c?.kind === 'partial' ? (expert ? m('covPartial', { mined: formatNumber(c.mined), total: formatNumber(c.total) }) : m('covSome')) : m('covUnknown');
  const missing = o?.history ? missingRanges(coverageRows(o.history.monthly, o.mined.monthly)) : [], most = Math.max(1, ...missing.map(r => r.commits));
  return <div ref={root} className="relative hidden md:block">
    <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)} className="inline-flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] text-[var(--at-muted)] hover:bg-[var(--at-panel-2)] hover:text-[var(--at-text)]" data-coverage>
      <span aria-hidden className="h-2 w-2 rounded-full border-2 border-[var(--at-warn)]" style={{ background: c?.kind === 'partial' ? 'linear-gradient(90deg, var(--at-warn) 50%, transparent 50%)' : 'transparent' }} />{text}<ChevronDown size={14} aria-hidden /></button>
    {open && <div role="dialog" aria-label={m(expert ? 'covTitle' : 'covTitleS')} className="hy-panel absolute right-0 top-10 z-50 w-80 p-4 shadow-2xl" style={{ background: 'var(--at-panel-2)' }}>
      <h2 className="text-base font-semibold">{m(expert ? 'covTitle' : 'covTitleS')}</h2>
      <p className="mt-1.5 text-[13px] text-[var(--at-muted)]">{c?.kind === 'partial' ? `${expert ? '' : `${m('covPartialS', { mined: formatNumber(c.mined), total: formatNumber(c.total) })}. `}${m(expert ? 'covPartialBody' : 'covPartialBodyS', { n: formatNumber(c.total - c.mined) })}` : m('covUnknownBody', { mined: o?.mined.count ?? h.line.length })}</p>
      {missing.length > 0 && <><p className="mt-3 text-xs text-[var(--hy-faint)]">{m(expert ? 'covByMonth' : 'covByMonthS')}</p><ul className="mt-1.5 space-y-1.5">{missing.slice(0, 5).map(r => <li key={r.from} className="flex items-center gap-3 text-[13px]"><span className="hy-mono w-[122px] shrink-0 text-xs text-[var(--at-muted)]">{r.from === r.to ? r.from : `${r.from} → ${r.to.slice(5)}`}</span><span className="h-1.5 flex-1 rounded-full bg-[var(--at-line)]"><span className="block h-full rounded-full bg-[var(--at-warn)]" style={{ width: `${r.commits / most * 100}%` }} /></span><span className="w-10 text-right tabular-nums">{r.commits}</span></li>)}</ul></>}
      {h.offLine > 0 && <p className="mt-3 border-t border-[var(--at-line)] pt-3 text-[13px] text-[var(--at-muted)]">{m('covOff', { n: h.offLine })}</p>}
      {h.canMaintain && <Action className="mt-3 w-full" size="s" to={projectHref(h.id)}>{m(expert ? 'covManage' : 'covManageS')}<ArrowUpRight size={14} aria-hidden /></Action>}
    </div>}
  </div>;
}

type Hit = { key: string; group: 'gParts' | 'gCommits' | 'gScreens'; label: string; hint: string; go: () => void };
/** Ctrl K: the parts drawn, the commits of the line, and the screens of this workspace. */
function Finder({ h, at, place }: { h: Hybrid; at?: string; place: Place }) {
  const m = useMessages(HY);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false), opener = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState(''), [cursor, setCursor] = useState(0);
  const [parts, setParts] = useState<{ id: string; name: string; sub: string }[]>([]);
  const step = h.line.find(s => s.hash === at) ?? h.line.at(-1);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setText(''); setCursor(0); setOpen(o => !o); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (!open || !step) return;
    let live = true;
    void readView(h, step).then(v => { if (live && v.status === 'ready' && 'elements' in v.data) setParts(localizeContainerView(v.data, m.language).elements.map(e => ({ id: e.id, name: e.name, sub: e.technology.join(', ') }))); });
    return () => { live = false; };
  }, [open, h, step, m.language]);
  const hits = useMemo<Hit[]>(() => {
    const has = (s: string) => text.toLowerCase().split(/\s+/).every(w => s.toLowerCase().includes(w));
    const to = (screen: Screen, p: Place) => () => navigate(hybridHref(h.id, screen, { mode: place.mode, ...p }));
    const outer = (href: string) => () => navigate(href);
    return [
      ...parts.filter(p => has(`${p.name} ${p.sub}`)).slice(0, 6).map(p => ({ key: `p${p.id}`, group: 'gParts' as const, label: p.name, hint: p.sub, go: to('overview', { at: step?.hash, sel: p.id }) })),
      ...(text ? h.line.filter(s => has(`${s.hash} ${s.title} ${(s.tags ?? []).join(' ')}`)).slice(-6).reverse() : h.line.slice(-3).reverse()).map(s => ({ key: `c${s.id}`, group: 'gCommits' as const, label: s.title.split('\n')[0], hint: place.mode === 'expert' ? `${s.hash} · ${formatDate(s.date)}` : formatDate(s.date), go: to('overview', { at: s.hash }) })),
      ...([['overview', to('overview', {})], ['start', to('start', {})], ['time', to('time', {})], ...(h.sample ? [] : [['map', outer(`/workspace/${h.id}?c4=containers`)], ['flows', outer(`/workspace/${h.id}?c4=flows`)], ['evidence', outer(projectHref(h.id, '/evidence'))], ['learning', outer('/learning')]] as const)] as const)
        .filter(([k]) => has(m(k))).map(([k, go]) => ({ key: `s${k}`, group: 'gScreens' as const, label: m(k), hint: '', go })),
    ];
  }, [text, parts, h, step, navigate, place.mode, m]);
  const close = () => { setOpen(false); opener.current?.focus(); };
  const run = (hit?: Hit) => { if (hit) { setOpen(false); hit.go(); } };
  return <><button ref={opener} type="button" onClick={() => { setText(''); setCursor(0); setOpen(true); }} className="hy-btn" data-size="s" data-kind="quiet" aria-haspopup="dialog" aria-label={m('search')}><Search size={16} aria-hidden /><kbd className="hy-mono hidden text-xs text-[var(--at-muted)] xl:inline">Ctrl K</kbd></button>
    {open && <div className="fixed inset-0 z-[60] flex justify-center bg-black/55 px-4 pt-[14vh]" onPointerDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label={m('search')} className="hy-panel h-fit w-full max-w-xl overflow-hidden" style={{ background: 'var(--at-panel-2)' }} onKeyDown={e => {
        if (e.key === 'Escape') close(); else if (e.key === 'Tab') { /* the dialog holds the focus: its list is walked with the arrows */ } else if (e.key === 'ArrowDown') setCursor(c => Math.min(hits.length - 1, c + 1)); else if (e.key === 'ArrowUp') setCursor(c => Math.max(0, c - 1)); else if (e.key === 'Enter') run(hits[cursor]); else return;
        e.preventDefault(); e.stopPropagation();
      }}>
        <div className="flex items-center gap-3 border-b border-[var(--at-line)] px-4"><Search size={18} aria-hidden className="text-[var(--at-muted)]" />
          <input autoFocus role="combobox" aria-expanded="true" aria-controls="hy-hits" aria-activedescendant={hits[cursor] ? `hy-${hits[cursor].key}` : undefined} value={text} onChange={e => { setText(e.target.value); setCursor(0); }} placeholder={m('searchHint')} className="h-14 w-full bg-transparent text-base text-[var(--at-text)] !outline-none placeholder:text-[var(--hy-faint)]" /></div>
        <ul id="hy-hits" role="listbox" aria-label={m('search')} className="max-h-[52vh] overflow-y-auto p-2">{hits.map((x, i) => <li key={x.key} role="presentation">
          {(i === 0 || hits[i - 1].group !== x.group) && <p className="px-3 pb-1 pt-2 text-xs text-[var(--hy-faint)]">{m(x.group)}</p>}
          <div id={`hy-${x.key}`} role="option" aria-selected={i === cursor} onPointerMove={() => setCursor(i)} onClick={() => run(x)} className={`flex cursor-pointer items-baseline gap-3 rounded-lg px-3 py-2 ${i === cursor ? 'bg-[var(--hy-accent-soft)]' : ''}`}><span className="min-w-0 flex-1 truncate">{x.label}</span><span className="hy-mono shrink-0 text-xs text-[var(--at-muted)]">{x.hint}</span></div>
        </li>)}{!hits.length && <li className="px-3 py-6 text-center text-[var(--at-muted)]">{m('searchNone')}</li>}</ul>
      </div></div>}</>;
}

export default function Shell({ h, screen, place, onMode, children }: { h?: Hybrid; screen: Screen; place: Place; onMode?: (mode: 'expert' | undefined) => void; children: ReactNode }) {
  const m = useMessages(HY);
  const { user } = useAuth();
  const tone = useThemeDefinition().tokens['color-scheme'];
  const id = h?.id ?? '', keep: Place = { mode: place.mode, at: place.at };
  useEffect(() => { document.title = `${m(screen)} · ${h?.name ?? 'ArchTime'} · Hybrid`; }, [m, screen, h?.name]);
  const own: [Screen, typeof House][] = [['overview', House], ['start', CirclePlay], ['time', Clock3]];
  const away: ['map' | 'flows' | 'evidence' | 'learning' | 'manage', typeof House, string][] = !h || h.sample ? [] : [['map', MapIcon, `/workspace/${id}?c4=containers`], ['flows', Waypoints, `/workspace/${id}?c4=flows`], ['evidence', FileSearch, projectHref(id, '/evidence')], ['learning', GraduationCap, '/learning'],
    ...(h.canMaintain ? [['manage', ShieldCheck, projectHref(id)] as ['manage', typeof House, string]] : [])];
  const item = 'group flex h-11 items-center gap-3 whitespace-nowrap rounded-lg px-3 text-sm transition-colors max-xl:justify-center max-xl:px-0';
  const initials = (user?.name ?? '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  return <HybridTheme tone={tone} className="flex h-dvh min-h-[560px] overflow-hidden" data-hybrid>
    <a href="#hy-main" className="skip-link">{m('skip')}</a>
    <aside className="flex w-[68px] shrink-0 flex-col border-r border-[var(--at-line)] bg-[var(--at-sidebar)] px-3 pb-4 xl:w-[220px]">
      <Link to="/preview/hybrid" className="flex h-[60px] items-center gap-3 px-1.5 text-xl font-bold text-[var(--at-text)] max-xl:justify-center" style={{ letterSpacing: '-.02em' }} aria-label="ArchTime"><Mark /><span className="max-xl:hidden">ArchTime</span></Link>
      <nav aria-label={m('nav')} className="mt-3 flex-1 space-y-1">
        {h && own.map(([key, Icon]) => <Link key={key} to={hybridHref(id, key, keep)} aria-current={screen === key ? 'page' : undefined} title={m(key)}
          className={`${item} relative ${screen === key ? 'bg-[var(--hy-accent-soft)] font-semibold text-[var(--at-link)] before:absolute before:-left-3 before:h-7 before:w-[3px] before:rounded-r before:bg-[var(--at-accent)]' : 'text-[var(--at-text)] hover:bg-[var(--at-panel-2)]'}`}><Icon size={19} aria-hidden className={screen === key ? '' : 'text-[var(--at-muted)]'} /><span className="max-xl:sr-only">{m(key)}</span></Link>)}
        {away.length > 0 && <div className="!my-3 border-t border-[var(--at-line)]" />}
        {away.map(([key, Icon, to]) => <Link key={key} to={to} title={`${m(key)}: ${m('opensNow')}`} className={`${item} text-[var(--at-muted)] hover:bg-[var(--at-panel-2)] hover:text-[var(--at-text)]`}><Icon size={19} aria-hidden /><span className="flex-1 max-xl:sr-only">{m(key)}<span className="sr-only">. {m('opensNow')}</span></span><ArrowUpRight size={14} aria-hidden className="opacity-50 max-xl:hidden" /></Link>)}
      </nav>
      <div className="border-t border-[var(--at-line)] pt-3">
        <Link to="/settings" title={m('settings')} className={`${item} text-[var(--at-muted)] hover:text-[var(--at-text)]`}><Settings size={19} aria-hidden /><span className="max-xl:sr-only">{m('settings')}</span></Link>
        <div className="mt-1 flex items-center gap-3 px-1 max-xl:justify-center"><Link to="/profile" title={m('profile')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--hy-accent-soft)] text-xs font-semibold text-[var(--at-link)]">{initials || '·'}</Link><span className="min-w-0 flex-1 truncate text-sm max-xl:hidden">{user?.name}</span></div>
      </div>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-[60px] shrink-0 items-center gap-3 border-b border-[var(--at-line)] px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <FolderGit2 size={20} aria-hidden className="shrink-0 text-[var(--at-muted)]" />
          <Link to="/preview/hybrid" title={m('switch')} className="min-w-0 truncate text-[15px] font-semibold text-[var(--at-text)] hover:text-[var(--at-link)]">{h ? h.repo?.path ?? h.name : 'ArchTime'}</Link>
          {h?.branch && <span title={m('branchHelp')} className="flex shrink-0 items-center gap-2 border-l border-[var(--at-line)] pl-3 text-sm text-[var(--at-muted)] max-xl:hidden"><GitBranch size={16} aria-hidden />{h.branch}</span>}
          {h?.sample && <span title={m('sampleHelp')} className="flex h-8 shrink-0 items-center gap-2 rounded-lg border border-[var(--at-accent)] px-3 text-[13px] font-medium text-[var(--at-link)]" data-sample><Database size={14} aria-hidden />{m('sample')}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* On the Time page the simple view says it once, beside the result (DataNote). */}
          {h && (screen !== 'time' || place.mode === 'expert') && <Coverage h={h} expert={place.mode === 'expert'} />}
          {onMode && <Segmented size="s" label={m('mode')} value={place.mode ?? 'simple'} options={[{ value: 'simple', label: m('simple') }, { value: 'expert', label: m('expert') }]} onChange={v => onMode(v === 'expert' ? 'expert' : undefined)} />}
          {h && <Finder h={h} at={place.at} place={place} />}
          <LanguageSwitch className="max-lg:hidden" /><ThemeSwitch />
          {user && <NotificationBell userId={user.id} />}
        </div>
      </header>
      <main id="hy-main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-4">{children}</main>
    </div>
  </HybridTheme>;
}
