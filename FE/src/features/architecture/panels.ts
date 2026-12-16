// Which parts of the Architecture Map workspace are on screen: the side panel (overview, issues and properties), the
// in-page "full screen" (focus) mode and the browser's own full screen. Pure, so the rules can be tested without a browser.
// There is no left panel: its list of boxes repeated the tiers of the diagram and the toolbar's Find, and its snapshot
// list repeated the picker in the page header.

/** Below this width the side panel would squeeze the artboard, so it becomes a drawer over it, closed by default. */
export const DRAWER_BELOW = 1100;
/** From this width the side panel is drawn wider. */
export const ROOMY_FROM = 1600;

export type PanelLayout = 'drawer' | 'compact' | 'roomy';
/** A person's choice; absent follows the layout's default (open beside the artboard). */
export interface PanelChoice { right?: boolean }
export interface PanelInput {
  width: number;
  /** In-page full screen: the artboard and its toolbar only. */
  focus: boolean;
  /** Remembered between visits; only changed while the panel sits beside the artboard. */
  saved: PanelChoice;
  /** The panel opened over the artboard (narrow screens, full screen); never remembered. */
  drawers: PanelChoice;
}
export interface PanelView {
  layout: PanelLayout;
  right: boolean;
  /** The panel is drawn over the artboard instead of beside it. */
  overlay: boolean;
}

export const panelLayout = (width: number): PanelLayout => (width < DRAWER_BELOW ? 'drawer' : width < ROOMY_FROM ? 'compact' : 'roomy');

export function resolvePanels({ width, focus, saved, drawers }: PanelInput): PanelView {
  const layout = panelLayout(width);
  if (focus || layout === 'drawer') return { layout, overlay: true, right: drawers.right === true };
  return { layout, overlay: false, right: saved.right ?? true };
}

/** Opens or closes the panel. Beside the artboard the choice is remembered; over it, it is not. */
export function setPanel(input: PanelInput, open: boolean): Pick<PanelInput, 'saved' | 'drawers'> {
  if (resolvePanels(input).overlay) return { saved: input.saved, drawers: { right: open } };
  return { saved: { right: open }, drawers: input.drawers };
}

/** Ctrl + \ : hides the panel when it is open, shows it when it is not. */
export function togglePanels(input: PanelInput): Pick<PanelInput, 'saved' | 'drawers'> {
  return setPanel(input, !resolvePanels(input).right);
}

// ---- remembered choice ----

export const PANEL_KEY = 'archtime.architecture.panels';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** localStorage can be missing or throw (private windows, blocked site data); the page must work without it. */
function browserStorage(): Store | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function parsePanelChoice(raw: string | null | undefined): PanelChoice {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    // A `left` remembered from before the left panel was removed is dropped.
    const { right } = value as Record<string, unknown>;
    return typeof right === 'boolean' ? { right } : {};
  } catch { return {}; }
}

export function loadPanelChoice(storage: Store | null = browserStorage()): PanelChoice {
  try { return parsePanelChoice(storage?.getItem(PANEL_KEY)); } catch { return {}; }
}

/** Returns whether it was stored; the caller does not need to care. */
export function savePanelChoice(choice: PanelChoice, storage: Store | null = browserStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(PANEL_KEY, JSON.stringify(choice.right === undefined ? {} : { right: choice.right }));
    return true;
  } catch { return false; }
}

// ---- full screen ----

export interface FocusSync { focus: boolean; /** The in-page mode was entered together with the browser's full screen. */ withBrowser: boolean }

/**
 * Keeps the in-page mode and the browser's full screen in step: entering browser full screen turns the mode on, and
 * leaving it (Esc) turns it off again, but only when the browser's full screen was part of it. The mode started without
 * the browser's (refused or unsupported) stays on until the person leaves it.
 */
export function syncFullscreen(state: FocusSync, browserFullscreen: boolean): FocusSync {
  if (browserFullscreen) return { focus: true, withBrowser: true };
  if (state.withBrowser) return { focus: false, withBrowser: false };
  return state;
}

// ---- keys ----

export interface KeyLike { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }
const plain = (e: KeyLike) => !e.ctrlKey && !e.metaKey && !e.altKey;
/** Shift + F: full screen. (Plain F zooms to the selection, in the diagram.) */
export const isFocusKey = (e: KeyLike) => plain(e) && e.shiftKey === true && e.key.toLowerCase() === 'f';
export const isFrameKey = (e: KeyLike) => plain(e) && !e.shiftKey && e.key.toLowerCase() === 'f';

/** Menus, pickers and dialogs that close themselves on Esc; the press belongs to them, not to the viewer. */
export const OPEN_LAYER_SELECTOR = '.ant-dropdown, .ant-select-dropdown, .ant-popover, .ant-modal-wrap';
interface Rendered { getClientRects(): { length: number } }
/** True when Esc should be left alone: someone already handled it, or one of the layers above is on screen (hidden ones stay in the DOM with no box). */
export function escapeTaken(event: { defaultPrevented: boolean }, doc: { querySelectorAll(selector: string): Iterable<Rendered> }): boolean {
  if (event.defaultPrevented) return true;
  for (const el of doc.querySelectorAll(OPEN_LAYER_SELECTOR)) if (el.getClientRects().length > 0) return true;
  return false;
}

export type EscapeAction ='clear-selection' | 'close-detail' | 'exit-focus' | 'none';
/** What Esc does, one layer per press: the selection first, then the inner view, then full screen. */
export function escapeAction(s: { selection: boolean; detail: boolean; focus: boolean }): EscapeAction {
  if (s.selection) return 'clear-selection';
  if (s.detail) return 'close-detail';
  return s.focus ? 'exit-focus' : 'none';
}
