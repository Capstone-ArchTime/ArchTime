import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSpot } from '../src/features/clear-spot.ts';

const view = { width: 1280, height: 720 }, size = { width: 120, height: 44 }, corner = { right: 20, bottom: 20 };
const at = (...taken) => clearSpot(view, size, corner, taken);
const free = (spot, box) => {
  const right = view.width - spot.right, bottom = view.height - spot.bottom;
  return right <= box.left || right - size.width >= box.right || bottom <= box.top || bottom - size.height >= box.bottom;
};
const panel = { left: 956, top: 216, right: 1268, bottom: 660 }, bar = { left: 293, top: 630, right: 1243, bottom: 690 };

test('the mentor button stays in its corner while nothing is there', () => {
  assert.deepEqual(at(), corner);
  assert.deepEqual(at({ left: 0, top: 0, right: 300, bottom: 700 }), corner);
  assert.deepEqual(at({ left: 1200, top: 700, right: 1200, bottom: 700 }), corner, 'something hidden takes no room');
});
test('it stands beside a panel, above a bar, and clear of both', () => {
  const side = at(panel), over = at(bar), both = at(bar, panel);
  assert.equal(side.bottom, corner.bottom);
  assert.ok(free(side, panel) && side.right > corner.right);
  assert.equal(over.right, corner.right);
  assert.ok(free(over, bar) && over.bottom > corner.bottom);
  assert.ok(free(both, bar) && free(both, panel));
});
test('with no room left it goes back to its corner', () => {
  assert.deepEqual(at({ left: 0, top: 0, right: 1280, bottom: 720 }), corner);
});
