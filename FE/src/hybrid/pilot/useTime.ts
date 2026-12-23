import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import type { Step } from '@/features/c4/timeline';
import type { ComponentView, ContainerView } from '@/features/c4/types';
import { asksOf, read, type Answer } from '../data/useAnswer';
import { countsOf, verdictOf, type Counts } from '../lib/changes';
import { playStops } from '../lib/line';
import { beside, missedBetween, placeOf, type Beside } from '../lib/moment';
import { useLine } from './useLine';

type View = ContainerView | ComponentView;
/** What is drawn: one answer for the applications and, inside one, its parts. */
export interface Shown { snapshotId?: string; root: ContainerView; raw: View }
/** A replay stops at no more moments than this; a longer line is shortened to those that changed the most (playStops), and the strip says so. */
export const STOPS = 40;
/** How long one moment of a replay stays, and how long a key may repeat before the moment it reached is opened. */
const STAY = 1500, REST = 180;

/**
 * Time on the architecture map: the line of analysed commits, the moment looked at (named by the address, nothing else
 * holds it), what changed since the one before it, and the replay.
 */
export function useTime({ projectId, source, round, level, snap, asked, moved, shown, waiting, onMove, onLay, onStart, onHold }: {
  projectId: string; source: ArchitectureC4DataSource; round: number; /** The application looked into, or none. */ level: string;
  /** The snapshot the address asks for, else the one the server gave. */ snap?: string; asked?: string;
  /** Whether the reader went through time to be here: only then is anything compared. */ moved: boolean;
  shown?: Shown; waiting: boolean;
  onMove: (snapshotId: string, how: { quiet: boolean }) => void;
  /** Gives the parts of a moment their places before the replay starts, so that nothing moves in it. */ onLay: (view: View) => void;
  /** The replay is about to start: all of it fits the page once, and stays. */ onStart: () => void;
  /** A replay goes through moments the rest of the page need not read. */ onHold?: (on: boolean) => void;
}) {
  const read_ = useLine(projectId, round, true), line = useMemo(() => (read_.status === 'ready' ? read_.line : []), [read_]);
  const points = read_.status === 'ready' ? read_.points : undefined;
  const { at, near, point } = useMemo(() => placeOf(line, points ?? [], snap), [line, points, snap]);
  const n = line.length;

  // ---- moving ----
  const [want, setWant] = useState<{ i: number; from: string | undefined }>(), rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  if (want && want.from !== asked) setWant(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);
  const [playing, setPlaying] = useState<{ stops: number[]; of: number }>(), [ahead, setAhead] = useState<{ n: number; total: number }>(), turn = useRef(0);
  const stop = useCallback(() => { turn.current++; setAhead(undefined); setPlaying(undefined); }, []);
  /** To a moment, once the keys rest. */
  const move = (i: number) => {
    if (!line[i] || i === (want?.i ?? at)) return;
    stop(); clearTimeout(rest.current); setWant({ i, from: asked });
    rest.current = setTimeout(() => onMove(line[i].id, { quiet: false }), REST);
  };

  // ---- what changed since the moment before ----
  const one = useCallback(async (step: Step, live: () => boolean): Promise<{ root: ContainerView; raw: View } | undefined> => {
    const asks = asksOf(source, projectId, step.id, round), top: Answer<ContainerView> = await read(asks.system);
    if (!live() || top.status !== 'ready') return undefined;
    if (!level) return { root: top.data, raw: top.data };
    if (!top.data.elements.some(e => e.id === level)) return undefined;
    const parts = await read(asks.parts(top.data, level));
    return live() && parts.status === 'ready' ? { root: top.data, raw: parts.data } : undefined;
  }, [source, projectId, round, level]);
  const here = playing ? playing.stops.indexOf(at) : -1, prev = playing ? line[playing.stops[here - 1]] : at > 0 ? line[at - 1] : undefined;
  const key = moved && shown && !waiting && at >= 0 && shown.snapshotId === line[at].id ? `${prev?.id ?? ''}|${line[at].id}|${level}|${round}` : '';
  const [since, setSince] = useState<{ key: string; value: Beside | { status: 'none' } }>();
  useEffect(() => {
    if (!key || !prev || !shown) return;
    let live = true;
    void one(prev, () => live).then(v => { if (live) setSince({ key, value: v ? beside(v.raw, shown.raw) : { status: 'none' } }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names both moments and the level
  }, [key]);
  const told = since?.key === key && key ? since.value : undefined, pair = told?.status === 'ok' ? told.pair : undefined;
  const counts = useMemo<Counts | undefined>(() => (pair ? countsOf(pair) : undefined), [pair]);

  // The applications stayed as they were: whether one of them changed inside is looked for once the reader rests here.
  const [within, setWithin] = useState<{ key: string; id: string; name: string; counts: Counts }>();
  const same = !level && !playing && !!counts && verdictOf(counts) !== 'structure';
  useEffect(() => {
    if (!same || !prev || !shown) return;
    let live = true;
    const t = setTimeout(() => void (async () => {
      const now = asksOf(source, projectId, shown.snapshotId, round), was = asksOf(source, projectId, prev.id, round), top = await read(was.system);
      if (!live || top.status !== 'ready') return;
      for (const e of shown.root.elements.filter(e => e.drillable && top.data.elements.some(x => x.id === e.id)).slice(0, 3)) {
        const [a, b] = await Promise.all([read(was.parts(top.data, e.id)), read(now.parts(shown.root, e.id))]);
        if (!live) return;
        const x = a.status === 'ready' && b.status === 'ready' ? beside(a.data, b.data) : undefined, c = x?.status === 'ok' ? countsOf(x.pair) : undefined;
        if (c && verdictOf(c) === 'structure') { setWithin({ key, id: e.id, name: e.name, counts: c }); return; }
      }
    })(), 600);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names both moments
  }, [same, key]);

  // ---- the replay ----
  // All of it is read and arranged first, four at a time: a part that comes and goes in the middle has its room from the start.
  const play = async () => {
    if (n < 2) return;
    const mine = ++turn.current, live = () => mine === turn.current, from = at < 0 || at >= n - 1 ? 0 : at;
    clearTimeout(rest.current); setWant(undefined);
    const way = [from, ...playStops(line, from, n - 1, STOPS)], good = new Set<number>(), queue = [...way]; let done = 0;
    setAhead({ n: 0, total: way.length });
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let i = queue.shift(); i !== undefined && live(); i = queue.shift()) { const v = await one(line[i], live); if (!live()) return; if (v) { good.add(i); onLay(v.raw); } setAhead({ n: ++done, total: way.length }); }
    }));
    if (!live()) return;
    // A moment that cannot be read, or that does not have this application yet, is stepped over; the strip says how many are shown.
    const stops = way.filter(i => good.has(i));
    setAhead(undefined);
    if (stops.length < 2) return;
    onStart(); setPlaying({ stops, of: n - from });
    onMove(line[stops[0]].id, { quiet: stops[0] === at });
  };
  const ready = !waiting && !!shown && at >= 0 && shown.snapshotId === line[at].id;
  useEffect(() => {
    if (!playing) return;
    if (here < 0) { if (ready) { const t = setTimeout(stop, REST); return () => clearTimeout(t); } return; }
    if (!ready) return;
    const t = setTimeout(() => (here >= playing.stops.length - 1 ? stop() : onMove(line[playing.stops[here + 1]].id, { quiet: true })), STAY);
    return () => clearTimeout(t);
  }, [playing, here, ready, line, onMove, stop]);
  // Another level, another round, or leaving: what was prepared was for the drawing before.
  useEffect(() => stop, [stop, level, round, projectId]);
  const held = !!playing;
  useEffect(() => { onHold?.(held); return () => onHold?.(false); }, [held, onHold]);

  return {
    status: read_.status, retry: read_.retry, line, n, at, near, point, /** What the handle shows: where the keys got to. */ aim: want?.i ?? at, /** The moment drawn is the one the handle shows: what is said of it holds. */ settled: (want?.i ?? at) === at, move, play, stop, playing, turnOf: here, ahead,
    prev, told, pair, counts, comparing: !!key && !!prev && !told, first: moved && at === 0, within: within?.key === key ? within : undefined, missed: missedBetween(prev, line[at]),
  };
}
export type Time = ReturnType<typeof useTime>;
