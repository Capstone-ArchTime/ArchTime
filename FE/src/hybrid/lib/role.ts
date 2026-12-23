// What a part of an application mostly does, in one word and one picture, from the signals the analysis counted in its
// files (see features/c4/responsibility). It is an inference: a part has files of several kinds, and the word says the
// one that sets it apart. A part with no signal says so instead of getting a picture that claims something.
import type { Responsibility } from '../../features/c4/responsibility.ts';
import type { ArtName } from '../assets/registry.ts';

export type PartRole = 'screens' | 'actions' | 'entry' | 'data' | 'outside' | 'logic' | 'code' | 'unknown';
export const ROLE_ART: Record<PartRole, ArtName> = { screens: 'page-open', actions: 'click', entry: 'intake', data: 'database', outside: 'external-api', logic: 'gears', code: 'source-code', unknown: 'component' };

/** Of a part, the words that set it apart from the others with the same role: in the names of three of its files' classes, functions or addresses at least, not in its own name, and not as common in the others. */
export function wordsApart(parts: readonly { id: string; name: string; profile?: Pick<Responsibility, 'topics' | 'signals'> }[], limit = 2): Map<string, string[]> {
  const often = (p: (typeof parts)[number]) => (p.profile?.topics ?? []).filter(t => new Set(p.profile!.signals.filter(s => s.name.toLowerCase().includes(t)).map(s => s.name)).size >= 3);
  const of = new Map(parts.map(p => [p.id, often(p)]));
  return new Map(parts.map(p => [p.id, of.get(p.id)!.filter(t => !p.name.toLowerCase().includes(t) && !parts.some(o => o !== p && of.get(o.id)!.includes(t))).slice(0, limit)]));
}

export function roleOf(p: Pick<Responsibility, 'basis' | 'totals'> | undefined): PartRole {
  if (!p || p.basis === 'UNKNOWN') return 'unknown';
  const n = (k: keyof Responsibility['totals']) => p.totals[k] ?? 0;
  if (n('screen') >= 3 || (n('screen') && !n('action'))) return 'screens';
  if (n('action')) return 'actions';
  if (n('route')) return 'entry';
  if (n('repository')) return 'data';
  const work = Math.max(n('useCase'), n('service'), n('handler'));
  if (n('integration') > work) return 'outside';
  if (work) return 'logic';
  if (n('read') + n('write') > n('symbol')) return 'data';
  return n('symbol') || n('operation') || n('client') ? 'code' : 'unknown';
}
