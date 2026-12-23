import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import { getWorkspaces, type Workspace } from '@/features/workspace-summary';
import Art from './assets/Art';
import { useHybrid } from './data/useHybrid';
import { hybridHref, usePlace } from './place';
import { Action, StateNote } from './ds/ui';
import Shell from './parts/Shell';
import Overview from './screens/Overview';
import Start from './screens/Start';
import Time from './screens/Time';
import { HY } from './words';

export function HybridScreen() {
  const m = useMessages(HY);
  const nav = usePlace(), state = useHybrid(nav.projectId);
  if (state.status !== 'ready') return <Shell screen={nav.screen} place={nav.place}>{state.status === 'error' ? <StateNote art="server" title={m('failed')} body={state.message}><Action kind="main" to="/preview/hybrid">{m('chooseTitle')}</Action></StateNote> : <div className="flex flex-1 flex-col gap-3.5" role="status" aria-label={m('loading')}><div className="hy-skeleton h-10 w-80" /><div className="hy-skeleton h-28" /><div className="hy-skeleton flex-1" /></div>}</Shell>;
  const h = state.data, View = nav.screen === 'start' ? Start : nav.screen === 'time' ? Time : Overview;
  return <Shell h={h} screen={nav.screen} place={nav.place} onMode={mode => nav.go({ mode }, { quiet: true })}><View key={h.id} h={h} nav={nav} /></Shell>;
}

/** Which workspace to look at: the person's own, or the labelled sample. */
export function HybridHome() {
  const m = useMessages(HY);
  const [list, setList] = useState<Workspace[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => { const c = new AbortController(); getWorkspaces(c.signal).then(r => setList(r.workspaces)).catch(() => { if (!c.signal.aborted) setFailed(true); }); return () => c.abort(); }, []);
  const card = 'hy-panel hy-choice flex h-full items-center gap-4 p-4 text-[var(--at-text)]';
  return <Shell screen="overview" place={{}}><h1>{m('chooseTitle')}</h1><p className="-mt-2 text-[var(--at-muted)]">{m('previewHelp')}</p>
    {failed && <p role="alert" className="text-[var(--at-danger)]">{m('failed')}</p>}
    <ul className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">{(list ?? []).map(w => <li key={w.id}><Link to={hybridHref(w.id, 'start')} className={card}><Art name={w.status === 'PENDING' ? 'cloud' : 'module'} size={64} /><span className="min-w-0 flex-1"><b className="block truncate text-base font-semibold">{w.name}</b><span className="block truncate text-[13px] text-[var(--at-muted)]">{w.repoUrl.replace(/^https?:\/\/[^/]+\//, '').replace(/\.git$/, '')}</span></span><ArrowRight size={18} aria-hidden className="hy-go text-[var(--at-accent)]" /></Link></li>)}
      <li><Link to={hybridHref('sample', 'overview')} className={card}><Art name="payment" size={64} /><span className="min-w-0 flex-1"><b className="block text-base font-semibold">{m('sample')}</b><span className="block text-[13px] text-[var(--at-muted)]">{m('sampleHelp')}</span></span><ArrowRight size={18} aria-hidden className="hy-go text-[var(--at-accent)]" /></Link></li></ul></Shell>;
}

const DesignPage = lazy(() => import('./ds/DesignPage'));
/** The design system, drawn by the code the three pages run on. */
export function HybridDesign() {
  return <Suspense fallback={null}><DesignPage /></Suspense>;
}
