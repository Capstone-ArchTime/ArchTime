import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { projectHref } from '@/features/project-routes';
import { Alert, Button, Select, Slider, Spin, Tag } from 'antd';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pause, Play, ArrowUpRight } from 'lucide-react';
import { apiC4Source } from '@/features/c4/source';
import type { ArchitectureVersion } from '@/features/change-review';
import { buildLine, createReader, readStep, sharedApps, traceComponent, type Evolution,
  type Point, type Reader, type Step } from '@/features/c4/timeline';
import { Result } from './C4Compare';
import { compareDrawing } from '@/features/c4/compareDrawing';
import { prepareSequence } from '@/features/c4/viewport';

type Props = { project: string; projectName: string; snapshots: Point[]; versions: ArchitectureVersion[];
  initial?: string; initialContainer?: string; vi: boolean };
const day = (p: Point, vi: boolean) => new Date(p.date).toLocaleDateString(vi ? 'vi-VN' : 'en-GB');
const label = (s: Step, vi: boolean) => [s.hash, day(s, vi), ...(s.tags ?? []), s.milestone?.label, s.title].filter(Boolean).join(' · ');
/** The extractor version that read a step. "no-package-links" is the same version as "package-links": it found none to link. */
const readBy = (extractor = 'v1') => extractor.replace(/^no-(?=package-links$)/, '');
const errorText = (err: unknown) => err instanceof Error ? err.message : 'error';
const eventName = (e: Evolution, vi: boolean) => (vi ? { split:'Tách', merge:'Gộp', rename:'Đổi tên' }
  : { split:'Split', merge:'Merge', rename:'Rename' })[e.type];

async function load(project: string, step: Step, reader: Reader, container: string, signal: AbortSignal) {
  const response = await apiC4Source.getTimelineContext!(project, step.id, signal);
  if (response.status !== 'ready') throw new Error(('reason' in response && response.reason) || response.status);
  const context = response.data;
  if (context.snapshotId !== step.id || context.hash !== step.fullHash || context.timelineIndex !== step.timelineIndex ||
    context.baseHash !== (step.baseHash ?? null)) throw new Error('timeline-changed');
  const c2 = await readStep(reader, step, '', signal);
  const apps = sharedApps(c2.pair);
  const active = apps.some(a => a.id === container) ? container : '';
  const detail = active ? await readStep(reader, step, active, signal) : c2;
  return { ...detail, context, apps, active, step };
}
type Frame = Awaited<ReturnType<typeof load>>;
/** Draws a step ahead, as the timeline shows it (every element, no focus), so showing it later costs no layout. */
const prepare = (frame: Frame, vi: boolean) => prepareSequence(compareDrawing(frame.pair, vi, true).layout, !('components' in frame.pair.b));
const idle = (run: () => void) => typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 300);

function Details({ vi, step, frame, project }: { vi: boolean; step: Step; frame: Frame; project: string }) {
  const ctx = frame.context;
  const base = step.baseline;
  const resolved = base && step.resolvedAdded != null && step.resolvedRemoved != null;
  return <div className="rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] p-3 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <Tag color="blue">{ctx.branch} · first-parent</Tag>
      {ctx.head === step.fullHash && <Tag>HEAD</Tag>}
      <strong className="break-words">{step.title}</strong>
      <span>{step.author} · {new Date(step.date).toLocaleString(vi ? 'vi-VN' : 'en-GB')}</span>
      {step.tags?.map(t => <Tag color="green" key={t}>{t}</Tag>)}
      {step.milestone && <Tag color="purple">{step.milestone.label} {step.milestone.confirmed && '✓'}</Tag>}
    </div>
    <div className="my-2 flex flex-wrap gap-x-4 gap-y-1">
      <code title={base?.fullHash}>{base ? base.hash + ' → ' : ''}{step.hash}</code>
      {base && <span>{step.scope ?? '—'} · {step.rangeCommits ?? '—'} commit</span>}
      <span>{step.files} {vi ? 'tệp' : 'files'}{base && ' (Δ ' + (step.files - base.files) + ')'}</span>
      {resolved && <span>{vi ? 'Phụ thuộc giữa tệp' : 'File dependencies'} +{step.resolvedAdded} / −{step.resolvedRemoved}</span>}
      <span>{(frame.bytes / 1024).toFixed(1)} KiB · {frame.active ? 'C3' : 'C2'} JSON</span>
    </div>
    {!base && <p className="text-[var(--at-muted)]">{vi ? 'Chỉ hiện snapshot này vì không có baseline hợp lệ trên dòng chính.' : 'Single snapshot. No valid baseline on this line.'} {step.baselineStatus}</p>}
    <details className="mt-2">
      <summary className="cursor-pointer text-[var(--at-link)]">{vi ? 'Chi tiết commit' : 'Commit details'} · {ctx.files.length}{ctx.truncated && '+'} {vi ? 'tệp' : 'files'} · {ctx.tasks.length} task · {ctx.decisions.length} ADR · {ctx.evidence.length} evidence</summary>
      <div className="mt-2 space-y-1 break-all">
        <p>Snapshot · {step.id} · {step.fullHash}</p>
        {step.baseHash && <p>Base · {step.baseline?.id} · {step.baseHash}</p>}
        {ctx.tasks.map(t => <Link key={t.taskKey} to={projectHref(project, '/tasks', { task: t.taskKey })} className="block text-[var(--at-link)]">
          {t.taskKey} · {step.hash} · {t.source}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>)}
        {ctx.decisions.map(d => <details key={d.id}><summary className="cursor-pointer">ADR-{d.number} · {d.title} · {d.status}</summary><p className="whitespace-pre-wrap break-words">{d.decision}</p></details>)}
        {ctx.evidence.map(e => <Link key={e.id} className="block text-[var(--at-link)]" to={projectHref(project, '/evidence', { evidenceId: e.id })}>Evidence · {e.commit}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>)}
        <p>{ctx.fileScope === 'baseline' ? (vi ? 'Tệp theo phạm vi baseline' : 'Files in baseline diff')
          : (vi ? 'Tệp ghi nhận riêng tại commit đích' : 'Files recorded for target commit only')}{ctx.truncated && ' · …'}</p>
        <ul className="max-h-40 overflow-auto font-mono">{ctx.files.map((file, i) => <li key={i}>{file}</li>)}</ul>
      </div>
    </details>
  </div>;
}

function History({ step, line, reader, container, component, vi, go }: {
  step: Step; line: Step[]; reader: Reader; container: string; component: string; vi: boolean;
  go: (id: string, component: string) => void;
}) {
  const [page, setPage] = useState<{step: Step; id: string; offset: number}>();
  const [history, setHistory] = useState<{ id: string; component: string; text: string }[]>([]);
  const [end, setEnd] = useState('');
  const [next, setNext] = useState({step, id:component, offset:0});
  useEffect(() => {
    if (!page) return;
    const c = new AbortController();
    const run = async () => {
      let current: Step | undefined = page.step, id = page.id;
      for (let i = 0; current && i < 8; i++) {
        const { pair, events } = await readStep(reader, current, container, c.signal);
        if (c.signal.aborted) return;
        const match = traceComponent(pair, id);
        if (!match) { setEnd(vi ? 'Không xác định được cùng nhóm.' : 'Group not matched.'); return; }
        const relevant = events.filter(e => e.after.some(n => n.id === id));
        const change = current.baseline ? (vi ? { same:'Giữ nguyên', added:'Mới hoặc chưa ghép', modified:'Thay đổi', removed:'Bỏ' }[match.change] : match.change) : '';
        const item = { id: current.id, component: id, text: [current.hash, day(current, vi), match.component.name,
          String(match.component.members.length) + (vi ? ' tệp' : ' files'), change, ...relevant.map(e => eventName(e, vi)),
          match.overlap ? '≈ ' + Math.round(match.overlap * 100) + '%' : ''].filter(Boolean).join(' · ') };
        setHistory(items => [...items.slice(0, page.offset + i), item]);
        if (!current.baseline || !match.previous || relevant.some(e => e.type !== 'rename')) {
          setEnd(vi ? 'Dừng tại giới hạn ghép một-một.' : 'End of one-to-one matches.');
          return;
        }
        id = match.previous.id;
        const baseId: string = current.baseline.id;
        current = line.find(s => s.id === baseId);
      }
      if (current) setNext({step:current, id, offset:page.offset + 8});
      setEnd(current ? 'more' : '—');
    };
    void run().catch(err => { if (!c.signal.aborted) setEnd(errorText(err)); });
    return () => c.abort();
  }, [page, line, reader, container, vi]);
  return <div className="space-y-1 text-xs">
    {history.map(h => <button className="block text-left text-[var(--at-link)]" key={h.id} onClick={() => go(h.id, h.component)}>{h.text}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></button>)}
    {!page || end === 'more' ? <Button size="small" onClick={() => { setEnd(''); setPage(next); }}>
      {page ? (vi ? 'Xem 8 mốc trước' : 'Earlier 8') : (vi ? 'Xem lịch sử thành phần' : 'Component history')}</Button>
      : end || <Spin size="small" />}
  </div>;
}

export default function C4Timeline({ project, projectName, snapshots, versions, initial, initialContainer, vi }: Props) {
  const line = useMemo(() => buildLine(snapshots, versions), [snapshots, versions]);
  const [id, setId] = useState(() => line.find(s => s.id === initial)?.id ?? line.at(-1)?.id);
  const [marked, setMarked] = useState(false);
  const points = useMemo(() => marked ? line.filter(s => s.milestone || s.tags?.length) : line, [line, marked]);
  const index = points.findIndex(s => s.id === id);
  const step = points[index] ?? points.at(-1);
  const [playing, play] = useState(false);
  const [container, setContainer] = useState(initialContainer ?? '');
  const [component, setComponent] = useState('');
  const [attempt, refresh] = useState(0);
  const reader = useMemo(() => createReader(project, apiC4Source), [project]);
  const key = JSON.stringify([step?.id, container, attempt]);
  const [loaded, setLoaded] = useState<{ key: string; frame?: Frame; error?: string }>();
  // The drawing shown stays until the next step is ready: a step changes the drawing in place, it does not reload it.
  const [shown, setShown] = useState<{ key: string; frame: Frame }>();
  const current = loaded?.key === key ? loaded.frame : undefined;
  const frame = current ?? shown?.frame;
  const loading = !current && !(loaded?.key === key && loaded.error);
  const error = loaded?.key === key ? loaded.error : undefined;
  // The drawing stays where it is on the screen from one step to the next: the text above it (the commit, its warnings)
  // is longer or shorter per step, and the page is scrolled by that difference before it is painted.
  const stage = useRef<HTMLDivElement>(null);
  const drawnAt = useRef<number | null>(null);
  const canvasTop = () => stage.current?.querySelector('[data-hit]')?.closest('svg')?.getBoundingClientRect().top ?? null;
  useEffect(() => {
    const note = () => { drawnAt.current = canvasTop(); };
    note();
    window.addEventListener('scroll', note, { capture: true, passive: true });
    window.addEventListener('resize', note, { passive: true });
    // An opened or closed <details> above moves it too, without a render.
    window.addEventListener('toggle', note, { capture: true });
    return () => {
      window.removeEventListener('scroll', note, { capture: true }); window.removeEventListener('resize', note);
      window.removeEventListener('toggle', note, { capture: true });
    };
  }, []);
  useLayoutEffect(() => {
    const was = drawnAt.current, now = canvasTop();
    if (was !== null && now !== null && Math.abs(now - was) > 1) {
      let box: HTMLElement | null = stage.current?.parentElement ?? null;
      while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      (box ?? document.scrollingElement)?.scrollBy({ top: now - was, behavior: 'instant' });
    }
    drawnAt.current = canvasTop();
  }, [frame]);
  // Any other render (a filter, a selection) may move it as well: that is where it is now.
  useLayoutEffect(() => { drawnAt.current = canvasTop(); });

  // Steps already read, and the ones beside it read ahead while this one is looked at: stepping rarely waits on the network.
  const cache = useRef(new Map<string, Promise<Frame>>());
  const fetchFrame = (s: Step, signal: AbortSignal) => {
    const k = JSON.stringify([s.id, container, attempt]);
    let p = cache.current.get(k);
    if (!p) {
      p = load(project, s, reader, container, new AbortController().signal);
      cache.current.set(k, p);
      p.catch(() => cache.current.delete(k));
    }
    return signal.aborted ? Promise.reject(new Error('aborted')) : p;
  };
  useEffect(() => { cache.current.clear(); }, [project, reader]);
  useEffect(() => {
    if (!step) return;
    const c = new AbortController();
    const timer = window.setTimeout(() => { void fetchFrame(step, c.signal).then(frame => {
      if (c.signal.aborted) return;
      setLoaded({ key, frame });
      setShown({ key, frame });
      // Both neighbours, read and drawn while the browser is idle: Next and Play go forward, Previous back.
      for (const near of [points[index + 1], points[index - 1]]) if (near) void fetchFrame(near, c.signal).then(f => {
        if (!c.signal.aborted) idle(() => { if (!c.signal.aborted) prepare(f, vi); });
      }).catch(() => {});
    }).catch(err => {
      if (!c.signal.aborted) { setLoaded({ key, error: errorText(err) }); play(false); }
    }); }, 120);
    return () => { window.clearTimeout(timer); c.abort(); };
    // fetchFrame reads only what `key` and the step already name.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, project, reader, container, key]);
  useEffect(() => {
    if (!playing || !current) return;
    const timer = window.setTimeout(() => {
      const next = points[index + 1];
      if (next) setId(next.id);
      if (index + 2 >= points.length) play(false);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [playing, current, points, index]);
  const go = (value: string, group = '') => { if (marked && !points.some(p => p.id === value)) setMarked(false); play(false); setId(value); setComponent(group); };
  const open = useCallback((value: string) => { play(false); setContainer(value); setComponent(''); }, []);
  // Stable while the drawn step stays, so a click on another step does not redraw the drawing before that step is read.
  const resultProps = useMemo(() => frame && ({ project, projectName, vi, ids: [frame.step.baseline?.id ?? frame.step.id, frame.step.id] as [string, string],
    extractorChanged: !!frame.step.baseline && readBy(frame.step.baseline.extractor) !== readBy(frame.step.extractor) }), [frame, project, projectName, vi]);
  if (!line.length) return <Alert type="info" showIcon message={vi
    ? 'Chưa có snapshot trên first-parent của nhánh mặc định. Cần dữ liệu nhánh từ lần quét hoặc mine.'
    : 'No default-branch first-parent snapshots. Branch metadata comes from a scan or mining.'} />;
  const groups = frame?.pair.diff.rows.filter(r => r.after && 'members' in r.after) ?? [];
  const focus = groups.find(r => r.after?.id === component);
  const options = points.map(p => ({ value: p.id, label: label(p, vi) }));
  return <section className="space-y-3 text-[var(--at-text)]">
    <div className="flex flex-wrap items-center gap-2">
      <Button aria-label={vi ? 'Trước' : 'Previous'} icon={<ChevronLeft size={16}/>} disabled={index < 1} onClick={() => go(points[index - 1].id)} />
      <Button type="primary" disabled={points.length < 2 || !!error} icon={playing ? <Pause size={15}/> : <Play size={15}/>}
        onClick={() => { if (!playing && index === points.length - 1) go(points[0].id); play(!playing); }}>
        {playing ? (vi ? 'Tạm dừng' : 'Pause') : (vi ? 'Phát' : 'Play')}</Button>
      <Button aria-label={vi ? 'Sau' : 'Next'} icon={<ChevronRight size={16}/>} disabled={index < 0 || index >= points.length - 1} onClick={() => go(points[index + 1].id)} />
      <Select className="min-w-52 flex-1" showSearch optionFilterProp="label" value={step?.id} options={options}
        onChange={value => go(value)} placeholder={vi ? 'Chọn snapshot' : 'Select snapshot'}/>
      <Button type={marked ? 'primary' : 'default'} onClick={() => {
        const subset = marked ? line : line.filter(s => s.milestone || s.tags?.length);
        play(false); setMarked(!marked); setComponent('');
        setId(subset.find(s => s.id === id)?.id ?? subset.at(-1)?.id);
      }}>{vi ? 'Mốc & phát hành' : 'Milestones & releases'}</Button>
    </div>
    {points.length > 1 && <div className="flex items-center gap-4 px-3">
      {/* A step being read shows beside its number, in a place kept for it: nothing below moves. */}
      <span className="inline-flex w-4 justify-center" role="status" title={loading && step ? (vi ? 'Đang đọc ' : 'Reading ') + step.hash : undefined}>
        {loading && step && <><Spin size="small" /><span className="sr-only">{(vi ? 'Đang đọc ' : 'Reading ') + step.hash}</span></>}
      </span>
      <span className="text-xs tabular-nums">{index + 1}/{points.length}</span>
      <Slider className="flex-1" min={0} max={points.length - 1} value={Math.max(0,index)}
        tooltip={{ formatter: n => n !== undefined && options[n]?.label }}
        marks={Object.fromEntries(points.flatMap((s,i) => s.milestone || s.tags?.length ? [[i, '◆']] : []))}
        onChange={n => go(points[n].id)} />
    </div>}
    {marked && <p className="text-xs">{vi ? 'Mỗi mốc vẫn so với baseHash đã lưu.' : 'Each milestone retains its own recorded baseline.'}</p>}
    {initial && !line.some(s => s.id === initial) && <Alert type="info" message={vi ? 'Snapshot ban đầu nằm ngoài dòng này. Đã mở mốc khả dụng gần đầu nhánh.' : 'The requested snapshot was outside this line. Opened the latest available step.'} />}
    {!step ? <Alert type="info" message={vi ? 'Chưa có mốc hoặc release.' : 'No milestones or releases.'} /> : error ?
      <Alert type="warning" showIcon message={vi ? 'Không đủ dữ liệu để dựng mốc này' : 'Step unavailable'}
        description={error + (vi ? ' · Chọn mốc khác hoặc kiểm tra bản clone và dữ liệu phân tích.' : ' · Choose another step or check the clone and analysis.')}
        action={<><Button onClick={() => refresh(a => a + 1)}>{vi ? 'Thử lại' : 'Retry'}</Button>{container && <Button onClick={() => open('')}>C2</Button>}</>} />
      : !frame ? <div className="p-10 text-center"><Spin /> {step.hash}</div> : <>
        <Details step={frame.step} frame={frame} project={project} vi={vi}/>
        <div className="flex flex-wrap items-center gap-2">
          <Select className="min-w-56" value={frame.active} onChange={open}
            options={[{ value:'', label:'C2 · Containers' }, ...frame.apps.map(a => ({ value:a.id, label:'C3 · ' + a.name }))]} />
          {frame.active && <Select className="min-w-52" value={focus ? component : ''} showSearch optionFilterProp="label"
            options={[{ value:'', label:vi ? 'Tất cả thành phần' : 'All components' }, ...groups.map(r => ({ value:r.after!.id, label:r.name }))]}
            onChange={value => { play(false); setComponent(value); }} />}
          {container && !frame.active && <span className="text-xs">{vi ? 'Container không có ở cả hai mốc. Đang hiện C2.' : 'Container not shared. Showing C2.'}</span>}
        </div>
        {component && !focus && <p className="text-xs">{vi ? 'Không tìm thấy ID thành phần ở mốc này.' : 'Component ID absent at this step.'}</p>}
        {focus && <History key={(shown?.key ?? key) + component} step={step} reader={reader} line={line} component={component} container={frame.active} vi={vi} go={go}/>}
        {!!frame.events.length && <details open className="text-xs">
          <summary className="cursor-pointer font-semibold">{vi ? 'Suy luận từ tệp chung' : 'Inferred from shared files'} · {frame.events.length}</summary>
          {frame.events.map((e,i) => <div className="mt-1" key={i}><Tag color="purple">{eventName(e, vi)}</Tag>
            {e.before.map(n => n.name).join(' + ')} → {e.after.map(n => n.name).join(' + ')} · {e.count}/{e.total} {vi ? 'tệp' : 'files'}</div>)}
        </details>}
        {/* Kept across steps (keyed by level and focus only), so each step changes the drawing in place. */}
        <div ref={stage} className="contents">
        <Result key={frame.active + '|' + component} pair={frame.pair} timeline initialFocus={focus?.id} open={open}
          props={resultProps!} />
        </div>
      </>}
  </section>;
}
