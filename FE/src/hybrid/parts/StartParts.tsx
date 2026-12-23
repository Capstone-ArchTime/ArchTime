// What "Start here" is made of: the question asked first, and the three ways to look around. Drawn from this repository's
// own data, the same way in the preview (screens/Start) and on the workspace page (pilot/StartPilot).
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FileCode2, RefreshCw, Sparkles } from 'lucide-react';
import { featureTitle, QUESTION_MSG } from '@/components/c4/journey-words';
import { noteFor, type JourneyNote } from '@/features/c4/journey-notes';
import { playSeconds, type Feature, type Scene } from '@/features/c4/story';
import type { Step } from '@/features/c4/timeline';
import type { C4Element } from '@/features/c4/types';
import type { OnboardingGuide } from '@/features/onboarding-guide';
import { useMessages } from '@/i18n/define';
import Art from '../assets/Art';
import { artUrl } from '../assets/files';
import { artOf, type ArtName } from '../assets/registry';
import type { Hybrid } from '../data/useHybrid';
import { useWalk } from '../data/useJourney';
import { Action } from '../ds/ui';
import { ask, askedOfFeature } from '../lib/ask';
import { carried } from '../lib/carried';
import { sceneArt } from '../lib/journey';
import { changeOf } from '../lib/line';
import { shortName } from '../lib/suggest';
import { HY } from '../words';

/** The same stops for someone who does not read code. */
const STOP_WORD: Partial<Record<Scene['role'], 'stopScreen' | 'stopAsk' | 'stopData' | 'stopOut'>> = { screen: 'stopScreen', trigger: 'stopScreen', client: 'stopScreen', request: 'stopAsk', data: 'stopData', external: 'stopOut' };
/** Four stops of the real walk: where it starts, the request, the code that does the work, where it ends. */
function stops(scenes: Scene[]) {
  const at = (r: (s: Scene) => boolean) => scenes.find(r);
  const all = [scenes[0], at(s => s.role === 'request'), [...scenes].reverse().find(s => s.lane === 'server' && s.role !== 'request'), scenes[scenes.length - 1]];
  return [...new Set(all.filter((s): s is Scene => !!s))].sort((a, b) => a.index - b.index);
}

export function Hero({ h, feature: f, notes, guide, snapshotId, to, expert, names, onNext, onBegin, answered, className = '' }: {
  h: Pick<Hybrid, 'id' | 'source'>; feature: Feature; notes: readonly JourneyNote[]; guide?: OnboardingGuide; snapshotId: string;
  /** Where the journey opens. */ to: string; /** The journey it opens always ends with a scene that answers. */ answered?: boolean;
  /** The code's own names, files and lines; without it, what each stop is, in words. */ expert: boolean;
  names?: ReadonlyMap<string, string>; onNext?: () => void; onBegin?: () => void; className?: string;
}) {
  const m = useMessages(HY), w = useMessages(QUESTION_MSG);
  const note = noteFor(f.entry.method, f.entry.path, notes), plain = note?.conclusion?.plain;
  const walk = useWalk(h, f, snapshotId);
  const title = ask(m, w, askedOfFeature(f), plain, expert);
  const scenes = walk.status === 'ready' ? walk.scenes : [], count = walk.status !== 'ready' ? 0 : answered ? walk.scenes.length + 1 : walk.count;
  const last = plain?.steps.at(-1)?.callee;
  const nodes = walk.status === 'ready' ? walk.flow.nodes : [];
  const pin = nodes.find(n => last && n.name === last && n.file) ?? [...scenes].reverse().find(s => s.lane === 'server' && s.steps[0].node.file)?.steps[0].node;
  const order = plain?.result === 'reading-order' && guide ? guide.readingOrder.slice(0, 3) : undefined;
  return <section className={`hy-panel hy-dots relative flex min-h-[270px] flex-[1.6] shrink-0 items-stretch overflow-hidden ${className}`} data-hero={f.id}>
    <div className="relative z-10 flex w-[44%] min-w-[330px] flex-col justify-center py-6 pl-8 max-lg:w-full max-lg:pr-8">
      <p className="flex items-center gap-2 text-sm font-semibold text-[var(--at-link)]"><Sparkles size={17} aria-hidden />{m('sHint')}</p>
      <h2 className="mt-3 !text-[clamp(24px,2.4vw,42px)] font-bold !leading-[1.24]" style={{ textWrap: 'balance' }}>{title}</h2>
      <p className="mt-3 flex min-h-6 flex-wrap items-center gap-x-2.5 text-[15px] text-[var(--at-muted)]">{walk.status === 'loading' ? <span className="hy-skeleton h-5 w-44" /> : scenes.length > 0 ? <><span data-steps={count}>{m('steps', { count })}</span><span aria-hidden>·</span><span>{m('runs', { n: playSeconds(count) })}</span></> : expert ? featureTitle(w, f, undefined, notes).request : null}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Action kind="main" size="l" to={to} state={carried(title, m.language)} onClick={onBegin} data-begin>{m('begin')}<ArrowRight size={19} aria-hidden /></Action>
        {onNext && <Action kind="quiet" onClick={onNext}><RefreshCw size={16} aria-hidden />{m('another')}</Action>}
      </div>
    </div>
    <div aria-hidden className="relative flex min-w-0 flex-1 items-center justify-center gap-0 pr-8 max-xl:pr-3 max-lg:hidden">
      <div className="relative shrink-0 pt-7"><Art name={plain ? 'documentation' : 'source-code'} size={plain ? 330 : 250} eager className="!h-[clamp(200px,min(34vh,22vw),420px)] !w-[clamp(200px,min(34vh,22vw),420px)]" />
        {expert && pin?.file && <span title={pin.file} className="hy-mono absolute left-[26%] top-0 flex max-w-[210px] items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--at-line-strong)] bg-[var(--at-panel)] px-3 py-1.5 text-[13px]"><FileCode2 size={15} className="shrink-0 text-[var(--hy-front)]" /><span className="truncate">{pin.file.split('/').pop()}</span>{pin.startLine ? <span className="-ml-2">:{pin.startLine}</span> : null}<span className="absolute left-7 top-full h-7 w-px bg-[var(--at-line-strong)]" /><span className="absolute left-[25px] top-[calc(100%+26px)] h-1.5 w-1.5 rounded-full bg-[var(--at-line-strong)]" /></span>}</div>
      <span className="relative -ml-6 h-0.5 w-14 shrink-0 bg-[var(--at-accent)]"><span className="absolute -right-1.5 -top-[5px] h-3 w-3 rounded-full border-2 border-[var(--at-accent)] bg-[var(--at-panel)]" /></span>
      <div className="w-[264px] shrink-0 rounded-2xl border border-[var(--at-line)] bg-[var(--at-floor-color)] p-3.5 max-xl:w-[224px] max-xl:p-3">
        {order ? <Order groups={order} names={names} expert={expert} />
          : walk.status === 'loading' ? <div className="space-y-2">{[0, 1, 2, 3].map(i => <div key={i} className="hy-skeleton h-10" />)}</div>
            : <ol>{stops(scenes).map((s, i) => <li key={s.index}>{i > 0 && <span className="ml-[26px] block h-3 w-0.5 bg-[var(--at-accent)]" />}<span className="flex items-center gap-2.5 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel-2)] px-2 py-1.5"><Art name={sceneArt(s, f.trigger === 'open')} size={34} eager /><span className="min-w-0 flex-1 truncate text-[13px] font-medium">{expert ? stopName(s) : m(STOP_WORD[s.role] ?? 'stopWork')}</span></span></li>)}</ol>}
      </div>
    </div>
  </section>;
}
/** The first groups of the workspace's own reading order: numbered, never joined by arrows, since the order is not who uses whom. */
export function Order({ groups, names, expert }: { groups: OnboardingGuide['readingOrder']; expert: boolean; names?: ReadonlyMap<string, string> }) {
  const m = useMessages(HY), called = (g: OnboardingGuide['readingOrder'][number]) => g.names.map((n, i) => names?.get(g.componentIds[i] ?? '') ?? n);
  return <><p className="mb-2.5 text-[13px] font-semibold">{m('orderFirst')}</p><ol className="space-y-2">{groups.map((g, i) => <li key={g.order} title={called(g).join(', ')} className="flex items-center gap-3 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel-2)] px-3 py-2 text-[13px] font-medium"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--hy-accent-soft)] text-xs font-semibold text-[var(--at-link)]">{i + 1}</span><span className="line-clamp-2 min-w-0 flex-1 leading-[1.3]">{expert ? called(g)[0] : shortName(called(g)[0])}</span>{g.names.length > 1 && <span className="text-xs text-[var(--at-muted)]">+{g.names.length - 1}</span>}</li>)}</ol><p className="mt-2.5 text-xs leading-4 text-[var(--at-muted)]">{m('orderNote')}</p></>;
}
const stopName = (s: Scene) => { const n = s.steps[0].node; return s.role === 'request' ? n.name : n.name.replace(/^.*\./, x => (x.length > 18 ? '' : x)); };

const Box = ({ x, y, children, art, dash }: { x: number; y: number; children?: ReactNode; art?: ArtName; dash?: boolean }) => <g transform={`translate(${x} ${y})`}><rect x={-18} y={-18} width={36} height={36} rx={9} fill="var(--at-panel-2)" stroke="var(--at-line-strong)" strokeWidth={1.4} strokeDasharray={dash ? '4 4' : undefined} />{art && artUrl(art) && <image href={artUrl(art)} x={-14} y={-14} width={28} height={28} />}{children}</g>;
const Pic = ({ name, x, y, size }: { name: ArtName; x: number; y: number; size: number }) => <image href={artUrl(name)} x={x} y={y} width={size} height={size} />;
const line = { fill: 'none', stroke: 'var(--hy-edge)', strokeWidth: 1.7 } as const;

/** The three ways to look around: a small drawing of what each page shows, made from this repository's own numbers. */
export function Choice({ to, title, hint, children, name }: { to?: string; title: string; hint?: string; children: ReactNode; name: string }) {
  const look = 'hy-panel flex min-h-[158px] flex-1 flex-col overflow-hidden text-[var(--at-text)]', body = <>
    <span aria-hidden className="relative flex min-h-0 flex-1 items-center justify-center px-5 pt-3">{children}</span>
    <span className="flex items-center gap-3 px-5 pb-3.5"><span className="min-w-0 flex-1"><b className="block text-lg font-semibold leading-6">{title}</b><span className="line-clamp-2 min-h-5 text-[13px] leading-5 text-[var(--at-muted)]">{hint}</span></span>{to && <ArrowRight size={22} aria-hidden className="hy-go shrink-0 text-[var(--at-accent)]" />}</span></>;
  return to ? <Link to={to} className={`${look} hy-choice`} data-choice={name}>{body}</Link> : <div className={`${look} opacity-60`} data-choice={name}>{body}</div>;
}

const spread = (n: number) => (n <= 1 ? [66] : n === 2 ? [36, 96] : [22, 66, 110]);
/** The applications found at this commit: up to two in front, the one that serves them, up to three around. */
export function MapSketch({ elements }: { elements?: readonly C4Element[] }) {
  const front = elements?.filter(e => e.kind === 'web-app' || e.kind === 'person').slice(0, 2) ?? [], around = elements?.filter(e => e.kind === 'datastore' || e.kind === 'external').slice(0, 3) ?? [];
  const app = elements?.find(e => e.kind === 'api' && e.drillable) ?? elements?.find(e => e.drillable);
  return <svg viewBox="0 0 340 132" className="h-full max-h-[210px] w-full">{spread(Math.max(1, front.length)).map((y, i) => <g key={i}><path d={`M68 ${y}H94q8 0 8 ${y === 66 ? '0' : y < 66 ? '8' : '-8'}V66H128`} {...line} /></g>)}
          {spread(Math.max(1, around.length)).map((y, i) => <path key={i} d={y === 66 ? 'M212 66H272' : `M212 66H230q8 0 8 ${y < 66 ? -8 : 8}V${y < 66 ? y + 8 : y - 8}q0 ${y < 66 ? -8 : 8} 8 ${y < 66 ? -8 : 8}H272`} {...line} />)}
          {spread(Math.max(1, front.length)).map((y, i) => <Box key={i} x={50} y={y} art={front[i] && artOf(front[i])} />)}{spread(Math.max(1, around.length)).map((y, i) => <Box key={i} x={290} y={y} art={around[i] && artOf(around[i])} />)}<Pic name={app ? artOf(app) : 'server'} x={118} y={13} size={106} /></svg>;
}
/** The last commits of the line, each as tall as the dependencies it changed. */
export function ChangeSketch({ line: steps }: { line: readonly Step[] }) {
  const recent = steps.slice(-16).map(s => changeOf(s)), most = Math.max(1, ...recent.map(c => (c ? c.added + c.removed : 0)));
  return <svg viewBox="0 0 340 132" className="h-full max-h-[210px] w-full"><path d="M14 92H326" stroke="var(--at-line-strong)" strokeWidth={1.6} />{recent.map((c, i) => { const n = c ? c.added + c.removed : 0, hh = c ? Math.max(3, Math.sqrt(n / most) * 58) : 8, x = 22 + i * (300 / Math.max(1, recent.length)); return <rect key={i} x={x} y={92 - hh} width={9} height={hh} rx={2} fill={c ? (i === recent.length - 1 ? 'var(--at-accent)' : 'var(--hy-bar)') : 'none'} stroke={c ? 'none' : 'var(--hy-bar)'} strokeDasharray="2 2" />; })}<Pic name="timeline" x={117} y={12} size={108} /></svg>;
}
export const FlowSketch = () => <svg viewBox="0 0 340 132" className="h-full max-h-[210px] w-full"><g fill="none" stroke="var(--at-success)" strokeWidth={1.8} strokeDasharray="5 5"><path d="M92 82H112q8 0 8-8V52q0-8 8-8H146" /><path d="M186 44H202q8 0 8 8V82q0 8 8 8H252" /></g><Box x={166} y={44}><path d="M-7 -4-11 0-7 4M7 -4 11 0 7 4M2-7-2 7" fill="none" stroke="var(--at-text)" strokeWidth={1.7} strokeLinecap="round" /></Box><Pic name="web-app" x={8} y={34} size={82} /><Pic name="database" x={250} y={30} size={86} /></svg>;
