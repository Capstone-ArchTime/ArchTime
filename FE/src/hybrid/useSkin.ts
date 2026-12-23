import { useSyncExternalStore } from 'react';
import { onStartLook } from '../features/start-look';
import { loadSkin } from './load';
import { lookNow } from './look';

type Skin = typeof import('./skin');
let skin: Skin | undefined, asked: Promise<void> | undefined;
const heard = new Set<() => void>();
const tell = () => heard.forEach(f => f());

/** Fetches the new look for the whole app, for whoever has it. Without it (an old build, a failed file) the pages wear Ember. */
export function prepareSkin(): Promise<void> {
  if (!loadSkin || lookNow() !== 'new') return Promise.resolve();
  return asked ??= loadSkin().then(mod => { mod.install(); skin = mod; tell(); }, () => { asked = undefined; });
}
if (loadSkin) onStartLook(() => { void prepareSkin(); tell(); });

/** The new look, while the person has it and it is here. */
export const useSkin = (): Skin | undefined => useSyncExternalStore(f => { heard.add(f); return () => { heard.delete(f); }; }, () => (skin && lookNow() === 'new' ? skin : undefined), () => undefined);
