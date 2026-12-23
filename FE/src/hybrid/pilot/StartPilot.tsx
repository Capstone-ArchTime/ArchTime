import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, Footprints, MessageCircleQuestionMark, Pickaxe, Sparkles, Undo2, X } from 'lucide-react';
import { useAuth } from '@/auth/auth-context';
import { ARCH_MSG } from '@/components/architecture/architecture-messages';
import { featureLink, type FlowLink } from '@/components/c4/journey-words';
import { useJourneyNotes } from '@/components/c4/journey-scope';
import { useFeatureCatalog } from '@/components/c4/useFeatureCatalog';
import { ReadingOrder } from '@/components/onboarding/WhereToStart';
import { EVOLUTION_MARK, type Evolution } from '@/features/architecture/evolution';
import { shownStyles, type ArchitectureOverview } from '@/features/architecture/overview';
import { useAskAi } from '@/features/ask-ai-context';
import { sectionFeature } from '@/features/c4/journey-notes';
import { apiC4Source } from '@/features/c4/source';
import { getAssignableMembers, getMyPaths, getWorkspaceRefs, type MyPath, type ProjectMember, type WorkspaceDecision } from '@/features/onboarding-api';
import { learningHref, mentorHref } from '@/features/onboarding-context';
import { progressText } from '@/features/onboarding-view';
import { projectHref } from '@/features/project-routes';
import { projectRoleLabel } from '@/features/role-labels';
import { useSimple } from '@/features/view-mode';
import { keyDecisions, pathOfWorkspace, peopleToAsk } from '@/features/workspace-start';
import { useMessages } from '@/i18n/define';
import { formatDate } from '@/i18n/format';
import Art from '../assets/Art';
import type { ArtName } from '../assets/registry';
import { useGuide } from '../data/useGuide';
import { useView } from '../data/useHybrid';
import { HybridRegion } from '../ds/HybridTheme';
import { Action, Notice } from '../ds/ui';
import { sameCommit } from '../lib/guide';
import { fetchJourney } from '../load';
import { offered, shortName } from '../lib/suggest';
import { ChangeSketch, Choice, FlowSketch, Hero, MapSketch, Order } from '../parts/StartParts';
import { HY } from '../words';
import { useLine } from './useLine';
import { PILOT } from './words';

const HELP = ['order', 'path', 'decisions', 'changes', 'look', 'people'] as const;
type HelpId = (typeof HELP)[number];
const HELP_ART: Record<HelpId, ArtName> = { order: 'module', path: 'learning-path', decisions: 'documentation', changes: 'timeline', look: 'component', people: 'email' };
/** What was read belongs to another commit than the one on view. */
const ELSEWHERE = { status: 'unavailable' as const };
const CHANGES_SHOWN = 4;
/** The question grows with the window, but not into an empty hall. */
const TALL = 'max-h-[460px] max-lg:max-h-[330px]';

/** A way into another view of the workspace, with what is there. */
const Way = ({ art, title, hint, onClick }: { art: ArtName; title: string; hint: string; onClick: () => void }) => <button type="button" onClick={onClick} className="hy-choice flex min-w-0 items-center gap-3 rounded-xl border border-[var(--at-line)] px-3 py-2.5 text-left">
  <Art name={art} size={40} /><span className="min-w-0 flex-1"><b className="block text-sm font-semibold">{title}</b><span className="block text-[13px] leading-5 text-[var(--at-muted)]">{hint}</span></span><ArrowRight size={16} aria-hidden className="hy-go shrink-0 text-[var(--at-accent)]" /></button>;

/**
 * "Start here" of a workspace in the Hybrid look (on trial, see hybrid/load.ts): one question to begin with, three ways
 * to look around, and everything the usual page helps with (WorkspaceStart), folded until asked for. It reads the same
 * data through the same requests, at the snapshot of the address. The question shown and the part unfolded are in the
 * address too, so Back from a journey returns to them.
 */
export default function StartPilot({ projectId, projectName: name, role, mined: known, onMine, overview, evolution, names, onContainers, onMap, onComponent, onFlow, onChallenge, snapshotId, hash, onOld }: {
  projectId: string; projectName: string; role: string | null; mined: boolean | null; onMine?: () => void;
  overview: ArchitectureOverview | null; evolution: Evolution | null; names?: ReadonlyMap<string, string>;
  onContainers: () => void; onMap: () => void; onComponent: (componentId: string) => void; onFlow?: (link: FlowLink) => void; onChallenge?: () => void;
  snapshotId?: string; hash: string; onOld: () => void;
}) {
  const m = useMessages(HY), p = useMessages(PILOT), a = useMessages(ARCH_MSG);
  const expert = !useSimple(), askAi = useAskAi(), { user } = useAuth();
  const navigate = useNavigate(), [search] = useSearchParams();

  // ---- the address: ?tab=start&q=<which question>&help=<which part>, and the snapshot in the fragment, as everywhere here
  const turn = Math.max(0, Number.parseInt(search.get('q') ?? '', 10) || 0);
  const help = HELP.find(id => id === search.get('help'));
  const go = (next: { q?: number; help?: HelpId | null }) => {
    const q = next.q ?? turn, open = next.help === undefined ? help : next.help, params = new URLSearchParams({ tab: 'start' });
    if (q) params.set('q', String(q));
    if (open) params.set('help', open);
    navigate({ search: params.toString(), hash }, { replace: true });
  };
  const link = (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return `?${q}${hash && !hash.startsWith('#') ? '#' : ''}${hash}`;
  };

  // ---- what is known of the snapshot on view
  const read = useLine(projectId, snapshotId), line = read.status === 'ready' ? read.line : [];
  const mined = known ?? (read.status === 'ready' ? read.points.length > 0 : null);
  const id = snapshotId ?? line.at(-1)?.id;
  const step = read.status === 'ready' && id ? line.find(s => s.id === id) ?? read.points.find(s => s.id === id) : undefined;
  const h = useMemo(() => ({ id: projectId, source: apiC4Source, sample: false }), [projectId]);
  const { now: drawn } = useView(h, step);
  const listed = useFeatureCatalog(projectId, { source: apiC4Source, snapshotId: step?.id, enabled: !!step && !!onFlow });
  const catalog = listed.status === 'ready' && listed.hash && step && !sameCommit(listed.hash, step.fullHash ?? step.hash) ? ELSEWHERE : listed;
  const notes = useJourneyNotes(step?.fullHash);
  const questions = useMemo(() => (catalog.status === 'ready' ? offered(catalog.features, notes) : []), [catalog, notes]);
  const why = catalog.status === 'ready' ? sectionFeature(catalog.features, 'reading-order', notes) : undefined;
  const reading = useGuide(h, step), guide = reading.status === 'ready' ? reading.guide : undefined;
  const view = drawn.status === 'ready' && 'elements' in drawn.data ? drawn.data : undefined;

  // ---- the person and the workspace. `null`: none; `false`: it could not be read.
  const [path, setPath] = useState<MyPath | null | false>(), [people, setPeople] = useState<ProjectMember[] | false>(), [decisions, setDecisions] = useState<WorkspaceDecision[] | false>();
  useEffect(() => {
    const c = new AbortController(), on = <T,>(set: (v: T) => void) => (v: T) => { if (!c.signal.aborted) set(v); };
    getMyPaths(c.signal).then(list => pathOfWorkspace(list, projectId)).then(on(setPath), on(() => setPath(false)));
    getAssignableMembers(projectId, c.signal).then(peopleToAsk).then(on(setPeople), on(() => setPeople(false)));
    getWorkspaceRefs(projectId, c.signal).then(refs => keyDecisions(refs.decisions)).then(on(setDecisions), on(() => setDecisions(false)));
    return () => c.abort();
  }, [projectId]);
  const [allChanges, setAllChanges] = useState(false);

  // The journey the main button opens is fetched ahead, so its first picture is there when the button is pressed.
  useEffect(() => { fetchJourney().catch(() => { /* asked for again when it is opened */ }); }, []);

  // Opened, or come back to: the part is brought into view, below what the page starts with.
  const box = useRef<HTMLElement>(null), helpOpen = !!help;
  useEffect(() => { if (helpOpen) box.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [helpOpen]);

  const scope = overview?.identification.scopes[0], style = scope ? shownStyles(scope).confirmed[0] : undefined;
  const changes = evolution?.items ?? [], askable = people || [];
  const waiting = read.status === 'loading' || (!!step && catalog.status === 'loading');
  const f = questions.length ? questions[turn % questions.length] : undefined;
  const none = catalog.status === 'unavailable' || (catalog.status === 'ready' && !catalog.features.length);
  const parts = HELP.filter(x => mined !== false || x === 'path' || x === 'people' || (x === 'decisions' && !!decisions && decisions.length > 0));
  const open = help && parts.includes(help) ? help : undefined;
  const line2: Record<HelpId, string> = {
    order: guide?.readingOrder[0] ? m('first', { name: (expert ? String : shortName)(names?.get(guide.readingOrder[0].componentIds[0] ?? '') ?? guide.readingOrder[0].names[0]) }) : p('h_order_'),
    path: path === undefined ? '…' : path === false ? p('n_unknown') : path ? progressText(path) : p('n_none'),
    decisions: decisions === undefined ? '…' : decisions === false ? p('n_unknown') : decisions.length ? p('n_decisions', { count: decisions.length }) : p('n_none'),
    changes: !evolution ? p('compare') : changes.length ? p('n_changes', { count: changes.length }) : p('n_same'),
    look: p('n_look'),
    people: askable.length ? askable[0].name : p('n_ai'),
  };
  // Every way into Compare opens on the snapshot of this page, against the one before it: what the list of changes is
  // about. Until that snapshot is known (or when the address names none that exists) there is no way in.
  const compared = step?.id ?? (read.status === 'loading' ? snapshotId : undefined);
  const compareTo = compared && projectHref(projectId, '/compare', { view: 'timeline', target: compared });
  const noCompare = p(read.status === 'loading' ? 'compareSoon' : 'compareNone');
  const goOn = path ? { to: learningHref(projectId, path.pathId, path.nextStep?.id), text: p(path.nextStep ? 'goOn' : 'review') } : undefined;

  const body = (x: HelpId): ReactNode => {
    if (x === 'order') return <>{why && onFlow && <Action size="s" className="mb-3" onClick={() => onFlow(featureLink(why))}><Footprints size={15} aria-hidden />{p('why')}</Action>}
      {/* The one guide of this page, checked against the commit on view: what is suggested above and what is listed here cannot differ. */}
      {guide ? <ReadingOrder guide={guide} onOpen={onComponent} names={names} plain={!expert} />
        : reading.status === 'loading' || read.status === 'loading' ? <div role="status" aria-label={m('reading')} className="space-y-2" data-order="loading">{[0, 1, 2].map(i => <div key={i} className="hy-skeleton h-16" />)}</div>
          : <Notice tone="warn" data-order="none" action={step && <Action size="s" onClick={reading.retry}>{m('retry')}</Action>}>{p(reading.status === 'none' && reading.why === 'other' ? 'orderOther' : 'orderNone')}</Notice>}</>;
    if (x === 'path') return path ? <div className="space-y-3"><p className="text-base font-semibold">{path.title}</p>
      <div className="flex items-center gap-3"><div className="h-2 max-w-sm flex-1 overflow-hidden rounded-full bg-[var(--at-line)]" role="progressbar" aria-label={p('h_path')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={path.percent}><div className="h-full rounded-full bg-[var(--at-accent)]" style={{ width: `${path.percent}%` }} /></div><span className="text-[13px] text-[var(--at-muted)]">{progressText(path)}</span></div>
      {path.nextStep && <p className="text-[var(--at-muted)]">{p('next', { title: `${path.nextStep.index + 1}. ${path.nextStep.title}` })}</p>}
      <Action to={goOn!.to}>{goOn!.text}<ArrowRight size={15} aria-hidden /></Action></div>
      : <div className="space-y-3"><p className="text-[var(--at-muted)]">{path === undefined ? '…' : path === false ? m('pathUnknown') : p(mined === false ? 'noPathYet' : 'noPath')}</p><Action to="/learning">{p('allPaths')}<ArrowRight size={15} aria-hidden /></Action></div>;
    if (x === 'decisions') return !decisions || !decisions.length ? <p className="text-[var(--at-muted)]">{decisions === false ? m('pathUnknown') : decisions ? p('noDecisions') : '…'}</p>
      : <><p className="mb-3 text-[var(--at-muted)]">{p('decisionsBody')}</p><ul className="space-y-3">{decisions.map(d => <li key={d.id}><p className="font-medium"><span className="hy-mono mr-2 text-xs text-[var(--at-muted)]">ADR-{d.number}</span>{d.title}</p>{d.decision.trim() && <p className="mt-0.5 line-clamp-2 text-[13px] text-[var(--at-muted)]">{d.decision}</p>}</li>)}</ul></>;
    if (x === 'changes') return <><p className="mb-3 text-[var(--at-muted)]">{changes.length ? p('changesBody') : evolution ? p('noChanges') : p('changesUnknown')}</p>
      <ul className="space-y-1.5">{(allChanges ? changes : changes.slice(0, CHANGES_SHOWN)).map((item, i) => { const mark = item.kind === 'kept' || item.kind === 'removed' ? null : EVOLUTION_MARK[item.kind]; return <li key={i} className="flex items-start gap-2">
        {mark && <span className="mt-0.5 shrink-0 rounded-full border px-1.5 text-xs font-semibold" style={{ borderColor: mark.color, color: mark.color }}>{mark.label}</span>}
        {item.componentIds.length ? <button type="button" className="text-left hover:text-[var(--at-link)] hover:underline" onClick={() => onComponent(item.componentIds[0])}>{item.text}</button> : <span className="text-[var(--at-muted)]">{item.text}</span>}</li>; })}</ul>
      <div className="mt-4 flex flex-wrap gap-2">{changes.length > CHANGES_SHOWN && <Action size="s" aria-expanded={allChanges} onClick={() => setAllChanges(!allChanges)}>{p(allChanges ? 'fewer' : 'allChanges')}</Action>}{compareTo ? <Action size="s" to={compareTo} data-compare>{p('compare')}<ArrowRight size={14} aria-hidden /></Action> : <Action size="s" disabled title={noCompare} data-compare>{p('compare')}</Action>}</div></>;
    if (x === 'look') return <>{scope && <p className="mb-3">{style ? p('style', { style: a(`s_${style.style}` as Parameters<typeof a>[0]), level: a(`level_${style.level}` as Parameters<typeof a>[0]).toLowerCase() }) : p('noStyle')}</p>}
      <div className="grid gap-2.5 sm:grid-cols-2"><Way art="cloud" title={p('l_big')} hint={p('l_bigH')} onClick={onContainers} /><Way art="module" title={p('l_map')} hint={p('l_mapH')} onClick={onMap} />
        {onFlow && <><Way art="web-app" title={p('l_screens')} hint={p('l_screensH')} onClick={() => onFlow({ mode: 'screens' })} /><Way art="source-code" title={p('l_search')} hint={p('l_searchH')} onClick={() => onFlow({ mode: undefined })} /></>}
        {onChallenge && <Way art="component" title={p('l_quiz')} hint={p('l_quizH')} onClick={onChallenge} />}</div>
      {onFlow && <p className="mt-3 text-[13px] text-[var(--at-muted)]">{p('basis')}</p>}</>;
    const ask = p('question', { name });
    return <><p className="mb-3 text-[var(--at-muted)]">{askable.length || people === undefined ? p('people') : p('nobody')}</p>
      <ul className="grid gap-2 sm:grid-cols-2">{askable.slice(0, 4).map(x => <li key={x.userId} className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--at-line)] px-3 py-2"><span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--hy-accent-soft)] text-sm font-semibold text-[var(--at-link)]">{x.name.trim()[0]?.toUpperCase()}</span><span className="min-w-0"><b className="block truncate font-semibold">{x.name}{x.userId === user?.id && ` (${p('you')})`}</b><span className="block truncate text-[13px] text-[var(--at-muted)]" title={x.email}>{projectRoleLabel(x.role)} · {x.email}</span></span></li>)}</ul>
      {mined !== false && <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--at-line)] pt-4"><span className="min-w-0 flex-1 text-[13px] text-[var(--at-muted)]">{p('askAiBody')}</span>
        {askAi ? <Action onClick={() => askAi.ask(null, ask)}><MessageCircleQuestionMark size={16} aria-hidden />{p('askAi')}</Action> : <Action to={mentorHref(projectId, ask)}><MessageCircleQuestionMark size={16} aria-hidden />{p('askAi')}</Action>}</div>}</>;
  };

  const plain = `hy-panel hy-dots flex min-h-[250px] flex-1 shrink-0 items-center gap-10 overflow-hidden px-8 py-6 ${TALL}`;
  const picture = (art: ArtName) => <Art name={art} size={280} eager className="!h-[clamp(190px,31vh,300px)] !w-[clamp(190px,31vh,300px)] max-lg:hidden" />;
  const hero = mined === false
    ? <section className={plain} data-hero="unmined"><div className="min-w-0 flex-1"><h2 className="!text-[28px] font-bold !leading-9">{p('unmined', { name })}</h2><p className="mt-3 max-w-lg text-[var(--at-muted)]">{p('unminedBody')}{!onMine && ` ${askable.length ? p('unminedAsk', { names: askable.slice(0, 2).map(x => x.name).join(p('or')) }) : p('unminedAnyone')}`}</p>{onMine && <Action className="mt-6" kind="main" size="l" onClick={onMine}><Pickaxe size={18} aria-hidden />{p('mine')}</Action>}</div>{picture('git-repository')}</section>
    : f && step ? <Hero key={f.id} className={TALL} h={h} feature={f} notes={notes} guide={guide} snapshotId={step.id} answered to={link({ c4: 'flows', ...featureLink(f) })} expert={expert} names={names} onNext={questions.length > 1 ? () => go({ q: (turn + 1) % questions.length }) : undefined} />
      : waiting ? <section className={plain} data-hero="loading" role="status"><div className="flex-1"><p className="text-[var(--at-muted)]">{m('reading')}</p><div className="hy-skeleton mt-4 h-9 w-96 max-w-full" /><div className="hy-skeleton mt-3 h-9 w-64 max-w-full" /></div>{picture('documentation')}</section>
        : guide?.readingOrder.length ? <section className={plain} data-hero="order"><div className="min-w-0 flex-1"><p className="flex items-center gap-2 text-sm font-semibold text-[var(--at-link)]"><Sparkles size={17} aria-hidden />{m('sHint')}</p><h2 className="mt-3 !text-[30px] font-bold !leading-10">{m('orderHero')}</h2><p className="mt-3 max-w-md text-[var(--at-muted)]">{m('orderHeroHint', { count: guide.readingOrder.length })}</p><Action className="mt-6" kind="main" size="l" onClick={() => go({ help: 'order' })}>{m('orderOpen')}<ArrowRight size={19} aria-hidden /></Action></div>{picture('documentation')}<div className="w-[264px] shrink-0 rounded-2xl border border-[var(--at-line)] bg-[var(--at-floor-color)] p-3.5 max-xl:hidden"><Order groups={guide.readingOrder.slice(0, 3)} names={names} expert={expert} /></div></section>
          : <section className={plain} data-hero="none"><div className="min-w-0 flex-1"><h2 className="!text-[28px] font-bold !leading-9">{m('noFeature')}</h2><p className="mt-3 max-w-md text-[var(--at-muted)]">{m('noFeatureHint')}</p><Action className="mt-6" kind="main" size="l" onClick={onMap}>{p('l_map')}<ArrowRight size={19} aria-hidden /></Action></div>{picture('documentation')}</section>;

  return <HybridRegion className="h-full overflow-y-auto" data-start-pilot><div className="mx-auto flex min-h-full max-w-[1500px] flex-col gap-3.5 px-4 py-4 sm:px-6">
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1"><h1 className="min-w-0 flex-1 max-xl:!text-[26px] max-sm:basis-full">{m('sTitle')}</h1>
      <span className="flex flex-wrap items-center gap-x-3 text-[13px] text-[var(--at-muted)]">{role && <span>{p('role', { role: projectRoleLabel(role) })}</span>}{step && <span data-commit={step.hash} title={expert ? step.title : undefined}>{expert ? p('at', { hash: step.hash, date: formatDate(step.date) }) : p('atS', { date: formatDate(step.date) })}</span>}</span>
      <Action size="s" kind="quiet" title={p('oldHelp')} onClick={onOld}><Undo2 size={14} aria-hidden />{p('old')}</Action></div>
    {read.status === 'error' && mined !== false && <Notice tone="warn" action={<Action size="s" onClick={read.retry}>{m('retry')}</Action>}>{p('loadFailed')}</Notice>}
    {read.status === 'ready' && mined !== false && id && !step && <Notice tone="warn">{p('lost')}</Notice>}
    {hero}

    {mined !== false && <><h2 className="mt-1 shrink-0 text-lg font-semibold">{m('explore')}</h2>
      <div className="grid shrink-0 auto-rows-[164px] gap-3.5 md:h-[clamp(160px,22vh,300px)] md:auto-rows-fr md:grid-cols-3">
        <Choice name="map" to={link({ c4: 'containers' })} title={m('exMap')} hint={view ? m('partsN', { count: view.elements.length }) : drawn.status === 'none' && step ? m('noMap') : undefined}><MapSketch elements={view?.elements} /></Choice>
        <Choice name="time" to={compareTo} title={m('exChange')} hint={!compareTo ? noCompare : line.length ? m('commitsMined', { count: line.length, from: formatDate(line[0].date), to: formatDate(line.at(-1)!.date) }) : undefined}><ChangeSketch line={line} /></Choice>
        <Choice name="flow" to={onFlow && !none ? link({ c4: 'flows' }) : undefined} title={m('exFlow')} hint={none ? m('noFeature') : catalog.status === 'ready' ? (expert ? m('screensX', { screens: catalog.screens, endpoints: catalog.endpoints, paths: catalog.features.length }) : catalog.screens ? m('screensN', { count: catalog.screens }) : m('requestsN', { count: catalog.endpoints })) : undefined}><FlowSketch /></Choice>
      </div></>}

    <section ref={box} aria-label={m('help')} className="hy-panel shrink-0 scroll-mt-3" data-help={open ?? ''}>
      <div className="flex min-h-[60px] items-center gap-3.5 py-2 pl-3.5 pr-3"><Art name="learning-path" size={42} /><h2 className="min-w-0 flex-1"><b className="block text-[15px] font-semibold leading-5">{m('help')}</b><span className="block truncate text-[13px] font-normal text-[var(--at-muted)]">{path ? `${p('h_path')}: ${progressText(path)}` : mined === false ? p('helpUnmined') : m('helpHint')}</span></h2>
        {goOn && !open && <Action size="s" to={goOn.to}>{goOn.text}</Action>}
        <Action size="s" aria-expanded={!!open} aria-controls="start-help" onClick={() => go({ help: open ? null : path ? 'path' : parts[0] })}>{open ? <>{p('close')}<X size={15} aria-hidden /></> : <>{m('helpOpen')}<ChevronDown size={15} aria-hidden /></>}</Action></div>
      {open && <div id="start-help" className="grid border-t border-[var(--at-line)] lg:grid-cols-[270px_1fr]">
        <nav aria-label={m('help')} className="flex gap-1 overflow-x-auto p-2 max-lg:border-b lg:flex-col lg:border-r lg:border-[var(--at-line)] max-lg:border-[var(--at-line)]">{parts.map(x => <button key={x} type="button" aria-current={open === x || undefined} onClick={() => go({ help: x })} data-part={x}
          className={`flex shrink-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${open === x ? 'bg-[var(--hy-accent-soft)]' : 'hover:bg-[var(--at-hover)]'}`}><Art name={HELP_ART[x]} size={34} /><span className="min-w-0"><b className={`block text-sm font-semibold ${open === x ? 'text-[var(--at-link)]' : ''}`}>{p(`h_${x}`)}</b><span className="block truncate text-xs text-[var(--at-muted)] max-lg:hidden">{line2[x]}</span></span></button>)}</nav>
        <div className="min-w-0 p-5" data-open={open}><h3 className="mb-2 text-lg font-semibold">{p(`h_${open}`)}</h3>{body(open)}</div></div>}
    </section>
  </div></HybridRegion>;
}
