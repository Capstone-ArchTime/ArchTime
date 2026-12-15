import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, App, Button, Modal } from 'antd';
import { ArrowLeft, ChevronDown, ChevronUp, Layers, Minimize, PanelRight } from 'lucide-react';
import ArchitectureDiagram from './ArchitectureDiagram';
import type { Viewport } from './ArchitectureDiagram';
import FloatingToolbar from './FloatingToolbar';
import Inspector from './Inspector';
import IssuesPanel, { IssuesChip } from './IssuesPanel';
import LayersPanel from './LayersPanel';
import { exportDiagram } from './export';
import type { ExportFormat } from './export';
import { validateView, validationOptionsFor } from '@/features/architecture/validate';
import { layoutGraph } from '@/features/architecture/layout';
import { validateLayout } from '@/features/architecture/layout-validate';
import { componentScene, ROLE_LABEL } from '@/features/architecture/scene';
import { CLASS_NODE_LIMIT, FOLDER_PREFIX, detailScene, searchOptions } from '@/features/architecture/navigation';
import { TIER_PREFIX, collapseTiers, isFoldedEdgeId, tierBands, tierOf } from '@/features/architecture/tiers';
import { computeHighlight } from '@/features/architecture/highlight';
import type { Highlight } from '@/features/architecture/highlight';
import { exportCaption, exportFileBase } from '@/features/architecture/export-file';
import type { ExportMeta } from '@/features/architecture/export-file';
import { issuesFor, planShow, summarize } from '@/features/architecture/issues';
import type { Issue, IssueAction, IssueInput } from '@/features/architecture/issues';
import { escapeAction, escapeTaken, isFocusKey, loadPanelChoice, resolvePanels, savePanelChoice, setPanel, togglePanels } from '@/features/architecture/panels';
import type { PanelChoice, PanelInput, Side } from '@/features/architecture/panels';
import { parseHash, routeAfter, serializeHash } from '@/features/architecture/url-state';
import type { ViewerState } from '@/features/architecture/url-state';
import { useThemeDefinition } from '@/features/ui-theme';
import { COMPONENT_ROLES } from '@/features/architecture/types';
import type { ArchitectureView, ComponentRole } from '@/features/architecture/types';
import type { SnapshotSummary } from '@/features/architecture/api';
import { useCommitImpacts } from '@/features/useCommitImpacts';
import { EVOLUTION_MARK } from '@/features/architecture/evolution';
import type { EvolutionMark, HistoryEntry } from '@/features/architecture/evolution';
import { readDiagramTheme } from '@/features/display-prefs';
import { translateOr } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { message as text, useMessages } from '@/i18n/define';
import { ARCH } from './messages';

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
/** What "Show in diagram" highlights when an issue involves several components; valid only for the URL it was made at. */
interface Pin { at: string; id: string; title: string; nodes: Set<string>; edges: Set<string> }

/**
 * The workspace around one verified view, laid out like a design tool: layers on the left, the artboard in the middle
 * with a floating toolbar, properties on the right. The source of the view (sample or server) is chosen by the page;
 * `base` carries that choice so it is kept in the URL together with the viewer state. Panel rules (which are open at
 * which width, full screen, what is remembered) live in features/architecture/panels.ts.
 */
export default function ArchitectureViewer({ view, base, hash, commit, lead, overview, snapshots, snapshotId, onSnapshot, focusMode, onFocusMode, issueContext, onIssueAction, exportInfo, projectId, mappingVersion, marks, historyFor, sourceLink }: {
  view: ArchitectureView;
  base: ViewerState;
  hash: string;
  commit: (state: ViewerState, push?: boolean) => void;
  /** Shown in the properties panel when nothing is selected: quality, AI results… */
  /** How each component came about since the previous snapshot (features/architecture/evolution.ts); drawn on the cards. */
  marks?: Record<string, EvolutionMark>;
  /** The names a component had in earlier snapshots, shown when it is selected. */
  historyFor?: (componentId: string) => HistoryEntry[];
  /** Shown right under the issues while nothing is selected (what changed since the previous snapshot). */
  lead?: ReactNode;
  overview?: ReactNode;
  /** A file at the shown commit on the Git host, when the host is known (navigation.ts sourceUrl). */
  sourceLink?: (path: string, line?: number) => string | null;
  snapshots?: SnapshotSummary[];
  snapshotId?: string;
  onSnapshot?: (id: string) => void;
  /** Full screen: owned by the page, which also hides its own header. */
  focusMode: boolean;
  onFocusMode: (on: boolean) => void;
  /** What the issues list needs beyond the view: quality measures, staleness, the AI receipt, and whether the person may act. */
  issueContext?: Omit<IssueInput, 'view' | 'warnings' | 'layoutIssues'>;
  onIssueAction?: (action: IssueAction) => void;
  /** Names exported files and images (workspace, snapshot, date); never taken from the view's own title, which is a commit title. */
  exportInfo?: ExportMeta;
  /** The workspace the view belongs to; absent for samples, which have no commits to look through. */
  projectId?: string;
  /** Changes when the snapshot is grouped again, so the commits found for the old grouping are not reused. */
  mappingVersion?: string;
}) {
  const { message } = App.useApp();
  const t = useMessages(ARCH);
  // Starts in the colours chosen in Settings; the toolbar (or T) switches for this visit only.
  const [themeName, setThemeName] = useState<'dark' | 'light'>(readDiagramTheme);
  const [weights, setWeights] = useState(false);
  const [hoverEdge, setHoverEdge] = useState<string | undefined>();
  const [hoverNode, setHoverNode] = useState<string | undefined>();
  // Rows of the component map folded into one box each; they belong to the view they were folded in.
  const [folds, setFolds] = useState<{ view: ArchitectureView; rows: number[] }>({ view, rows: [] });
  const [helpOpen, setHelpOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // The remembered choice (beside the artboard) and the drawers opened over it; see panels.ts for what follows from them.
  const [saved, setSaved] = useState<PanelChoice>(() => loadPanelChoice());
  const [drawers, setDrawers] = useState<PanelChoice>({});
  const panelInput: PanelInput = { width, focus: focusMode, saved, drawers };
  const { left, right, overlay, layout: panelLayout } = resolvePanels(panelInput);
  const applyPanels = (next: Pick<PanelInput, 'saved' | 'drawers'>) => {
    if (next.saved !== saved) { setSaved(next.saved); savePanelChoice(next.saved); }
    setDrawers(next.drawers);
  };
  const setSide = (side: Side, open: boolean) => applyPanels(setPanel(panelInput, side, open));
  const changeFocus = (on: boolean) => { setDrawers({}); onFocusMode(on); };
  /** The exit button disappears with the mode, so a keyboard user would land on <body>; hand focus to the toolbar's own full screen button (or "More" when it is folded). */
  const exitFocus = () => {
    changeFocus(false);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[role="toolbar"] [aria-label="${t('fullScreen')}"], [role="toolbar"] [aria-label="${t('more')}"]`)?.focus());
  };
  const [legend, setLegend] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);
  const searchRef = useRef<{ focus: () => void } | null>(null);
  const viewport = useRef<Viewport | null>(null);
  // Each look names its drawing colours for the viewer's dark and light modes (src/theme/themes).
  const theme = useThemeDefinition().diagram[themeName];

  // Ids in the URL are checked against what is actually on screen: first against the components, then against the class view if one is open.
  const detailId = parseHash(hash, { components: new Set(view.components.map(c => c.id)) }).detail;
  // Inside a component of more than CLASS_NODE_LIMIT files the files are folded into folders; one folder opens at a time.
  const [openedFolder, setOpenedFolder] = useState<{ detail: string; folder: string } | null>(null);
  const folder = openedFolder && openedFolder.detail === detailId ? openedFolder.folder : null;
  const scene = useMemo(() => (detailId ? detailScene(view, detailId, folder) : { ...componentScene(view), folded: false }), [view, detailId, folder]);
  const state = useMemo<ViewerState>(() => {
    const components = new Set([...scene.nodes.map(n => n.id), ...(detailId ? [detailId] : [])]);
    const edges = new Set(scene.edges.map(e => e.id));
    // An arrow into a folded row exists only in the drawn scene (collapseTiers), so it is accepted while its row is folded.
    const foldedRows = scene.mode === 'components' && folds.view === view ? folds.rows : [];
    const known = { components, edges: { has: (id: string) => edges.has(id) || isFoldedEdgeId(id, foldedRows, components) } };
    return { ...parseHash(hash, known), ...base };
  }, [hash, scene, detailId, base, folds, view]);
  // A route end chosen before the other one: kept here, since only a route with both ends goes in the URL.
  const [routeDraft, setRouteDraft] = useState<[string, string] | null>(null);
  const draftRoute = !state.route && routeDraft && routeDraft.every(id => !id || scene.nodes.some(n => n.id === id)) ? routeDraft : undefined;

  const verification = useMemo(() => validateView(view, validationOptionsFor(view)), [view]);
  const fullLayout = useMemo(() => layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges), [scene]);
  const layoutIssues = useMemo(() => validateLayout(fullLayout), [fullLayout]);
  // Folded rows: a row holding the selection stays open, so what is selected is always on screen.
  const rows = useMemo(() => tierOf(fullLayout), [fullLayout]);
  const rowsOfSelection = useMemo(() => {
    const open = new Set<number>();
    const edge = state.edge ? scene.edges.find(e => e.id === state.edge) : undefined;
    for (const id of [state.focus, ...(state.route ?? []), edge?.source, edge?.target]) {
      const row = id ? rows.get(id) : undefined;
      if (row !== undefined) open.add(row);
    }
    return open;
  }, [state.focus, state.route, state.edge, scene, rows]);
  const folded = useMemo(() => new Set(scene.mode === 'components' && folds.view === view ? folds.rows.filter(r => !rowsOfSelection.has(r)) : []), [scene.mode, folds, view, rowsOfSelection]);
  const language = t.language;
  const shown = useMemo(() => collapseTiers(scene, rows, folded, (row, count) => {
    const n = row + 1;
    return { title: text(ARCH, 'tierFoldedTitle', { n }, language), subtitle: text(ARCH, 'tierFoldedSubtitle', { count }, language), aria: text(ARCH, 'expandTier', { n }, language), hint: text(ARCH, 'expandTier', { n }, language) };
  }), [scene, rows, folded, language]);
  const layout = useMemo(() => (shown === scene ? fullLayout : layoutGraph(shown.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), shown.edges)), [shown, scene, fullLayout]);
  const tiers = useMemo(() => (scene.mode !== 'components' ? undefined : tierBands(shown, layout).map(b => {
    const n = b.index + 1;
    const label = b.collapsed ? text(ARCH, 'tierFolded', { n, count: b.count }, language)
      : b.roles.length ? text(ARCH, 'tierRoles', { n, roles: b.roles.map(r => translateOr(`archRole.${r}`, ROLE_LABEL[r])).join(', ') }, language)
      : text(ARCH, 'tier', { n }, language);
    return { index: b.index, collapsed: b.collapsed, label, toggleLabel: text(ARCH, b.collapsed ? 'expandTier' : 'collapseTier', { n }, language) };
  })), [scene.mode, shown, layout, language]);
  // A pinned highlight (several components of one issue) belongs to the URL it was made at; any other change drops it.
  if (pin && pin.at !== hash) setPin(null); // adjusting state while rendering, so it cannot come back when the URL does
  const hasSelection = !!(state.focus || state.edge || state.route);
  const activePin = pin && pin.at === hash && !hasSelection ? pin : null;
  const computed = useMemo(() => computeHighlight(shown, state), [shown, state]);
  // With nothing selected, the card under the pointer lights up with its own arrows and everything else fades.
  const hovered = !activePin && !computed.nodes && hoverNode && shown.nodes.some(n => n.id === hoverNode) ? hoverNode : undefined;
  const hoverLight = useMemo(() => (hovered ? computeHighlight(shown, { focus: hovered }) : null), [shown, hovered]);
  const selectionLight: Highlight = useMemo(() => (activePin ? { nodes: activePin.nodes, edges: activePin.edges, primaryRoute: null, routes: [] } : computed), [activePin, computed]);
  const highlight = hoverLight ?? selectionLight;
  const errors = verification.issues.filter(i => i.severity === 'error');
  const warnings = useMemo(() => verification.issues.filter(i => i.severity === 'warning'), [verification]);

  // The issues belong to the whole map, so the chip says the same in the inner view: its layout problems are those of the component map.
  const mapLayoutIssues = useMemo(() => {
    if (scene.mode === 'components') return layoutIssues;
    const map = componentScene(view);
    return validateLayout(layoutGraph(map.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), map.edges));
  }, [scene.mode, layoutIssues, view]);
  const issues = useMemo(() => issuesFor({ ...issueContext, view, warnings, layoutIssues: mapLayoutIssues }), [issueContext, view, warnings, mapLayoutIssues]);
  const summary = useMemo(() => summarize(issues), [issues]);
  const verified = t(view.generator === 'folder' ? 'verifiedFolders' : 'verifiedCount', { components: view.components.length, edges: view.edges.length });
  // "Changed in commits" is asked for once per snapshot, the first time a component is selected; see useCommitImpacts.
  const componentSelected = scene.mode === 'components' && !!state.focus && !state.edge && !state.route && view.components.some(c => c.id === state.focus);
  const commitImpacts = useCommitImpacts(projectId, snapshotId, componentSelected, mappingVersion);

  const go = useCallback((next: ViewerState, push = false) => commit({ ...base, ...(detailId ? { detail: detailId } : {}), ...next }, push), [commit, base, detailId]);
  const clearSelection = useCallback(() => { setPin(null); commit({ ...base, ...(detailId ? { detail: detailId } : {}), ...(state.lens ? { lens: state.lens } : {}) }); }, [commit, base, detailId, state.lens]);

  const changeRoute = (end: 0 | 1, id: string | undefined) => {
    const next = routeAfter(state.route ?? draftRoute, end, id, state.focus);
    setRouteDraft(next.draft ?? null);
    if (next.route) go({ route: next.route });
    else if (state.route) clearSelection(); // the route in the URL lost an end
  };
  const toggleTier = (row: number) => {
    const current = folds.view === view ? folds.rows : [];
    const folding = !current.includes(row);
    // The row holding the selection stays open, so folding it lets the selection go.
    if (folding && rowsOfSelection.has(row)) clearSelection();
    setHoverNode(undefined);
    setFolds({ view, rows: folding ? [...current, row] : current.filter(r => r !== row) });
  };
  const focusNode = (id: string) => {
    if (id.startsWith(TIER_PREFIX)) { toggleTier(Number(id.slice(TIER_PREFIX.length))); return; }
    if (state.focus === id && !state.route) clearSelection(); else go({ focus: id, ...(state.lens ? { lens: state.lens } : {}) });
  };
  const selectLayer = (id: string) => {
    go({ focus: id, ...(state.lens ? { lens: state.lens } : {}) });
    if (overlay) setSide('left', false); // a drawer would hide what was just selected
    viewport.current?.reveal([id]);
  };
  const selectEdge = (id: string) => go({ edge: id, ...(state.lens ? { lens: state.lens } : {}) });
  const openDetail = (id: string) => {
    if (id.startsWith(TIER_PREFIX)) return; // the click before the double click already opened it
    if (scene.mode === 'components') commit({ ...base, detail: id }, true);
    else if (detailId && id.startsWith(FOLDER_PREFIX)) { setOpenedFolder({ detail: detailId, folder: id.slice(FOLDER_PREFIX.length) }); go({}); }
  };
  const closeDetail = useCallback(() => commit({ ...base }, true), [commit, base]);

  /** "Show in diagram": the existing focus and edge selections for one component or edge, a pinned highlight for several. */
  const showIssue = (issue: Issue) => {
    const plan = planShow(issue);
    if (!plan) return;
    const known = new Set(view.components.map(c => c.id));
    if (plan.kind === 'focus') commit({ ...base, focus: plan.id });
    else if (plan.kind === 'edge') commit({ ...base, edge: plan.id });
    else {
      const nodes = new Set(plan.nodes.filter(id => known.has(id)));
      const edges = new Set(plan.edges);
      for (const e of view.edges) if (edges.has(e.id)) { nodes.add(e.source); nodes.add(e.target); }
      commit({ ...base });
      setFolds({ view, rows: [] }); // every component of the issue must be on screen
      setPin({ at: serializeHash({ ...base }), id: issue.id, title: issue.title, nodes, edges });
    }
    if (overlay) setSide('right', false); // a drawer would hide what was just highlighted
    // The viewer redraws the component map first (the inner view has no such boxes), then brings them into view.
    requestAnimationFrame(() => viewport.current?.reveal(issue.components.filter(id => known.has(id))));
  };
  /** The chip: back to the overview, with the panel open and the list at the top. */
  const openIssues = () => {
    if (hasSelection || activePin) clearSelection();
    if (!right) setSide('right', true);
    requestAnimationFrame(() => document.getElementById('architecture-issues')?.scrollIntoView({ block: 'start' }));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      // Ctrl/Cmd + \ hides or shows the panels, as in design tools.
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') { event.preventDefault(); applyPanels(togglePanels(panelInput)); return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isFocusKey(event)) { event.preventDefault(); changeFocus(!focusMode); return; }
      if (event.key === '/') { event.preventDefault(); searchRef.current?.focus(); }
      else if (event.key === '?') setHelpOpen(true);
      else if (event.key.toLowerCase() === 't') setThemeName(v => (v === 'dark' ? 'light' : 'dark'));
      else if (event.key.toLowerCase() === 'w') setWeights(v => !v);
      else if (event.key === 'Escape' && !helpOpen && !escapeTaken(event, document)) {
        // The browser's own full screen takes Esc itself; this is for the in-page mode.
        const action = escapeAction({ selection: hasSelection || !!activePin, detail: !!detailId, focus: focusMode });
        if (action === 'clear-selection') clearSelection(); else if (action === 'close-detail') closeDetail(); else if (action === 'exit-focus') changeFocus(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const detailName = detailId ? view.components.find(c => c.id === detailId)?.name : undefined;
  const caption = exportCaption({ ...exportInfo, detail: detailName });
  async function run(format: ExportFormat) {
    setExporting(true);
    try { await exportDiagram(format, { scene: shown, layout, theme, title: caption.title, caption }, view, theme.background, exportFileBase({ ...exportInfo, detail: detailName })); }
    catch (cause) { message.error(t('exportFailed', { format: format.toUpperCase(), reason: cause instanceof Error ? cause.message : t('unknownError') })); }
    finally { setExporting(false); }
  }

  const options = useMemo(() => searchOptions(scene, view), [scene, view]);
  const markKinds = [...new Set(Object.values(marks ?? {}).map(m => m.kind))];
  const history = scene.mode === 'components' && state.focus && historyFor ? historyFor(state.focus) : [];
  const roleOptions = COMPONENT_ROLES.filter(r => view.components.some(c => c.role === r)).map(r => ({ value: r, label: translateOr(`archRole.${r}`, ROLE_LABEL[r]) }));
  const panel = 'rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)]/95 shadow-[0_8px_30px_rgba(0,0,0,0.45)] backdrop-blur';

  if (errors.length > 0) {
    return <div className="p-6"><Alert type="error" showIcon title={t('failedVerification')} description={<ul className="list-disc pl-5">{errors.slice(0, 8).map((i, n) => <li key={n}><code>{i.code}</code> {i.message}</li>)}</ul>} /></div>;
  }
  // Over the artboard the panels start below the full-screen exit button so it stays reachable.
  const rightButton = focusMode || (overlay && !right);
  const drawer = overlay ? `absolute z-20 shadow-[0_0_40px_rgba(0,0,0,0.6)] ${focusMode ? 'top-12 bottom-0' : 'inset-y-0'}` : '';
  const leftWidth = overlay ? 'w-60' : panelLayout === 'roomy' ? 'w-56' : 'w-52';
  const rightWidth = overlay || panelLayout === 'roomy' ? 'w-72' : 'w-64';
  return <div ref={root} className="relative flex h-full min-h-0">
    {left && <aside aria-label={t('layers')} className={`${drawer} left-0 ${leftWidth} max-w-[85%] shrink-0 border-r border-[var(--at-line)] bg-[var(--at-chrome)]`}>
      {overlay && <div className="flex justify-end border-b border-[var(--at-line)] px-2 py-1"><Button size="small" type="text" onClick={() => setSide('left', false)}>{t('close')}</Button></div>}
      <LayersPanel scene={scene} theme={theme} highlight={selectionLight} selected={state.focus} onSelect={selectLayer} onOpen={openDetail}
        snapshots={snapshots} snapshotId={snapshotId} onSnapshot={onSnapshot} />
    </aside>}

    <ArchitectureDiagram className="h-full min-w-0 flex-1" apiRef={viewport}
      gridColor={theme.grid} scene={shown} layout={layout} theme={theme} title={caption.title} highlight={highlight} tiers={tiers} onTierToggle={toggleTier} onNodeHover={setHoverNode}
      selectedNode={state.focus} selectedEdge={state.edge} hoverEdge={hoverEdge} showWeights={weights} marks={scene.mode === 'components' ? marks : undefined}
      onNodeClick={focusNode} onNodeOpen={openDetail} onEdgeClick={selectEdge} onEdgeHover={setHoverEdge}
      overlay={vp => <>
        {/* Room is kept for the button at the top right (Exit full screen, Issues / Details), so on a phone the group wraps instead of sliding under it. */}
        <div data-overlay className={`absolute left-3 top-3 z-10 flex flex-wrap items-start gap-2 ${rightButton ? 'max-w-[calc(100%-9.5rem)]' : 'max-w-[calc(100%-1.5rem)]'}`}>
          {overlay && !left && <Button size="small" icon={<Layers size={14} />} onClick={() => setSide('left', true)}>{t('layers')}</Button>}
          {detailId && <Button size="small" icon={<ArrowLeft size={14} />} onClick={closeDetail}>{t('allComponents')}{detailName ? t('inside', { name: detailName }) : ''}</Button>}
          {folder && <Button size="small" icon={<ArrowLeft size={14} />} onClick={() => { setOpenedFolder(null); go({}); }}>{t('allFolders')}</Button>}
          {scene.folded && !folder && <span className={`${panel} px-2.5 py-1.5 text-xs text-[var(--at-muted)]`}>{t('folded', { n: CLASS_NODE_LIMIT })}</span>}
          <IssuesChip summary={summary} verified={verified} onClick={openIssues} />
          <div className={`${panel} text-xs`}>
            <button type="button" className="flex items-center gap-1.5 px-2.5 py-1.5 text-[var(--at-text)] hover:text-[var(--at-text-strong)]" aria-expanded={legend} onClick={() => setLegend(v => !v)}>
              {t('legend')} {legend ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
            {legend && <ul className="space-y-1 px-3 pb-2.5 text-[var(--at-muted)]" aria-label={t('legend')}>
              {roleOptions.map(r => <li key={r.value} className="flex items-center gap-2"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: theme.role[r.value as ComponentRole] }} />{r.label}</li>)}
              <li className="flex items-center gap-2"><span className="inline-block w-5 border-t-2" style={{ borderColor: theme.cycle }} />{t('circular')}</li>
              <li className="flex items-center gap-2"><span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: theme.edge }} />{t('upward')}</li>
              {scene.mode === 'components' && markKinds.map(kind => <li key={kind} className="flex items-center gap-2"><span className="rounded-full border px-1 font-mono text-[11px] font-bold" style={{ borderColor: EVOLUTION_MARK[kind].color, color: EVOLUTION_MARK[kind].color }}>{EVOLUTION_MARK[kind].label}</span>{EVOLUTION_MARK[kind].help}</li>)}
            </ul>}
          </div>
        </div>

        {rightButton && <div data-overlay className="absolute right-3 top-3 z-30 flex items-start gap-2">
          {!focusMode && <Button size="small" icon={<PanelRight size={14} />} onClick={() => setSide('right', true)}>{hasSelection ? t('details') : summary.count ? t('issuesCount', { n: summary.count }) : t('overview')}</Button>}
          {focusMode && <Button size="small" type="primary" icon={<Minimize size={14} />} onClick={exitFocus}>{t('exitFullScreen')}</Button>}
        </div>}

        {activePin && <div data-overlay className="absolute bottom-[4.5rem] left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)]/95 py-1 pl-3 pr-1 text-xs text-[var(--at-text)] shadow-[0_8px_30px_rgba(0,0,0,0.45)] backdrop-blur">
          <span className="min-w-0 truncate">{t('showing', { title: activePin.title })}</span>
          <Button size="small" type="text" onClick={clearSelection}>{t('clearHighlight')}</Button>
        </div>}

        {state.route && !highlight.primaryRoute &&<div data-overlay className="absolute left-1/2 top-3 z-10 -translate-x-1/2">
          <Alert type="warning" showIcon title={t('noPath')} />
        </div>}

        <FloatingToolbar viewport={vp} options={options} searchRef={searchRef} focus={state.focus}
          onFind={id => { if (id) { go({ focus: id }); vp.reveal([id]); } else clearSelection(); }}
          reach={state.reach ?? 'direct'} onReach={value => state.focus && go({ focus: state.focus, ...(value === 'direct' ? {} : { reach: value }) })}
          route={state.route ?? draftRoute}
          onRouteFrom={id => changeRoute(0, id)}
          onRouteTo={id => changeRoute(1, id)}
          roleOptions={scene.mode === 'components' ? roleOptions : undefined} lens={state.lens}
          onLens={roles => commit({ ...base, ...state, lens: roles.length ? roles : undefined })}
          weights={weights} onWeights={() => setWeights(v => !v)} light={themeName === 'light'} onTheme={() => setThemeName(v => (v === 'dark' ? 'light' : 'dark'))}
          layers={left} onLayers={() => setSide('left', !left)} inspector={right} onInspector={() => setSide('right', !right)}
          focusMode={focusMode} onFocusMode={() => changeFocus(!focusMode)}
          exporting={exporting} onExport={format => { void run(format); }} onHelp={() => setHelpOpen(true)} hasSelection={hasSelection || !!activePin} />

        <Modal open={helpOpen} onCancel={() => setHelpOpen(false)} footer={null} title={t('keyboard')} getContainer={vp.container}>
          <dl className="grid grid-cols-[150px_1fr] gap-y-2 text-sm">
            {[
              [t('keyScroll'), t('pan')], [t('keyDrag'), t('pan')], [t('keyCtrlScroll'), t('zoomPointer')],
              ['+  /  -', t('zoomInOut')], ['0', t('fitWhole')], ['F', t('zoomSelection')], ['M', t('toggleMinimap')],
              ['Shift + F', t('fullScreenHelp')],
              ['Ctrl + \\', t('sidePanels')],
              [t('keyClick'), t('focusComponent')], [t('keyDouble'), t('showInside')],
              ['/', t('findComponent')], ['Esc', t('escHelp')],
              ['T', t('toggleTheme')], ['W', t('showCounts')], ['?', t('thisHelp')],
            ].map(([k, v]) => <div key={k} className="contents"><dt className="font-mono text-xs text-[var(--at-link)]">{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Modal>
      </>} />

    {right && <aside aria-label={t('properties')} className={`${drawer} right-0 ${rightWidth} max-w-[85%] shrink-0 overflow-auto border-l border-[var(--at-line)] bg-[var(--at-chrome)]`}>
      {overlay && <div className="sticky top-0 z-10 flex justify-end border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-2 py-1">
        <Button size="small" type="text" onClick={() => setSide('right', false)}>{t('close')}</Button>
      </div>}
      <div className="space-y-4 p-3">
        {hasSelection && <button type="button" onClick={clearSelection} className="flex items-center gap-1.5 text-xs text-[var(--at-link)] hover:text-[var(--at-link-hover)]">
          <ArrowLeft size={12} aria-hidden /> {summary.count ? t('overviewIssuesN', { n: summary.count }) : t('overviewIssues')}
        </button>}
        {!hasSelection && <IssuesPanel issues={issues} summary={summary} verified={verified} activeId={activePin?.id} inner={scene.mode !== 'components'} onShow={showIssue} onAction={onIssueAction} view={view} sourceLink={sourceLink} />}
        {!hasSelection && lead}
        <Inspector view={view} scene={scene} drawn={shown} theme={theme} selectedNode={state.focus} selectedEdge={state.edge} highlight={selectionLight} onSelectNode={focusNode} onSelectEdge={selectEdge} onOpen={openDetail} sourceLink={sourceLink}
          commits={projectId && snapshotId ? { projectId, state: commitImpacts, onRetry: commitImpacts.retry } : undefined} />
        {state.focus && marks?.[state.focus] && <p className="text-xs text-[var(--at-muted)]"><span className="mr-1.5 rounded-full border px-1.5 font-mono text-[11px] font-bold" style={{ borderColor: marks[state.focus].color, color: marks[state.focus].color }}>{marks[state.focus].label}</span>
          {EVOLUTION_MARK[marks[state.focus].kind].help}{marks[state.focus].from.length ? `: ${marks[state.focus].from.join(', ')}` : ''}.</p>}
        {history.length > 1 && <section aria-label={t('earlierNames')}>
          <h3 className="mb-2 font-mono text-[11px] uppercase tracking-wider text-[var(--at-muted)]">{t('throughSnapshots')}</h3>
          <ol className="space-y-1 text-xs">{history.map(h => <li key={h.snapshotId} className="flex items-baseline gap-2">
            <button type="button" disabled={!onSnapshot || h.snapshotId === snapshotId} onClick={() => onSnapshot?.(h.snapshotId)} className="shrink-0 font-mono text-[var(--at-link)] hover:text-[var(--at-link-hover)] disabled:cursor-default disabled:text-[var(--at-muted)]" aria-label={t('openSnapshot', { hash: h.snapshot?.hash ?? h.snapshotId })}>{h.snapshot?.hash.slice(0, 7) ?? '?'}</button>
            <span className="min-w-0 truncate text-[var(--at-text)]">{h.name}</span>
            {h.snapshot?.date && <span className="ml-auto shrink-0 text-[var(--at-muted)]">{formatDate(h.snapshot.date)}</span>}
          </li>)}</ol>
          <p className="mt-1 text-xs leading-snug text-[var(--at-muted)]">{t('matchedFiles')}</p>
        </section>}
        {!hasSelection && overview}
      </div>
    </aside>}
  </div>;
}
