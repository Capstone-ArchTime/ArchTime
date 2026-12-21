// Where a reader is in a Feature Journey, and the places they left to follow another call. Everything the stage needs to
// show one place again is kept: the way (its edges), the step, whether the review of a function's calls is shown and
// with its list open, the steps that start a scene of their own, and the call last chosen. Going back restores the
// place exactly as it was, and says which control to give the focus back to (the call that was chosen there).

/** One place on a journey. */
export interface WalkPlace {
  /** The edges of the way, from the start. */
  path: string[];
  /** The step shown. */
  at: number;
  /** The review of a function's calls (after the last scene) is shown. */
  outline: boolean;
  /** Its list of calls is open. */
  list: boolean;
  /** Steps the reader chose: each starts a scene of its own. */
  breaks: number[];
  /** The edge followed by the last choice (the call being followed now). */
  chosen?: string;
}

/** A journey: the place shown, the places left (innermost last), whether the whole flow is drawn around it. */
export interface Walk extends WalkPlace {
  whole: boolean;
  back: (WalkPlace & { focus: string })[];
}

export const startWalk = (path: string[]): Walk => ({ path, at: 0, outline: false, list: false, breaks: [], whole: false, back: [] });

const placeOf = (w: Walk): WalkPlace => ({ path: w.path, at: w.at, outline: w.outline, list: w.list, breaks: w.breaks, chosen: w.chosen });

/**
 * Follow `edge`, a call of the box at step `from`, instead of the way's own: the way is cut after that box, the call is
 * added and shown, and the place left is kept to come back to (with the call as the control to focus there).
 */
export function branchWalk(w: Walk, edge: { id: string }, from: number): Walk {
  return {
    ...w,
    path: [...w.path.slice(0, from), edge.id], at: from + 1, outline: false, list: false,
    breaks: [...w.breaks.filter(b => b <= from), from + 1], chosen: edge.id,
    back: [...w.back, { ...placeOf(w), focus: edge.id }],
  };
}

/** Back to the place left last, as it was; `focus`: the control to give the focus to (the call chosen there). */
export function backWalk(w: Walk): { walk: Walk; focus?: string } {
  const prev = w.back[w.back.length - 1];
  if (!prev) return { walk: w };
  const { focus, ...place } = prev;
  return { walk: { ...w, ...place, back: w.back.slice(0, -1) }, focus };
}

/** Another step on the same way; the review and its list close unless asked for. */
export const stepWalk = (w: Walk, at: number, view: { outline?: boolean; list?: boolean } = {}): Walk =>
  ({ ...w, at, outline: !!view.outline, list: !!view.outline && !!view.list });
