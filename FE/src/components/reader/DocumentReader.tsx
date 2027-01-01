import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronDown, ChevronUp, Download, FileWarning, Loader2, Maximize, MessageCircleQuestionMark, Minimize, Minus, MoveHorizontal, Plus, Quote, Search as SearchIcon, X } from 'lucide-react';
import { useAskAi, useMentorPanel, useMentorSession } from '@/features/ask-ai-context';
import { mentorStore } from '@/features/mentor-store';
import { downloadMaterial } from '@/features/onboarding-api';
import { NotAPdf, cannotPreview, readPreview } from '@/features/reader-files';
import { rememberPage, rememberedPage } from '@/features/reader-memory';
import { readerStore } from '@/features/reader-store';
import type { ReaderDocument, ReaderRequest } from '@/features/reader-store';
import { useMessages } from '@/i18n/define';
import { getUserModels } from '@/features/llm-api';
import { documentMentorProblem } from '@/features/reader-files';
import DocumentIcon from './DocumentIcon';
import type { Mark } from './PdfPage';
import PdfPages from './PdfPages';
import type { PagesHandle } from './PdfPages';
import { READER_MSG } from './messages';
import { openPdf } from './pdf';
import type { PdfFile } from './pdf';
import type { DocumentPath } from './use-document-path';
import { PASSAGE, usePassage } from './use-passage';
import { useSearch } from './use-search';
import './reader.css';

/** A PDF point is 1/72 inch, a CSS pixel 1/96: this is what "100%" means on paper. */
const ACTUAL = 96 / 72;
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4].map(s => s * ACTUAL);
const tool = 'flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)] disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:bg-[var(--at-panel-2)] aria-pressed:text-[var(--at-link)] focus-visible:outline-2 focus-visible:outline-[var(--at-link)] md:h-8 md:min-w-8';

function Tool({ label, onClick, disabled, pressed, className = '', children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; className?: string; children: ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick} className={`${tool} ${className}`}>{children}</button>;
}

type Loaded = { key: string; file: PdfFile } | { key: string; error: 'notPdf' | 'damaged' | 'locked' | 'noPreview' | { message: string } };

/** The document as pages, fetched with the person's own session. */
function usePdf(projectId: string, fileId: string, attempt: number): { file: PdfFile | null; error: Extract<Loaded, { error: unknown }>['error'] | null } {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = JSON.stringify([projectId, fileId, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    let open: PdfFile | null = null;
    readPreview(projectId, fileId, controller.signal).then(blob => openPdf(blob, controller.signal)).then(file => {
      open = file;
      if (controller.signal.aborted) file.close(); else setLoaded({ key, file });
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      const name = cause instanceof Error ? cause.name : '';
      setLoaded({ key, error: cause instanceof NotAPdf ? 'notPdf' : cannotPreview(cause) ? 'noPreview' : name === 'PasswordException' ? 'locked' : name === 'InvalidPDFException' || name === 'FormatError' ? 'damaged' : { message: cause instanceof Error ? cause.message : '' } });
    });
    return () => { controller.abort(); open?.close(); };
  }, [key, projectId, fileId]);
  const now = loaded?.key === key ? loaded : null;
  return { file: now && 'file' in now ? now.file : null, error: now && 'error' in now ? now.error : null };
}

/** Why the mentor cannot answer about documents in this workspace, known before anyone asks. Null when it can, or when the server does not say. */
function useDocumentMentorProblem(projectId: string, wanted: boolean) {
  const [told, setTold] = useState<{ projectId: string; problem: ReturnType<typeof documentMentorProblem> } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    getUserModels(projectId, undefined, controller.signal).then(models => { if (!controller.signal.aborted) setTold({ projectId, problem: documentMentorProblem(models.documentMentor) }); })
      .catch(() => { /* Not known: the mentor itself says so when asked. */ });
    return () => controller.abort();
  }, [projectId, wanted]);
  return wanted && told?.projectId === projectId ? told.problem : null;
}

/** A PDF, Word file or deck of the workspace, read here: beside the AI mentor, at the page left last time or at the place an answer names. */
export default function DocumentReader({ request, userId, split, place: { siblings, pathId, state: inPath } }: { request: ReaderRequest; userId: string; split: boolean; place: DocumentPath }) {
  const m = useMessages(READER_MSG);
  const { projectId, document: doc, source, turn } = request;
  const askAi = useAskAi(), panel = useMentorPanel();
  const root = useRef<HTMLElement>(null), pages = useRef<PagesHandle>(null), finder = useRef<HTMLInputElement>(null);
  const [attempt, setAttempt] = useState(0);
  const { file, error } = usePdf(projectId, doc.fileId, attempt);
  const mentorOff = useDocumentMentorProblem(projectId, !!askAi);
  const reading = useMentorSession(projectId).reading, bound = inPath === 'ready' && reading?.fileId === doc.fileId && reading.state === 'ready';
  // The conversation beside the document says this itself.
  const unasked = askAi && !split && !panel?.open && !mentorOff && (inPath === 'none' || inPath === 'failed') ? inPath : null;
  // On a phone both take the whole screen. The conversation lies over the document only once it was asked for from here; a
  // source opened in the conversation (another turn) brings the document to the front again.
  const [askedAt, setAskedAt] = useState(0), under = !!panel?.open && askedAt === turn;
  const askHere = () => { mentorStore.askReading(projectId); panel?.setMode('chat'); setAskedAt(turn); if (!panel?.open) askAi?.toggle(); };
  const { passage, marks: passageMarks } = usePassage(file, source, turn);

  /** Where this document opens; another source in it scrolls there later. */
  const opening = () => source?.page ?? rememberedPage(userId, projectId, doc.fileId);
  const [start, setStart] = useState(opening);
  const [page, setPage] = useState(start);
  const [typed, setTyped] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [seek, setSeek] = useState<{ page: number; key: string; turn: number } | null>(null);
  const [hidden, setHidden] = useState(0);
  const [full, setFull] = useState(false);
  const [slow, setSlow] = useState(false);
  const [notice, setNotice] = useState('');
  const [downloading, setDownloading] = useState(false);
  const seeks = useRef(0);
  const show = useCallback((where: number, key: string) => setSeek({ page: where, key, turn: ++seeks.current }), []);

  // Another document: nothing of the one before stays.
  const [shownFile, setShownFile] = useState(doc.fileId);
  if (shownFile !== doc.fileId) { const first = opening(); setShownFile(doc.fileId); setStart(first); setPage(first); setTyped(null); setQuery(''); setFinding(false); setHit(0); setSeek(null); setNotice(''); }

  useEffect(() => { root.current?.focus({ preventScroll: true }); }, [turn]);
  useEffect(() => {
    if (file || error) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(timer);
  }, [file, error]);

  const onPage = useCallback((n: number) => { setPage(n); setTyped(null); rememberPage(userId, projectId, doc.fileId, n); }, [userId, projectId, doc.fileId]);

  // The place an answer names, once it is known; the page at once.
  useEffect(() => { if (file && source?.page && source.page <= file.pages) pages.current?.goTo(source.page); }, [file, source, turn]);
  useEffect(() => { if (passage?.state === 'found') show(passage.pages[0], PASSAGE); }, [passage, show]);

  const search = useSearch(file, finding ? query : '');
  const hits = search?.hits;
  // The first result is the next one from the page being read, as in any reader.
  const from = useRef(1);
  const landed = useRef('');
  useEffect(() => {
    if (!hits?.length || landed.current === query) return;
    const next = hits.findIndex(h => h.page >= from.current);
    if (next < 0 && !search?.done) return;
    landed.current = query;
    const first = Math.max(0, next);
    setHit(first);
    show(hits[first].page, `hit-${first}`);
  }, [hits, query, search?.done, show]);
  const step = (by: number) => {
    if (!hits?.length) return;
    const next = (hit + by + hits.length) % hits.length;
    setHit(next);
    show(hits[next].page, `hit-${next}`);
  };
  const type = (value: string) => { if (landed.current !== '' || !query) from.current = page; landed.current = ''; setQuery(value); setHit(0); };

  const marks = useMemo(() => {
    const out = new Map<number, Mark[]>();
    const add = (n: number, mark: Mark) => { const list = out.get(n); if (list) list.push(mark); else out.set(n, [mark]); };
    for (const [n, mark] of passageMarks) add(n, mark);
    hits?.forEach((h, i) => add(h.page, { key: `hit-${i}`, kind: i === hit ? 'active' : 'search', ranges: h.ranges }));
    return out;
  }, [passageMarks, hits, hit]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === root.current && !!root.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  // Where the browser has no full screen (iPhone), the reader takes the whole window instead.
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (full) setFull(false);
    else if (root.current?.requestFullscreen) void root.current.requestFullscreen().catch(() => setFull(true));
    else setFull(true);
  };

  const openFind = useCallback(() => { setFinding(true); requestAnimationFrame(() => finder.current?.select()); }, []);
  const closeFind = () => { setFinding(false); landed.current = ''; pages.current?.focus(); };
  // The browser's own search sees only the pages that are drawn.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openFind]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault(); e.stopPropagation();
    if (finding) closeFind(); else if (full) setFull(false); else readerStore.close();
  };

  const zoomBy = (up: boolean) => setZoom((up ? STEPS.find(s => s > scale * 1.01) : [...STEPS].reverse().find(s => s < scale * 0.99)) ?? scale);
  const goTyped = () => {
    const n = Number(typed);
    if (typed && Number.isInteger(n) && file) pages.current?.goTo(Math.min(Math.max(n, 1), file.pages));
    setTyped(null);
  };
  const openSibling = (next: ReaderDocument) => { if (next.fileId !== doc.fileId) readerStore.open({ projectId, document: next, siblings, pathId }); };

  async function download() {
    setDownloading(true); setNotice('');
    try {
      const { blob, filename } = await downloadMaterial(projectId, doc.fileId);
      const href = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = href; a.download = filename ?? doc.name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30_000);
    } catch (cause) { setNotice(cause instanceof Error && cause.message ? cause.message : m('downloadFailed')); } finally { setDownloading(false); }
  }

  const count = file?.pages ?? 0;
  const note = passage && {
    locating: () => (passage.state === 'locating' && passage.at ? m('locatingPage', { i: passage.at, n: count }) : m('locating')),
    found: () => {
      if (passage.state !== 'found') return '';
      const list = passage.pages.join(', ');
      return m(passage.area ? 'area' : !passage.whole ? 'partly' : passage.pages.length > 1 ? 'foundPages' : 'found', { n: list });
    },
    missing: () => (passage.state === 'missing' && passage.page ? m('missingOnPage', { n: passage.page }) : m('missing')),
    'page-only': () => m('pageOnly', { n: passage.state === 'page-only' ? passage.page : 0 }),
    'no-page': () => m('noPage', { n: passage.state === 'no-page' ? passage.page : 0, count }),
    'no-place': () => m('noPlace'),
  }[passage.state]();

  const place = full && !document.fullscreenElement ? 'fixed inset-0 z-[1001]'
    : split ? 'fixed inset-0 z-[1000] lg:sticky lg:inset-auto lg:top-0 lg:z-auto lg:h-dvh lg:w-[52%] lg:shrink-0 lg:border-l lg:border-[var(--at-line)]'
      : `fixed inset-0 ${under ? 'z-[990]' : 'z-[1000] md:z-[990]'} ${panel?.open ? 'md:right-[360px] xl:right-[380px]' : ''}`;

  return <section ref={root} role="dialog" aria-label={`${m('title')}: ${doc.name}`} tabIndex={-1} onKeyDown={onKeyDown} data-reader={doc.fileId} data-passage={passage?.state}
    className={`${place} flex min-w-0 flex-col bg-[var(--at-chrome)] text-[var(--at-text)] outline-none`}>
    <header className="flex shrink-0 items-center gap-2 border-b border-[var(--at-line)] py-1.5 pl-3 pr-2">
      <DocumentIcon type={doc.type} size={16} />
      <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--at-text-strong)]" title={doc.name}>{doc.name}</h2>
      <span className="hidden rounded border border-[var(--at-line)] px-1.5 at-caption uppercase text-[var(--at-muted)] sm:inline">{doc.type}</span>
      {!split && askAi && !full && <button type="button" aria-label={m('ask')} title={mentorOff || unasked ? undefined : m(bound ? 'askTip' : 'askFinding')} disabled={!!mentorOff || !bound} aria-describedby={mentorOff ? 'reader-mentor-off' : unasked ? 'reader-unasked' : undefined} onClick={askHere}
        className={`${panel?.open ? 'md:hidden' : ''} flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--at-fill)] text-xs font-semibold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)] disabled:cursor-not-allowed disabled:opacity-50 md:h-8 md:px-3`}><MessageCircleQuestionMark size={14} aria-hidden="true" /><span className="hidden md:inline">{m('ask')}</span></button>}
      <Tool label={m('download')} onClick={() => void download()} disabled={downloading}>{downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}</Tool>
      <Tool label={m(full ? 'leaveFull' : 'full')} onClick={toggleFull}>{full ? <Minimize size={16} /> : <Maximize size={16} />}</Tool>
      <Tool label={m('close')} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); readerStore.close(); }}><X size={17} /></Tool>
    </header>
    {mentorOff && <p id="reader-mentor-off" role="note" className="shrink-0 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-1.5 text-xs text-[var(--at-muted)]">{m(mentorOff)}</p>}
    {unasked && <p id="reader-unasked" role="note" className="shrink-0 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-1.5 text-xs text-[var(--at-muted)]">{m(unasked === 'none' ? 'notInPath' : 'pathFailed')}
      {unasked === 'failed' && <> <button type="button" onClick={() => readerStore.again()} className="text-[var(--at-link)] underline">{m('retry')}</button></>}</p>}

    {siblings.length > 1 && <nav aria-label={m('documents')} className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--at-line)] px-2 py-1.5 [scrollbar-width:thin]">
      {siblings.map(d => {
        const here = d.fileId === doc.fileId;
        return <button key={d.fileId} type="button" aria-current={here ? 'true' : undefined} title={d.name} onClick={() => openSibling(d)}
          className={`flex h-8 max-w-56 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-[var(--at-link)] ${here ? 'bg-[var(--at-panel-2)] font-semibold text-[var(--at-text-strong)]' : 'text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)]'}`}>
          <DocumentIcon type={d.type} size={13} /><span className="truncate">{d.name}</span></button>;
      })}
    </nav>}

    <div role="toolbar" aria-label={m('title')} className="flex shrink-0 items-center gap-0.5 border-b border-[var(--at-line)] px-2 py-1">
      <Tool label={m('previous')} disabled={!file || page <= 1} onClick={() => pages.current?.goTo(page - 1)}><ChevronUp size={17} /></Tool>
      <Tool label={m('next')} disabled={!file || page >= count} onClick={() => pages.current?.goTo(page + 1)}><ChevronDown size={17} /></Tool>
      <form className="flex items-center gap-1.5 px-1 text-xs text-[var(--at-muted)]" onSubmit={e => { e.preventDefault(); goTyped(); }}>
        <input inputMode="numeric" aria-label={m('goTo')} disabled={!file} value={typed ?? (file ? String(page) : '')} onChange={e => setTyped(e.target.value.replace(/\D/g, '').slice(0, 5))} onFocus={e => e.target.select()} onBlur={goTyped}
          className="h-7 w-11 rounded border border-[var(--at-line)] bg-[var(--at-panel)] text-center text-xs tabular-nums text-[var(--at-text)] outline-none focus:border-[var(--at-link)]" />
        <span className="whitespace-nowrap tabular-nums">{m('of', { n: count || '–' })}</span>
      </form>
      <span className="mx-1 h-5 w-px shrink-0 bg-[var(--at-line)]" aria-hidden="true" />
      <Tool label={m('zoomOut')} disabled={!file || scale <= STEPS[0] * 1.01} onClick={() => zoomBy(false)}><Minus size={16} /></Tool>
      <span role="status" aria-live="off" data-zoom className="w-11 shrink-0 text-center text-xs tabular-nums text-[var(--at-muted)]">{file ? `${Math.round((scale / ACTUAL) * 100)}%` : '–'}</span>
      <Tool label={m('zoomIn')} disabled={!file || scale >= STEPS[STEPS.length - 1] * 0.99} onClick={() => zoomBy(true)}><Plus size={16} /></Tool>
      <Tool label={m('fit')} disabled={!file} pressed={zoom === null} onClick={() => setZoom(null)}><MoveHorizontal size={16} /></Tool>
      <Tool label={m('find')} disabled={!file} pressed={finding} onClick={() => (finding ? closeFind() : openFind())} className="ml-auto"><SearchIcon size={16} /></Tool>
    </div>

    {finding && file && <form role="search" className="flex shrink-0 items-center gap-1 border-b border-[var(--at-line)] px-3 py-1.5" onSubmit={e => { e.preventDefault(); step(1); }}>
      <SearchIcon size={14} aria-hidden="true" className="shrink-0 text-[var(--at-muted)]" />
      <input ref={finder} autoFocus value={query} maxLength={200} onChange={e => type(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); step(-1); } }}
        aria-label={m('find')} placeholder={m('findIn', { n: count })} className="h-8 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none focus-visible:outline-none placeholder:text-[var(--at-muted)]" />
      <span role="status" className="shrink-0 text-xs tabular-nums text-[var(--at-muted)]">{!search ? '' : search.hits.length ? m('hits', { i: hit + 1, n: `${search.hits.length}${search.done ? '' : '+'}` })
        : !search.done ? m('reading', { i: search.read, n: count }) : search.hasText ? m('noHits') : m('noText')}</span>
      <Tool label={m('previousHit')} disabled={!hits?.length} onClick={() => step(-1)}><ChevronUp size={16} /></Tool>
      <Tool label={m('nextHit')} disabled={!hits?.length} onClick={() => step(1)}><ChevronDown size={16} /></Tool>
      <Tool label={m('closeFind')} onClick={closeFind}><X size={15} /></Tool>
    </form>}

    {source && note && hidden !== turn && <div className="flex shrink-0 items-start gap-2.5 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-2">
      {passage?.state === 'locating' ? <Loader2 size={15} aria-hidden="true" className="mt-0.5 shrink-0 animate-spin text-[var(--at-link)]" /> : <Quote size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--at-warn)]" />}
      <div className="min-w-0 flex-1 text-xs">
        <p role="status" className="text-[var(--at-text)]"><span className="font-semibold">{m('fromAnswer')}{source.ref ? ` · ${source.ref}` : ''}</span><span className="text-[var(--at-muted)]"> — {note}</span></p>
        {source.quote && <p className="mt-0.5 line-clamp-2 break-words text-[var(--at-muted)]" title={source.quote}>“{source.quote.trim()}”</p>}
      </div>
      {passage?.state === 'found' && <button type="button" onClick={() => show(passage.pages[0], PASSAGE)} className="shrink-0 rounded px-1.5 py-0.5 text-xs text-[var(--at-link)] hover:underline">{m('back')}</button>}
      <button type="button" title={m('hide')} aria-label={m('hide')} onClick={() => setHidden(turn)} className="shrink-0 rounded p-0.5 text-[var(--at-muted)] hover:text-[var(--at-text)]"><X size={14} /></button>
    </div>}
    {notice && <p role="alert" className="shrink-0 border-b border-[var(--at-danger)]/30 bg-[var(--at-danger)]/10 px-3 py-2 text-xs text-[var(--at-danger-text)]">{notice}</p>}

    {file ? <PdfPages key={doc.fileId} ref={pages} file={file} start={Math.min(start, file.pages)} zoom={zoom} marks={marks} seek={seek} label={m('pages', { name: doc.name })} pageLabel={n => m('page', { n })} pageFailed={m('pageFailed')} onPage={onPage} onScale={setScale} />
      : error ? <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 bg-[var(--at-panel-2)] p-6 text-center">
        <FileWarning size={30} aria-hidden="true" className="text-[var(--at-warn)]" />
        <p className="font-semibold text-[var(--at-text-strong)]">{error === 'noPreview' ? m('noPreviewTitle', { type: doc.type.toUpperCase() }) : m('failed')}</p>
        <p className="max-w-md text-sm text-[var(--at-muted)]">{typeof error === 'string' ? m(error) : error.message}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {error !== 'noPreview' && <button type="button" onClick={() => setAttempt(a => a + 1)} className="h-9 rounded-lg bg-[var(--at-fill)] px-4 text-sm font-semibold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]">{m('retry')}</button>}
          <button type="button" onClick={() => void download()} disabled={downloading} className={`flex h-9 items-center gap-2 rounded-lg px-4 text-sm ${error === 'noPreview' ? 'bg-[var(--at-fill)] font-semibold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]' : 'border border-[var(--at-line)] hover:bg-[var(--at-hover)]'}`}><Download size={14} aria-hidden="true" />{m('download')}</button>
        </div>
      </div>
        : <div className="flex flex-1 flex-col items-center gap-4 overflow-hidden bg-[var(--at-panel-2)] p-6">
          <p role="status" className="flex max-w-md items-center gap-2 text-center text-sm text-[var(--at-muted)]"><Loader2 size={16} aria-hidden="true" className="shrink-0 animate-spin text-[var(--at-link)]" />{slow && doc.type !== 'pdf' ? m('converting', { type: doc.type.toUpperCase() }) : m('loading')}</p>
          <div aria-hidden="true" className={`w-full max-w-2xl animate-pulse space-y-3 rounded-sm bg-white/90 p-8 shadow-lg motion-reduce:animate-none ${doc.type === 'pptx' ? 'aspect-video' : 'aspect-[1/1.41]'}`}>
            {[60, 95, 88, 92, 40, 90, 84].map((w, i) => <div key={i} className="h-3 rounded bg-slate-200" style={{ width: `${w}%` }} />)}
          </div>
        </div>}
  </section>;
}
