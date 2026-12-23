// The preview's address: /preview/hybrid/:projectId/:screen?at=&a=&b=&level=&view=&mode=. The snapshot, the two commits
// compared, the level and the mode all live there, so Back, reload and a shared link give the same drawing.
import { useCallback, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

export type Screen = 'overview' | 'start' | 'time';
export interface Place { at?: string; a?: string; b?: string; level?: string; /** Not said: laid over in the simple view, side by side in the expert one. */ view?: 'overlay' | 'side'; mode?: 'expert'; sel?: string }
const KEYS = ['at', 'a', 'b', 'level', 'view', 'mode', 'sel'] as const;
export const hybridHref = (projectId: string, screen: Screen, place: Place = {}) => {
  const q = new URLSearchParams();
  for (const k of KEYS) if (place[k] !== undefined) q.set(k, place[k]!);
  const text = q.toString();
  return `/preview/hybrid/${encodeURIComponent(projectId)}/${screen}${text ? `?${text}` : ''}`;
};

export function usePlace() {
  const { projectId = '', screen: raw } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const screen: Screen = raw === 'start' || raw === 'time' ? raw : 'overview';
  const place = useMemo<Place>(() => {
    const p: Record<string, string> = {};
    for (const k of KEYS) { const v = search.get(k); if (v !== null) p[k] = v; }
    return { ...p, view: p.view === 'overlay' || p.view === 'side' ? p.view : undefined, mode: p.mode === 'expert' ? 'expert' : undefined };
  }, [search]);
  /** Moves within or between screens. `quiet` replaces the history entry (playing, dragging). */
  const go = useCallback((patch: Place, to: { screen?: Screen; quiet?: boolean } = {}) =>
    void navigate(hybridHref(projectId, to.screen ?? screen, { ...place, ...patch }), { replace: !!to.quiet }), [navigate, projectId, screen, place]);
  return { projectId, screen, place, go };
}
