// What the Hybrid journey shows beside the words it is given: a picture for each kind of step, the question the journey
// answers, and the few stops its answer names. All of it is read from the scenes of the flow; no step is added or left
// out of the journey itself.
import type { FlowNode } from '../../features/c4/flow.ts';
import type { Scene } from '../../features/c4/story.ts';
import { artOf, type ArtName } from '../assets/registry.ts';

const ROLE_ART: Record<Scene['role'], ArtName> = {
  screen: 'web-app', trigger: 'click', client: 'source-code', request: 'request', handler: 'intake', 'use-case': 'hub', callback: 'callback',
  service: 'gears', code: 'module', data: 'database', external: 'external-api', async: 'later', unresolved: 'unknown',
};
/** The picture of a scene, by what the analysis says it is. A page that asks as it opens is drawn so: nobody presses anything. */
export function sceneArt(scene: Pick<Scene, 'role'> & { steps: readonly { node: Pick<FlowNode, 'name'> }[] }, opens = false): ArtName {
  if (scene.role === 'trigger' && opens) return 'page-open';
  if (scene.role === 'external') return artOf({ kind: 'external', key: `ext:${scene.steps[0]?.node.name ?? ''}` });
  return ROLE_ART[scene.role];
}

/** Where a scene runs. What lies outside the system is said apart from the system's own data. */
export type Place = 'web' | 'server' | 'data' | 'outside';
export const placeOf = (s: Pick<Scene, 'lane' | 'role'>): Place => s.role === 'external' ? 'outside' : s.lane;
/** Consecutive scenes in one place, in order: where the journey is, at a glance. */
export function stretches(scenes: readonly Pick<Scene, 'index' | 'lane' | 'role'>[]): { place: Place; scenes: number[] }[] {
  const out: { place: Place; scenes: number[] }[] = [];
  for (const s of scenes) { const last = out.at(-1), place = placeOf(s); if (last?.place === place) last.scenes.push(s.index); else out.push({ place, scenes: [s.index] }); }
  return out;
}

export interface AnswerParts {
  /** The scenes the answer names, in the order of the way: how it starts, the request, where the work is done, how it ends. */
  stops: number[];
  /** What starts it (the page, the press); absent when the journey starts at the request. */
  start?: number;
  request?: number;
  /** How many scenes the server takes between the request and the end. */
  server: number;
  /** The last scene, when it is not already said by the others. */
  end?: number;
  /** Scenes the analysis is not sure of. */
  unsure: number;
}
/** The way in short. It only chooses among the scenes told before: the words stay those of the scenes. */
export function answerParts(scenes: readonly Pick<Scene, 'index' | 'role' | 'lane' | 'basis'>[]): AnswerParts {
  const find = (role: Scene['role']) => scenes.find(s => s.role === role)?.index;
  const start = find('trigger') ?? find('screen'), request = find('request'), last = scenes.at(-1);
  const end = last && last.index !== start && last.index !== request ? last.index : undefined;
  const work = scenes.filter(s => s.lane === 'server' && s.role !== 'request' && s.index !== end);
  // Where the work is done: a service when there is one, else the last code before the end.
  const main = (work.filter(s => s.role === 'service').at(-1) ?? work.at(-1))?.index;
  const stops = [...new Set([start, request, main, end].filter((i): i is number => i !== undefined))].sort((a, b) => a - b);
  return { stops, start, request, end, server: work.length, unsure: scenes.filter(s => s.basis !== 'FACT').length };
}

/** A headline inside a sentence: its first letter small, unless it is a name written with capitals inside. */
export const within = (text: string) => /^\p{Lu}\p{Ll}*\p{Lu}/u.test(text) ? text : text.charAt(0).toLocaleLowerCase() + text.slice(1);
