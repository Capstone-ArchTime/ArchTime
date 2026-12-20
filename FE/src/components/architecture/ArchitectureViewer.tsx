import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, App, Button, Dropdown, Modal } from 'antd';
import { ArrowLeft, ChevronDown, ChevronUp, Eye, Flame, MessageCircleQuestionMark, Minimize, Minus, PanelRight, Plus } from 'lucide-react';
import ArchitectureDiagram from './ArchitectureDiagram';
import type { Viewport } from './ArchitectureDiagram';
import FloatingToolbar from './FloatingToolbar';
import Inspector from './Inspector';
import IssuesPanel, { IssuesChip } from './IssuesPanel';
import { exportDiagram } from './export';
import type { ExportFormat } from './export';
import { validateView, validationOptionsFor } from '@/features/architecture/validate';
import { layoutGraph } from '@/features/architecture/layout';
import { validateLayout } from '@/features/architecture/layout-validate';
import { componentScene, ROLE_LABEL } from '@/features/architecture/scene';
import { FOLDER_PREFIX, detailScene, searchOptions } from '@/features/architecture/navigation';
import type { DetailScene } from '@/features/architecture/navigation';
import { FOLDER_DEPTH_MAX, FOLDER_DEPTH_MIN } from '@/features/architecture/api';
import { TIER_PREFIX, collapseTiers, isFoldedEdgeId, tierBands, tierOf } from '@/features/architecture/tiers';
import { computeHighlight } from '@/features/architecture/highlight';
import { isDense, loopGroups } from '@/features/architecture/density';
import { ROUTE_MAX_HOPS } from '@/features/architecture/queries';
import type { Highlight } from '@/features/architecture/highlight';
import { exportCaption, exportFileBase } from '@/features/architecture/export-file';
import type { ExportMeta } from '@/features/architecture/export-file';
import { issuesFor, planShow, summarize } from '@/features/architecture/issues';
import type { Issue, IssueAction, IssueInput } from '@/features/architecture/issues';
import { escapeAction, escapeTaken, isFocusKey, loadPanelChoice, resolvePanels, savePanelChoice, setPanel, togglePanels } from '@/features/architecture/panels';
import type { PanelChoice, PanelInput } from '@/features/architecture/panels';
import { parseHash, routeAfter, serializeHash } from '@/features/architecture/url-state';
import type { ViewerState } from '@/features/architecture/url-state';
import { useThemeDefinition } from '@/features/ui-theme';
import { COMPONENT_ROLES } from '@/features/architecture/types';
import type { ArchitectureView, ComponentRole, Provenance } from '@/features/architecture/types';
import { useCommitImpacts } from '@/features/useCommitImpacts';
import { useSnapshotChanges } from '@/features/architecture/useSnapshotChanges';
import { HEAT_COLOR, HEAT_LEVELS, componentHeat } from '@/features/architecture/heat';
import type { HotspotLevel } from '@/features/architecture/hotspots';
import type { HeatData } from './DiagramSvg';
import SourcePath from './SourcePath';
import { AskAiContext, useAskAi } from '@/features/ask-ai-context';
import type { AskAiApi } from '@/features/ask-ai-context';
import { componentFocus } from '@/features/ask-ai';
import { useSimple } from '@/features/view-mode';
import { EVOLUTION_MARK } from '@/features/architecture/evolution';
import type { EvolutionMark, HistoryEntry } from '@/features/architecture/evolution';
import { readDiagramTheme } from '@/features/display-prefs';
import { translateOr } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { message as text, useMessages } from '@/i18n/define';
import { ARCH } from './messages';

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
/** What "Show in diagram" highlights when an issue involves several components; valid only for the URL it was made at. */
/** A pinned issue highlight. For a loop, `suggested` holds the arrows suggested for review, shown unless `whole` (DENSE-04). */
interface Pin { at: string; id: string; title: string; nodes: Set<string>; edges: Set<string>; suggested?: Set<string>; whole: boolean }

/**
 * The workspace around one verified view: the artboard with a floating toolbar, and the overview, issues and properties
 * on the right. There is no list of layers on the left: the tiers on the artboard and the toolbar's Find do that job.
 * The source of the view (sample or server) is chosen by the page; `base` carries that choice so it is kept in the URL
 * together with the viewer state. Panel rules (when the side panel is open, full screen, what is remembered) live in
 * features/architecture/panels.ts.
 */
export default function ArchitectureViewer({ view, base, hash, commit, lead, overview, snapshotId, onSnapshot, focusMode, onFocusMode, issueContext, onIssueAction, exportInfo, projectId, mappingVersion, marks, historyFor, sourceLink, folderDepth }: {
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
  /** The Folder view's depth: the one drawn, whether the server chose it (Auto), and a change asked for (undefined is Auto). */
  folderDepth?: { depth: number; auto: boolean; loading: boolean; onChange: (depth: number | undefined) => void };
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
  const { right, overlay, layout: panelLayout } = resolvePanels(panelInput);
  const applyPanels = (next: Pick<PanelInput, 'saved' | 'drawers'>) => {
    if (next.saved !== saved) { setSaved(next.saved); savePanelChoice(next.saved); }
    setDrawers(next.drawers);
  };
  const setRight = (open: boolean) => applyPanels(setPanel(panelInput, open));
  // Asking from a drawer hands the room to the Ask-AI dock: left open, the drawer would cover the element asked about.
  // Simple pages: no tier bands, loop groups, evidence tags or issues on the map (features/view-mode.ts).
  const simple = useSimple();
  const outerAsk = useAskAi();
  const askHere: AskAiApi | null = outerAsk && { ...outerAsk, ask: (focus, question) => { if (overlay && right) setRight(false); outerAsk.ask(focus, question); } };
  const changeFocus = (on: boolean) => { setDrawers({}); onFocusMode(on); };
  /** The exit button disappears with the mode, so a keyboard user would land on <body>; hand focus to the toolbar's own full screen button (or "More" when it is folded). */
  const exitFocus = () => {
    changeFocus(false);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[role="toolbar"] [aria-label="${t('fullScreen')}"], [role="toolbar"] [aria-label="${t('more')}"]`)?.focus());
  };
  const [legend, setLegend] = useState(false);
  // The issues come after the overview, folded to their title and count; the chip on the canvas unfolds them.
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);
  const searchRef = useRef<{ focus: () => void } | null>(null);
  const viewport = useRef<Viewport | null>(null);
  // Each look names its drawing colours for the viewer's dark and light modes (src/theme/themes).
  const theme = useThemeDefinition().diagram[themeName];

  // Ids in the URL are checked against what is actually on screen: first against the components, then against the class view if one is open.
  const detailId = parseHash(hash, { components: new Set(view.components.map(c => c.id)) }).detail;
  // Inside a big component the files are folded into folders; one folder opens at a time, or "Show all files" draws them
  // all (navigation.ts, Q-26). Both choices belong to the component they were made in.
  const [openedFolder, setOpenedFolder] = useState<{ detail: string; folder: string } | null>(null);
  const folder = openedFolder && openedFolder.detail === detailId ? openedFolder.folder : null;
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const allFiles = !!detailId && unfolded === detailId;
  const scene = useMemo<DetailScene>(() => (detailId ? detailScene(view, detailId, folder, { allFiles }) : { ...componentScene(view), folded: false, canUnfold: false }), [view, detailId, folder, allFiles]);
  const detailFiles = useMemo(() => (detailId ? view.classes.filter(c => c.componentId === detailId).length : 0), [view, detailId]);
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
  // A dense map fades its arrows until a box is selected or pointed at; "Show all clearly" keeps them at full strength (Q-25).
  const dense = isDense(layout.nodes.length, layout.edges.length);
  const [allEdges, setAllEdges] = useState(false);
  // The loop groups of the whole drawing (folded rows included), labelled on their cards in place of red arrows (Q-24).
  const loopBadges = useMemo(() => {
    const badges: Record<string, { label: string; title: string }> = {};
    for (const g of loopGroups(scene.edges)) {
      const values = { n: g.n, count: g.members.length };
      const badge = { label: text(ARCH, scene.mode === 'components' ? 'loopBadge' : 'loopBadgeInner', values, language), title: text(ARCH, 'loopBadgeTitle', values, language) };
      for (const id of g.members) badges[id] = badge;
    }
    return badges;
  }, [scene, language]);
  const hasLoops = Object.keys(loopBadges).length > 0;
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
  const selectionLight: Highlight = useMemo(() => (activePin ? { nodes: activePin.nodes, edges: activePin.suggested && !activePin.whole ? activePin.suggested : activePin.edges, primaryRoute: null, routes: [] } : computed), [activePin, computed]);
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
  // One extra layer on the map at a time, chosen under "Show" (UX-20261216-01 item 5): nothing by default, the change
  // frequency (H) or the changes since the previous snapshot (C). The frequency is asked for once per snapshot the first
  // time it is chosen and counted here on the drawn components.
  const [mapLayer, setMapLayer] = useState<'none' | 'heat' | 'changes'>('none');
  const canHeat = !!projectId && !!snapshotId && scene.mode === 'components';
  const canChanges = scene.mode === 'components' && Object.keys(marks ?? {}).length > 0;
  const heatOn = mapLayer === 'heat' && canHeat;
  const changesOn = mapLayer === 'changes' && canChanges;
  const toggleLayer = (next: 'heat' | 'changes') => setMapLayer(v => (v === next ? 'none' : next));
  const changes = useSnapshotChanges(projectId, snapshotId, heatOn && canHeat);
  const heat = useMemo(() => (changes.status === 'done' && !changes.changes.unavailable ? componentHeat(view, changes.changes) : null), [changes, view]);
  const levelName = (level: HotspotLevel) => t(level === 'hot' ? 'heatHot' : level === 'active' ? 'heatActive' : 'heatStable');
  const heatBadges = useMemo(() => {
    if (!heatOn || !canHeat || !heat) return undefined;
    const days = heat.window.days;
    return Object.fromEntries(Object.values(heat.components).map(c => [c.componentId, {
      level: c.level,
      title: text(ARCH, 'heatNode', { level: text(ARCH, c.level === 'hot' ? 'heatHot' : c.level === 'active' ? 'heatActive' : 'heatStable', {}, language), count: c.commits, days }, language),
    } satisfies HeatData]));
  }, [heatOn, canHeat, heat, language]);
  const selectedHeat = heatOn && heat && componentSelected && state.focus ? heat.components[state.focus] : undefined;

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
  /** P2: choosing a component or a dependency shows what it is, also where the details are a drawer (narrow screens). */
  const showDetails = () => { if (!right && !focusMode) setRight(true); };
  const focusNode = (id: string) => {
    if (id.startsWith(TIER_PREFIX)) { toggleTier(Number(id.slice(TIER_PREFIX.length))); return; }
    if (state.focus === id && !state.route) { clearSelection(); return; }
    go({ focus: id, ...(state.lens ? { lens: state.lens } : {}) });
    showDetails();
  };
  const selectEdge = (id: string) => { go({ edge: id, ...(state.lens ? { lens: state.lens } : {}) }); showDetails(); };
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
      setPin({ at: serializeHash({ ...base }), id: issue.id, title: issue.title, nodes, edges, ...(plan.suggested ? { suggested: new Set(plan.suggested) } : {}), whole: false });
    }
    if (overlay) setRight(false); // a drawer would hide what was just highlighted
    // The viewer redraws the component map first (the inner view has no such boxes), then brings them into view.
    requestAnimationFrame(() => viewport.current?.reveal(issue.components.filter(id => known.has(id))));
  };
  /** The chip: back to the overview, with the panel open and the list unfolded and scrolled to. */
  const openIssues = () => {
    if (hasSelection || activePin) clearSelection();
    if (!right) setRight(true);
    setIssuesOpen(true);
    requestAnimationFrame(() => document.getElementById('architecture-issues')?.scrollIntoView({ block: 'start' }));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      // Ctrl/Cmd + \ hides or shows the side panel, as in design tools.
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') { event.preventDefault(); applyPanels(togglePanels(panelInput)); return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isFocusKey(event)) { event.preventDefault(); changeFocus(!focusMode); return; }
      if (event.key === '/') { event.preventDefault(); searchRef.current?.focus(); }
      else if (event.key === '?') setHelpOpen(true);
      else if (event.key.toLowerCase() === 't') setThemeName(v => (v === 'dark' ? 'light' : 'dark'));
      else if (event.key.toLowerCase() === 'w') setWeights(v => !v);
      else if (event.key.toLowerCase() === 'h' && canHeat) toggleLayer('heat');
      else if (event.key.toLowerCase() === 'c' && canChanges) toggleLayer('changes');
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
  // Pictures keep what is on screen (Q-27): the selection or pinned issue, the numbers if shown, the layer under "Show",
  // faded arrows; the caption says what of that applies, since a picture has no legend. Pointing is not kept.
  const nameOf = (id: string) => shown.nodes.find(n => n.id === id)?.title ?? id;
  const exportNotes = [
    activePin ? t('exportPinned', { title: activePin.title }) : state.route ? t('exportRoute', { from: nameOf(state.route[0]), to: nameOf(state.route[1]) })
      : state.edge ? t('exportEdge') : state.focus ? t('exportFocus', { name: nameOf(state.focus) }) : '',
    state.lens?.length ? t('exportLens', { roles: state.lens.map(r => translateOr(`archRole.${r}`, ROLE_LABEL[r])).join(', ') }) : '',
    folded.size ? t('exportFoldedTiers', { count: folded.size }) : '',
    scene.folded && !folder ? t('exportFoldedFiles') : '',
    heatBadges && heat ? t('heat', { days: heat.window.days }) : changesOn ? t('showChanges') : '',
    dense && !allEdges ? t('exportFaded') : '',
  ].filter(Boolean);
  const baseCaption = exportCaption({ ...exportInfo, detail: detailName });
  const caption = exportNotes.length ? { ...baseCaption, subtitle: [exportNotes.join(' · '), baseCaption.subtitle].filter(Boolean).join(' — ') } : baseCaption;
  async function run(format: ExportFormat) {
    setExporting(true);
    try {
      await exportDiagram(format, {
        scene: shown, layout, theme, title: caption.title, caption, loops: loopBadges, highlight: selectionLight, selectedNode: state.focus, selectedEdge: state.edge,
        showWeights: weights, marks: changesOn ? marks : undefined, heat: heatBadges, suggested: activePin?.suggested, dense: dense && !allEdges,
      }, view, theme.background, exportFileBase({ ...exportInfo, detail: detailName }));
    }
    catch (cause) { message.error(t('exportFailed', { format: format.toUpperCase(), reason: cause instanceof Error ? cause.message : t('unknownError') })); }
    finally { setExporting(false); }
  }

  const options = useMemo(() => searchOptions(scene, view), [scene, view]);
  // The tag most cards share is said once in the legend instead of on every card; UNKNOWN is always shown (UX-04).
  const quietTag = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of scene.nodes) if (n.kind === 'component' && n.tag) counts.set(n.tag, (counts.get(n.tag) ?? 0) + 1);
    const [top] = [...counts].sort((a, b) => b[1] - a[1]);
    return top && top[0] !== 'UNKNOWN' ? top[0] as Provenance : undefined;
  }, [scene]);
  const markKinds = [...new Set(Object.values(marks ?? {}).map(m => m.kind))];
  const history = scene.mode === 'components' && state.focus && historyFor ? historyFor(state.focus) : [];
  const roleOptions = COMPONENT_ROLES.filter(r => view.components.some(c => c.role === r)).map(r => ({ value: r, label: translateOr(`archRole.${r}`, ROLE_LABEL[r]) }));
  const panel = 'rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)]/95 shadow-[var(--at-shadow-overlay)] backdrop-blur';

  if (errors.length > 0) {
    return <div className="p-6"><Alert type="error" showIcon title={t('failedVerification')} description={<ul className="list-disc pl-5">{errors.slice(0, 8).map((i, n) => <li key={n}><code>{i.code}</code> {i.message}</li>)}</ul>} /></div>;
  }
  // Over the artboard the panels start below the full-screen exit button so it stays reachable.
  const rightButton = focusMode || (overlay && !right);
  const drawer = overlay ? `absolute z-20 shadow-[0_0_40px_rgba(0,0,0,0.6)] ${focusMode ? 'top-12 bottom-0' : 'inset-y-0'}` : '';
  const rightWidth = overlay || panelLayout === 'roomy' ? 'w-72' : 'w-64';
  const askFocus = askHere && state.focus ? componentFocus(view, state.focus) : null;

  return <AskAiContext.Provider value={askHere}><div ref={root} className="relative flex h-full min-h-0">

    <ArchitectureDiagram className="h-full min-w-0 flex-1" apiRef={viewport}
      gridColor={theme.grid} scene={shown} layout={layout} theme={theme} title={caption.title} highlight={highlight} tiers={simple ? undefined : tiers} onTierToggle={toggleTier} onNodeHover={setHoverNode}
      selectedNode={state.focus} selectedEdge={state.edge} hoverEdge={hoverEdge} showWeights={weights} marks={changesOn ? marks : undefined} heat={heatBadges} quietTag={quietTag} hideTags={simple}
      dense={dense && !allEdges} minimapEdges={!dense} loops={simple ? undefined : loopBadges} suggested={activePin?.suggested}
      onNodeClick={focusNode} onNodeOpen={openDetail} onEdgeClick={selectEdge} onEdgeHover={setHoverEdge}
      overlay={vp => <>
        {/* Room is kept for the button at the top right (Exit full screen, Issues / Details), so on a phone the group wraps instead of sliding under it. */}
        <div data-overlay className={`absolute left-3 top-3 z-10 flex flex-wrap items-start gap-2 ${rightButton ? 'max-w-[calc(100%-9.5rem)]' : 'max-w-[calc(100%-1.5rem)]'}`}>
          {detailId && <Button size="small" icon={<ArrowLeft size={14} />} onClick={closeDetail}>{t('allComponents')}{detailName ? t('inside', { name: detailName }) : ''}</Button>}
          {folder && <Button size="small" icon={<ArrowLeft size={14} />} onClick={() => { setOpenedFolder(null); go({}); }}>{t('allFolders')}</Button>}
          {scene.folded && !folder && <span className={`${panel} flex max-w-xs items-start gap-2 px-2.5 py-1.5 text-xs leading-snug text-[var(--at-muted)]`}>
            <span className="min-w-0">{t('folded', { files: detailFiles })}</span>
            {scene.canUnfold && <button type="button" onClick={() => { setUnfolded(detailId ?? null); go({}); }} className="shrink-0 font-medium text-[var(--at-link)] hover:text-[var(--at-link-hover)]">{t('showAllFiles')}</button>}
          </span>}
          {allFiles && !scene.folded && <span className={`${panel} flex max-w-xs items-start gap-2 px-2.5 py-1.5 text-xs leading-snug text-[var(--at-muted)]`}>
            <span className="min-w-0">{t('allFilesShown', { files: detailFiles })}</span>
            <button type="button" onClick={() => { setUnfolded(null); go({}); }} className="shrink-0 font-medium text-[var(--at-link)] hover:text-[var(--at-link-hover)]">{t('groupByFolder')}</button>
          </span>}
          {folderDepth && scene.mode === 'components' && <div role="group" aria-label={t('folderDepthGroup')} className={`${panel} flex items-center gap-1 py-1 pl-2.5 pr-1 text-xs text-[var(--at-muted)]`}>
            <span aria-live="polite">{folderDepth.loading ? t('depthLoading') : t(folderDepth.auto ? 'depthAuto' : 'depthChosen', { depth: folderDepth.depth, count: view.components.length })}</span>
            <Button size="small" type="text" icon={<Minus size={12} />} aria-label={t('shallower')} title={t('shallower')} disabled={folderDepth.loading || folderDepth.depth <= FOLDER_DEPTH_MIN} onClick={() => folderDepth.onChange(folderDepth.depth - 1)} />
            <Button size="small" type="text" icon={<Plus size={12} />} aria-label={t('deeper')} title={t('deeper')} disabled={folderDepth.loading || folderDepth.depth >= FOLDER_DEPTH_MAX} onClick={() => folderDepth.onChange(folderDepth.depth + 1)} />
            {!folderDepth.auto && <Button size="small" type="text" disabled={folderDepth.loading} onClick={() => folderDepth.onChange(undefined)}>{t('depthBackToAuto')}</Button>}
          </div>}
          {!simple && <IssuesChip summary={summary} verified={verified} onClick={openIssues} />}
          <div className={`${panel} text-xs`}>
            <button type="button" className="flex items-center gap-1.5 px-2.5 py-1.5 text-[var(--at-text)] hover:text-[var(--at-text-strong)]" aria-expanded={legend} onClick={() => setLegend(v => !v)}>
              {t('legend')} {legend ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
            {legend && <ul className="space-y-1 px-3 pb-2.5 text-[var(--at-muted)]" aria-label={t('legend')}>
              {roleOptions.map(r => <li key={r.value} className="flex items-center gap-2"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: theme.role[r.value as ComponentRole] }} />{r.label}</li>)}
              {hasLoops && <li>{t('loopLegend')}</li>}
              {hasLoops && <li className="flex items-center gap-2"><span className="inline-block w-5 border-t-2" style={{ borderColor: theme.cycle }} />{t('circular')}</li>}
              <li className="flex items-center gap-2"><span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: theme.edge }} />{t('upward')}</li>
              {heatBadges && heat && <>
                {HEAT_LEVELS.map(level => <li key={level} className="flex items-center gap-2"><HeatIcon level={level} light={themeName === 'light'} />{levelName(level)}</li>)}
                <li>{t('heatLegend', { days: heat.window.days })}</li>
              </>}
              {quietTag && !simple && <li>{t('quietTag', { tag: quietTag })}</li>}
              {changesOn && markKinds.map(kind => <li key={kind} className="flex items-center gap-2"><span className="rounded-full border px-1 font-mono at-caption font-bold" style={{ borderColor: EVOLUTION_MARK[kind].color, color: EVOLUTION_MARK[kind].color }}>{EVOLUTION_MARK[kind].label}</span>{EVOLUTION_MARK[kind].help}</li>)}
            </ul>}
          </div>
          {(canHeat || canChanges) && <div className={`${panel} flex max-w-xs flex-col text-xs`}>
            <Dropdown trigger={['click']} getPopupContainer={() => vp.container()} menu={{
              selectable: true, selectedKeys: [heatOn ? 'heat' : changesOn ? 'changes' : 'none'], onClick: ({ key }) => setMapLayer(key as typeof mapLayer),
              items: [
                { key: 'none', label: t('showNone') },
                ...(canHeat ? [{ key: 'heat', icon: <Flame size={12} aria-hidden style={{ color: HEAT_COLOR[themeName].hot }} />, label: <span title={t('heatTip', { days: heat?.window.days ?? 90 })}>{t('heat', { days: heat?.window.days ?? 90 })}  (H)</span> }] : []),
                ...(canChanges ? [{ key: 'changes', label: `${t('showChanges')}  (C)` }] : []),
              ],
            }}>
              <button type="button" aria-label={t('showOnMapIs', { what: heatOn ? t('heat', { days: heat?.window.days ?? 90 }) : changesOn ? t('showChanges') : t('showNone') })}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[var(--at-text)] hover:text-[var(--at-text-strong)]">
                {heatOn ? <Flame size={12} aria-hidden style={{ color: HEAT_COLOR[themeName].hot }} /> : <Eye size={12} aria-hidden />}
                {t('showOnMap')}: <span className="font-medium text-[var(--at-text-strong)]">{heatOn ? t('heat', { days: heat?.window.days ?? 90 }) : changesOn ? t('showChanges') : t('showNone')}</span>
                <ChevronDown size={12} aria-hidden />
              </button>
            </Dropdown>
            {heatOn && changes.status === 'loading' && <p role="status" className="px-2.5 pb-1.5 text-[var(--at-muted)]">{t('heatLoading')}</p>}
            {heatOn && changes.status === 'error' && <p role="alert" className="px-2.5 pb-1.5 text-[var(--at-muted)]">{t('heatFailed', { reason: changes.message })}{' '}
              <button type="button" className="text-[var(--at-link)] hover:text-[var(--at-link-hover)]" onClick={changes.retry}>{t('heatRetry')}</button></p>}
            {heatOn && changes.status === 'done' && changes.changes.unavailable && <p role="status" className="px-2.5 pb-1.5 leading-snug text-[var(--at-muted)]">{t(changes.changes.unavailable === 'git-failed' ? 'heatGitFailed' : 'heatNoClone')}</p>}
            {heatOn && heat && <p className="px-2.5 pb-1.5 leading-snug text-[var(--at-muted)]">{t('heatNote')}</p>}
          </div>}
          {dense && <div role="status" className={`${panel} flex max-w-xs items-start gap-2 px-2.5 py-1.5 text-xs leading-snug text-[var(--at-muted)]`}>
            <span className="min-w-0">{t(allEdges ? 'denseAll' : 'denseNote')}</span>
            <button type="button" aria-pressed={allEdges} onClick={() => setAllEdges(v => !v)} className="shrink-0 font-medium text-[var(--at-link)] hover:text-[var(--at-link-hover)]">{t(allEdges ? 'denseFade' : 'denseShowAll')}</button>
          </div>}
        </div>

        {rightButton && <div data-overlay className="absolute right-3 top-3 z-30 flex items-start gap-2">
          {/* With the details in a drawer, the selected component can still be asked about without opening it. */}
          {!focusMode && askHere && askFocus && <Button size="small" icon={<MessageCircleQuestionMark size={14} aria-hidden="true" />} onClick={() => askHere.ask(askFocus)}>{t('askAi')}</Button>}
          {!focusMode && <Button size="small" icon={<PanelRight size={14} />} onClick={() => setRight(true)}>{hasSelection ? t('details') : summary.count && !simple ? t('issuesCount', { n: summary.count }) : t('overview')}</Button>}
          {focusMode && <Button size="small" type="primary" icon={<Minimize size={14} />} onClick={exitFocus}>{t('exitFullScreen')}</Button>}
        </div>}

        {activePin && <div data-overlay className="absolute bottom-[4.5rem] left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)]/95 py-1 pl-3 pr-1 text-xs text-[var(--at-text)] shadow-[var(--at-shadow-overlay)] backdrop-blur">
          <span className="min-w-0 truncate">{t('showing', { title: activePin.title })}{activePin.suggested && !activePin.whole ? t('showingSuggested', { count: activePin.suggested.size }) : ''}</span>
          {activePin.suggested && <Button size="small" type="text" aria-pressed={activePin.whole} onClick={() => setPin({ ...activePin, whole: !activePin.whole })}>
            {activePin.whole ? t('showSuggested') : t('showWholeLoop', { count: activePin.edges.size })}</Button>}
          <Button size="small" type="text" onClick={clearSelection}>{t('clearHighlight')}</Button>
        </div>}

        {state.route && !highlight.primaryRoute &&<div data-overlay className="absolute left-1/2 top-3 z-10 -translate-x-1/2">
          <Alert type="warning" showIcon title={highlight.longerRoute ? t('longerPath', { n: ROUTE_MAX_HOPS }) : t('noPath')} />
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
          inspector={right} onInspector={() => setRight(!right)}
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
              ['T', t('toggleTheme')], ['W', t('showCounts')], ...(projectId && snapshotId ? [['H', t('toggleHeat')]] : []), ...(Object.keys(marks ?? {}).length ? [['C', t('toggleChanges')]] : []), ['?', t('thisHelp')],
            ].map(([k, v]) => <div key={k} className="contents"><dt className="font-mono text-xs text-[var(--at-link)]">{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Modal>
      </>} />

    {right && <aside aria-label={t('properties')} className={`${drawer} right-0 ${rightWidth} max-w-[85%] shrink-0 overflow-y-auto overflow-x-hidden border-l border-[var(--at-line)] bg-[var(--at-chrome)]`}>
      {overlay && <div className="sticky top-0 z-10 flex justify-end border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-2 py-1">
        <Button size="small" type="text" onClick={() => setRight(false)}>{t('close')}</Button>
      </div>}
      <div className="space-y-4 p-3">
        {hasSelection && <button type="button" onClick={clearSelection} className="flex items-center gap-1.5 text-xs text-[var(--at-link)] hover:text-[var(--at-link-hover)]">
          <ArrowLeft size={12} aria-hidden /> {simple ? t('overview') : summary.count ? t('overviewIssuesN', { n: summary.count }) : t('overviewIssues')}
        </button>}
        {/* Nothing selected: first what the map shows and how to read it, then the issues, the changes and the provenance, folded (UX-20261216-01). */}
        <Inspector view={view} scene={scene} drawn={shown} theme={theme} selectedNode={state.focus} selectedEdge={state.edge} highlight={selectionLight} onSelectNode={focusNode} onSelectEdge={selectEdge} onOpen={openDetail} sourceLink={sourceLink}
          commits={projectId && snapshotId ? { projectId, state: commitImpacts, onRetry: commitImpacts.retry } : undefined} />
        {!hasSelection && !simple && <IssuesPanel issues={issues} summary={summary} verified={verified} activeId={activePin?.id} inner={scene.mode !== 'components'} onShow={showIssue} onAction={onIssueAction} view={view} sourceLink={sourceLink}
          open={issuesOpen || !!activePin} onToggle={setIssuesOpen} />}
        {!hasSelection && lead}
        {selectedHeat && heat && <section aria-label={t('heatSection')}>
          <h3 className="mb-2 at-label uppercase text-[var(--at-muted)]">{t('heatSection')}</h3>
          <p className="flex items-center gap-2 text-xs text-[var(--at-text)]">
            <HeatIcon level={selectedHeat.level} light={themeName === 'light'} />
            <span><strong>{levelName(selectedHeat.level)}</strong> · {t('heatCount', { count: selectedHeat.commits, days: heat.window.days })}</span>
          </p>
          {selectedHeat.changedFiles > 0
            ? <p className="mt-1 text-xs text-[var(--at-muted)]">{t('heatChangedFiles', { changed: selectedHeat.changedFiles, files: selectedHeat.files })}</p>
            : <p className="mt-1 text-xs text-[var(--at-muted)]">{t('heatQuiet', { days: heat.window.days })}</p>}
          {selectedHeat.topFiles.length > 0 && <>
            <h4 className="mb-1 mt-2 at-caption text-[var(--at-muted)]">{t('heatTopFiles')}</h4>
            <ol className="space-y-1 text-xs">{selectedHeat.topFiles.map(f => <li key={f.file} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate"><SourcePath path={f.file} link={sourceLink} title={t('heatOpenSource')} /></span>
              <span className="shrink-0 font-mono text-[var(--at-muted)]">{f.commits}</span>
            </li>)}</ol>
          </>}
          {heat.truncated && <p className="mt-1 text-xs leading-snug text-[var(--at-muted)]">{t('heatTruncated')}</p>}
        </section>}
        {state.focus && marks?.[state.focus] && <p className="text-xs text-[var(--at-muted)]"><span className="mr-1.5 rounded-full border px-1.5 font-mono at-caption font-bold" style={{ borderColor: marks[state.focus].color, color: marks[state.focus].color }}>{marks[state.focus].label}</span>
          {EVOLUTION_MARK[marks[state.focus].kind].help}{marks[state.focus].from.length ? `: ${marks[state.focus].from.join(', ')}` : ''}.</p>}
        {history.length > 1 && <section aria-label={t('earlierNames')}>
          <h3 className="mb-2 at-label uppercase text-[var(--at-muted)]">{t('throughSnapshots')}</h3>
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
  </div></AskAiContext.Provider>;
}

/** The level of a component in the legend and the details: a flame as on the map, a plain dot for a stable one. */
function HeatIcon({ level, light }: { level: HotspotLevel; light: boolean }) {
  const color = HEAT_COLOR[light ? 'light' : 'dark'][level];
  if (level === 'stable') return <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;
  return <Flame aria-hidden size={level === 'hot' ? 14 : 11} className="shrink-0" style={{ color, fill: color, fillOpacity: 0.35 }} />;
}
