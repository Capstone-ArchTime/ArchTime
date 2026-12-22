// How much of the architecture pages a person sees: "simple" keeps the essentials (the drawing, its names and the
// questions to ask), "expert" adds every analyst detail (provenance tags, tiers, loop groups, coverage, issues, the
// analysis switches). The choice is saved to the account (PATCH /auth/me { viewMode }); until it is made, someone who
// only reads a workspace gets the simple pages and its project managers the expert ones.

import { createContext, useContext } from 'react';

export type ViewMode = 'simple' | 'expert';
export const VIEW_MODES: readonly ViewMode[] = ['simple', 'expert'];

export const isViewMode = (value: unknown): value is ViewMode => value === 'simple' || value === 'expert';

/**
 * The mode to show: the account's choice, else by the role in the workspace. While the role is not known yet (or could
 * not be read) the page starts simple, the quieter of the two.
 */
export function resolveViewMode(saved: unknown, access: 'maintainer' | 'reader' | 'unknown' | 'failed'): ViewMode {
  if (isViewMode(saved)) return saved;
  return access === 'maintainer' ? 'expert' : 'simple';
}

/** The mode of the page around a component; expert outside a workspace, where nothing chose. */
export const ViewModeContext = createContext<ViewMode>('expert');
export const useViewMode = () => useContext(ViewModeContext);
/** True on the simple pages: the analyst detail stays out of sight. */
export const useSimple = () => useContext(ViewModeContext) === 'simple';
/** Changes the mode from inside a page ("Technical details"); absent where the page offers no choice. */
export const ViewModeChooseContext = createContext<((mode: ViewMode) => void) | undefined>(undefined);
export const useChooseViewMode = () => useContext(ViewModeChooseContext);
