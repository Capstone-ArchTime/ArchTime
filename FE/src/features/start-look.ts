// Which "Start here" a person sees while the new one is on trial. The build decides whether the new page exists at all
// (hybrid/load.ts) and which one opens first; the person's own choice, kept in this browser, comes before that.
export type StartLook = 'new' | 'old';
const KEY = 'archtime.start-look';

export const resolveStartLook = (o: { built: boolean; byDefault: boolean; saved: unknown }): StartLook =>
  !o.built ? 'old' : o.saved === 'new' || o.saved === 'old' ? o.saved : o.byDefault ? 'new' : 'old';

export const readStartLook = (): unknown => { try { return globalThis.localStorage?.getItem(KEY); } catch { return null; } };
const heard = new Set<() => void>();
export const saveStartLook = (look: StartLook): void => { try { globalThis.localStorage?.setItem(KEY, look); } catch { /* chosen for this visit only */ } heard.forEach(f => f()); };
/** Told when the choice changes on this page. */
export const onStartLook = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
