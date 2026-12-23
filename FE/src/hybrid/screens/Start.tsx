import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronUp, Sparkles } from 'lucide-react';
import { useAuth } from '@/auth/auth-context';
import { featureLink } from '@/components/c4/journey-words';
import { useFeatureCatalog } from '@/components/c4/useFeatureCatalog';
import { notesIn } from '@/features/c4/journey-notes';
import type { Feature } from '@/features/c4/story';
import { getAssignableMembers, getMyPaths, type MyPath, type ProjectMember } from '@/features/onboarding-api';
import { learningHref } from '@/features/onboarding-context';
import { pathOfWorkspace, peopleToAsk } from '@/features/workspace-start';
import { useMessages } from '@/i18n/define';
import { formatDate } from '@/i18n/format';
import Art from '../assets/Art';
import type { ArtName } from '../assets/registry';
import { useView, type Hybrid } from '../data/useHybrid';
import { useGuide } from '../data/useGuide';
import { Action, Badge } from '../ds/ui';
import { usePop } from '../ds/usePop';
import { sameCommit } from '../lib/guide';
import { offered } from '../lib/suggest';
import { hybridHref, type usePlace } from '../place';
import { ChangeSketch, Choice, FlowSketch, Hero, MapSketch, Order } from '../parts/StartParts';
import { NoLine } from '../parts/States';
import { HY } from '../words';

const journeyHref = (h: Hybrid, f: Feature, snapshotId: string) => {
  const q = new URLSearchParams({ c4: 'flows' });
  for (const [k, v] of Object.entries(featureLink(f))) if (v) q.set(k, v);
  return `/workspace/${encodeURIComponent(h.id)}?${q}#${new URLSearchParams({ project: h.id, snapshot: snapshotId })}`;
};

const More = ({ art, title, hint, to }: { art: ArtName; title: string; hint?: ReactNode; to?: string }) => {
  const body = <><Art name={art} size={40} /><span className="min-w-0 flex-1"><b className="flex items-center gap-1.5 text-sm font-semibold">{title}{to && <ArrowUpRight size={13} aria-hidden className="shrink-0 text-[var(--hy-faint)]" />}</b><span className="block text-[13px] leading-5 text-[var(--at-muted)]">{hint}</span></span></>;
  const look = 'flex min-w-0 items-center gap-3 rounded-xl px-3 py-2';
  return to ? <Link to={to} className={`${look} text-[var(--at-text)] transition-colors hover:bg-[var(--at-hover)]`}>{body}</Link> : <div className={look}>{body}</div>;
};
/** Everything that helps someone learn, in one place: closed, it is a line; the path they were given, if any, is said on it. */
function Help({ children, path }: { children: ReactNode; path?: { to: string; text: string } }) {
  const m = useMessages(HY), { open, setOpen, root } = usePop();
  return <section ref={root as React.RefObject<HTMLElement & HTMLDivElement>} aria-label={m('help')} className="hy-panel relative flex min-h-[60px] shrink-0 items-center gap-3.5 py-2 pl-3.5 pr-3" data-more>
    <Art name="learning-path" size={42} /><p className="min-w-0 flex-1"><b className="block text-[15px] font-semibold leading-5">{m('help')}</b><span className="block truncate text-[13px] text-[var(--at-muted)]">{path?.text ?? m('helpHint')}</span></p>
    {path && <Action size="s" to={path.to}>{m('goOn')}</Action>}
    <Action size="s" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">{m('helpOpen')}<ChevronUp size={15} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} /></Action>
    {open && <div role="dialog" aria-label={m('help')} className="hy-panel absolute bottom-[calc(100%+8px)] right-0 z-40 grid w-full max-w-[720px] gap-1 p-2 sm:grid-cols-2" style={{ background: 'var(--at-panel-2)', boxShadow: 'var(--at-shadow-overlay)' }} data-help>{children}</div>}
  </section>;
}

/** What was read belongs to another commit than the one on view. */
const ELSEWHERE = { status: 'unavailable' as const };

export default function Start({ h, nav }: { h: Hybrid; nav: ReturnType<typeof usePlace> }) {
  const m = useMessages(HY);
  const { user } = useAuth(), expert = nav.place.mode === 'expert';
  const step = h.line.find(s => s.hash === nav.place.at) ?? h.line.at(-1), id = step?.id;
  const { now: drawn } = useView(h, step);
  const read = useFeatureCatalog(h.id, { source: h.source, snapshotId: id, enabled: !!id && !h.sample });
  // Features read at another commit are not this one's.
  const catalog = read.status === 'ready' && read.hash && step && !sameCommit(read.hash, step.fullHash ?? step.hash) ? ELSEWHERE : read;
  const notes = useMemo(() => notesIn({ repository: h.repo?.url, commit: step?.fullHash }), [h.repo?.url, step?.fullHash]);
  const questions = useMemo(() => (catalog.status === 'ready' ? offered(catalog.features, notes) : []), [catalog, notes]);
  const [turn, setTurn] = useState(0);
  const reading = useGuide(h, step), guide = reading.status === 'ready' ? reading.guide : undefined;
  // These two are about the person and the workspace, not about a commit. `null`: none given; `false`: it could not be read.
  const [path, setPath] = useState<MyPath | null | false>(), [people, setPeople] = useState<ProjectMember[]>([]);
  useEffect(() => {
    if (h.sample) return;
    const c = new AbortController(), on = <T,>(set: (v: T) => void) => (v: T) => { if (!c.signal.aborted) set(v); };
    getMyPaths(c.signal).then(on(list => setPath(pathOfWorkspace(list, h.id)))).catch(on(() => setPath(false)));
    getAssignableMembers(h.id, c.signal).then(on(list => setPeople(peopleToAsk(list)))).catch(on(() => setPeople([])));
    return () => c.abort();
  }, [h.id, h.sample]);

  if (!step) return <><h1>{m('sTitle')}</h1><NoLine h={h} expert={expert} /></>;
  const none = catalog.status === 'unavailable' || (catalog.status === 'ready' && !catalog.features.length);
  const keep = { mode: nav.place.mode, at: nav.place.at }, here = `/workspace/${encodeURIComponent(h.id)}`, frag = `#${new URLSearchParams({ project: h.id, snapshot: step.id })}`;
  // Only this commit's own map: the one before it may still be held by the page that drew it.
  const view = drawn.status === 'ready' && 'elements' in drawn.data ? drawn.data : undefined;
  const app = view?.elements.find(e => e.kind === 'api' && e.drillable) ?? view?.elements.find(e => e.drillable);
  const asked = people.find(p => p.userId !== user?.id) ?? people[0];

  return <>
    <div className="flex shrink-0 items-center gap-4"><h1 className="min-w-0 flex-1 truncate max-xl:!text-[26px]">{m('sTitle')}</h1>{nav.place.at && step.hash !== nav.place.at && <Badge tone="warn">{m('notOnLine', { hash: nav.place.at.slice(0, 10) })}</Badge>}<span className="flex items-center gap-3 text-sm text-[var(--at-muted)]" data-commit={step.hash}>{expert ? <><span className="hy-mono rounded-lg border border-[var(--at-overlay-edge)] bg-[var(--at-panel)] px-3 py-1.5 text-[var(--at-text)]" title={step.title}>{step.hash}</span>{formatDate(step.date)}</> : m('asOf', { date: formatDate(step.date) })}</span></div>
    {questions.length ? <Hero key={questions[turn % questions.length].id} h={h} feature={questions[turn % questions.length]} notes={notes} guide={guide} snapshotId={step.id} to={journeyHref(h, questions[turn % questions.length], step.id)} expert={expert} onNext={questions.length > 1 ? () => setTurn(turn + 1) : undefined} />
      : <section className="hy-panel hy-dots flex min-h-[250px] flex-[1.6] items-center gap-10 overflow-hidden px-10" data-hero="none">
        {catalog.status === 'loading' && !h.sample ? <div className="flex-1" role="status"><p className="text-[var(--at-muted)]">{m('reading')}</p><div className="hy-skeleton mt-4 h-9 w-96 max-w-full" /><div className="hy-skeleton mt-3 h-9 w-64 max-w-full" /></div>
          : guide?.readingOrder.length ? <div className="flex-1" data-order-hero><p className="flex items-center gap-2 text-sm font-semibold text-[var(--at-link)]"><Sparkles size={17} aria-hidden />{m('sHint')}</p><h2 className="mt-3 !text-[30px] font-bold !leading-10">{m('orderHero')}</h2><p className="mt-3 max-w-md text-[var(--at-muted)]">{m('orderHeroHint', { count: guide.readingOrder.length })}</p><Action className="mt-6" kind="main" size="l" to={`${here}?tab=start${frag}`}>{m('orderOpen')}<ArrowRight size={19} aria-hidden /></Action></div>
          : <div className="flex-1"><h2 className="!text-[28px] font-bold !leading-9">{h.sample ? m('sampleHero') : m('noFeature')}</h2><p className="mt-3 max-w-md text-[var(--at-muted)]">{m('noFeatureHint')}</p><Action className="mt-6" kind="main" size="l" to={hybridHref(h.id, h.sample ? 'time' : 'overview', keep)}>{m(h.sample ? 'exChange' : 'exMap')}<ArrowRight size={19} aria-hidden /></Action></div>}
        <Art name="documentation" size={280} eager className="!h-[clamp(200px,31vh,300px)] !w-[clamp(200px,31vh,300px)] max-lg:hidden" />
        {guide && guide.readingOrder.length > 0 && catalog.status !== 'loading' && <div className="w-[264px] shrink-0 rounded-2xl border border-[var(--at-line)] bg-[var(--at-floor-color)] p-3.5 max-xl:hidden"><Order groups={guide.readingOrder.slice(0, 3)} expert={expert} /></div>}</section>}

    <h2 className="mt-1 shrink-0 text-xl font-semibold">{m('explore')}</h2>
    <div className="grid min-h-[158px] flex-1 shrink-0 gap-3.5 md:grid-cols-3">
      <Choice name="map" to={hybridHref(h.id, 'overview', keep)} title={m('exMap')} hint={view ? m('partsN', { count: view.elements.length }) : drawn.status === 'none' ? m('noMap') : undefined}>
        <MapSketch elements={view?.elements} />
      </Choice>
      <Choice name="time" to={hybridHref(h.id, 'time', { mode: nav.place.mode })} title={m('exChange')} hint={m('commitsMined', { count: h.line.length, from: formatDate(h.line[0].date), to: formatDate(h.line.at(-1)!.date) })}>
        <ChangeSketch line={h.line} /></Choice>
      <Choice name="flow" to={h.sample || none ? undefined : `${here}?c4=flows${frag}`} title={m('exFlow')} hint={h.sample ? m('notInSample') : none ? m('noFeature') : catalog.status === 'ready' ? (expert ? m('screensX', { screens: catalog.screens, endpoints: catalog.endpoints, paths: catalog.features.length }) : catalog.screens ? m('screensN', { count: catalog.screens }) : m('requestsN', { count: catalog.endpoints })) : undefined}>
        <FlowSketch /></Choice>
    </div>
    {!h.sample && <Help path={path ? { to: learningHref(h.id, path.pathId), text: `${m('path')}: ${m('done', { done: path.done, total: path.total })}` } : undefined}>
      <More art="module" title={m('order')} hint={guide?.readingOrder[0] ? m('first', { name: guide.readingOrder[0].names[0] }) : reading.status === 'none' ? m('guideNone') : m('orderShort')} to={`${here}?tab=start${frag}`} />
      <More art="learning-path" title={m('path')} hint={path === undefined ? '…' : path === false ? m('pathUnknown') : path ? m('done', { done: path.done, total: path.total }) : m('noPath')} to={path ? learningHref(h.id, path.pathId) : '/learning'} />
      <More art="source-code" title={m('tours')} hint={m('toursHint')} to="/learning" />
      <More art="component" title={m('quiz')} hint={m('quizHint')} to={app ? `${here}?${new URLSearchParams({ c4: 'components', container: app.id, challenge: '1' })}${frag}` : `${here}?tab=start${frag}`} />
      <More art="email" title={asked ? m('ask', { name: asked.name }) : m('askNone')} hint={m('askHint')} />
    </Help>}
  </>;
}
