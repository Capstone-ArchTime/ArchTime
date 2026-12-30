// Where the floating AI Mentor button stands: in its corner, unless a panel or a row of buttons is there already.

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Spot { right: number; bottom: number }

const GAP = 12;

/**
 * The offsets from the right and bottom edges of the window at which a button of `size` covers none of `taken`: above what
 * spans most of the window, to the left of what does not. In its corner when there is no such place.
 */
export function clearSpot(view: { width: number; height: number }, size: { width: number; height: number }, corner: Spot, taken: Box[]): Spot {
  let spot = corner;
  for (let turn = 0; turn <= taken.length; turn++) {
    const right = view.width - spot.right, bottom = view.height - spot.bottom, left = right - size.width, top = bottom - size.height;
    if (left < 0 || top < 0) return corner;
    const under = taken.find(b => b.right > b.left && b.bottom > b.top && b.left < right && b.right > left && b.top < bottom && b.bottom > top);
    if (!under) return spot;
    spot = under.right - under.left > view.width / 2
      ? { right: spot.right, bottom: view.height - under.top + GAP }
      : { right: view.width - under.left + GAP, bottom: spot.bottom };
  }
  return corner;
}
