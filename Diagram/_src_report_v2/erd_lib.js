// Helpers for the D-36 ERDs: tables drawn as one HTML label, crow's-foot relationships routed by hand or through
// gutters, and a column layout for the physical pages.
const { esc } = require('./dio');

const FONT = 'fontFamily=Helvetica;';
const CARD = { '1': 'ERmandOne', '0..1': 'ERzeroToOne', '0..*': 'ERzeroToMany', '1..*': 'ERoneToMany', '*': 'ERmany' };

const ROW_H = 15, HEAD_H = 22;

function h(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/**
 * A table: rows [[key, field, type, note]] (type/note optional). cols > 1 lays the rows out side by side (wide hubs).
 * ref: a table of another figure, drawn dashed with its name only and the rows given.
 */
function table(p, name, rows, x, y, w, opt = {}) {
  const cols = opt.cols || 1;
  const per = Math.ceil(rows.length / cols);
  const fs = opt.fontSize || 10;
  const cell = (r) => {
    const [k = '', f = '', t = '', n = ''] = r || [];
    const kb = k ? `<b>${h(k)}</b>` : '';
    const fu = k === 'PK' ? `<u>${h(f)}</u>` : h(f);
    const parts = [`<td style="width:24px;padding:0 3px">${kb}</td>`, `<td style="padding:0 3px;white-space:nowrap">${fu}</td>`];
    if (opt.types !== false) parts.push(`<td style="padding:0 3px;color:#404040;white-space:nowrap">${h(t)}</td>`);
    if (opt.notes !== false) parts.push(`<td style="padding:0 3px;color:#595959;font-style:italic;white-space:nowrap">${h(n)}</td>`);
    return parts.join('');
  };
  let body = '';
  for (let i = 0; i < per; i++) {
    let tr = '';
    for (let c = 0; c < cols; c++) tr += cell(rows[c * per + i]) + (c < cols - 1 ? '<td style="width:14px"></td>' : '');
    body += `<tr style="height:${ROW_H}px;border-top:1px solid #D0D0D0">${tr}</tr>`;
  }
  const head = `<div style="background:${opt.ref ? '#FFFFFF' : '#D9D9D9'};text-align:center;font-weight:bold;font-size:${fs + 1}px;height:${HEAD_H - 1}px;line-height:${HEAD_H - 1}px;border-bottom:1px solid #000000">${h(name)}${opt.ref ? ' <span style="font-weight:normal;font-style:italic">(see ' + h(opt.ref) + ')</span>' : ''}</div>`;
  const html = `${head}<table style="width:100%;border-collapse:collapse;font-size:${fs}px;font-family:Helvetica">${body}</table>`;
  const hh = HEAD_H + per * ROW_H + 6;
  const style = `rounded=0;whiteSpace=wrap;html=1;overflow=fill;verticalAlign=top;align=left;spacing=0;fillColor=#FFFFFF;strokeColor=#000000;${FONT}${opt.ref ? 'dashed=1;' : ''}`;
  const id = p.vertex({ value: html, style, x, y, w, h: hh });
  return { id, x, y, w, h: hh, name };
}

/**
 * A conceptual entity box. big (18/12/2026, for slides and print): 14 px bold, and a box that is not a wide bar
 * grows by 10 wide and 6 high around the same centre, so relationships placed for the old size still meet it.
 */
function entity(p, name, x, y, w = 140, hh = 40, big = false) {
  if (big && w < 300) { x -= 5; w += 10; y -= 3; hh += 6; }
  const fs = big ? 14 : 11;
  const id = p.vertex({ value: name, style: `rounded=0;whiteSpace=wrap;html=1;fillColor=#F2F2F2;strokeColor=#000000;${FONT}fontSize=${fs};fontStyle=1;${big ? 'spacing=2;' : ''}`, x, y, w, h: hh });
  return { id, x, y, w, h: hh, name };
}

/** Width a table needs so that no cell wraps (Helvetica 10 px). */
function tableWidth(rows) {
  let f = 0, t = 0, n = 0;
  for (const [, a = '', b = '', c = ''] of rows) { f = Math.max(f, a.length); t = Math.max(t, b.length); n = Math.max(n, c.length); }
  return Math.round(64 + 5.9 * f + 5.7 * t + 5.5 * n);
}

const clamp = (v) => Math.max(0.02, Math.min(0.98, v));

/**
 * A relationship A —— B with cardinalities [atA, atB] ('1', '0..1', '0..*', '1..*').
 * o.x: vertical at x (A above or below B); o.xa/o.xb: different x at A and B (an elbow is added);
 * o.y: horizontal at y; o.exit/o.entry: [fx, fy] constraints; o.points: waypoints; o.fontSize: label size (default 10).
 */
function rel(p, A, B, card, label = '', o = {}) {
  let s = `edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;strokeColor=#000000;${FONT}fontSize=${o.fontSize || 10};labelBackgroundColor=#FFFFFF;startArrow=${CARD[card[0]]};endArrow=${CARD[card[1]]};startFill=0;endFill=0;startSize=11;endSize=11;`;
  if (o.dashed) s += 'dashed=1;';
  let ex, ey, nx, ny;
  if (o.x !== undefined || o.xa !== undefined) {
    const xa = o.xa !== undefined ? o.xa : o.x, xb = o.xb !== undefined ? o.xb : o.x;
    const below = B.y > A.y;
    ex = (xa - A.x) / A.w; ey = below ? 1 : 0; nx = (xb - B.x) / B.w; ny = below ? 0 : 1;
  } else if (o.y !== undefined || o.ya !== undefined) {
    const ya = o.ya !== undefined ? o.ya : o.y, yb = o.yb !== undefined ? o.yb : o.y;
    const right = B.x > A.x;
    ex = right ? 1 : 0; ey = (ya - A.y) / A.h; nx = right ? 0 : 1; ny = (yb - B.y) / B.h;
  }
  if (o.exit) [ex, ey] = o.exit;
  if (o.entry) [nx, ny] = o.entry;
  if (ex !== undefined) s += `exitX=${clamp01(ex)};exitY=${clamp01(ey)};exitPerimeter=0;`;
  if (nx !== undefined) s += `entryX=${clamp01(nx)};entryY=${clamp01(ny)};entryPerimeter=0;`;
  return p.edge({ source: A.id, target: B.id, value: label, style: s, points: o.points || [] });
}
const clamp01 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;

/**
 * Column layout for a physical page. cols: { L: [...], C: [...], R: [...] } of { name, rows, w, ref }; tables are
 * stacked with `gap`; columns are `colGap` apart (the gutters carry the relationship lines).
 * rels: [child, parent, [atChild, atParent], label] — a child in a side column meets a parent in the centre column
 * through the gutter between them; two tables of one column must be next to each other (straight vertical line).
 */
function columns(p, spec) {
  const gap = spec.gap || 46, colGap = spec.colGap || 150;
  const need = (side) => Math.max(220, ...(spec.cols[side] || []).filter((t) => t.rows && !t.ref).map((t) => tableWidth(t.rows)));
  const W = { L: spec.wL || need('L'), C: spec.wC || need('C'), R: spec.wR || need('R') };
  const X = { L: 0, C: W.L + colGap, R: W.L + colGap + W.C + colGap };
  const T = {}, where = {};
  for (const side of ['L', 'C', 'R']) {
    let y = (spec.top && spec.top[side]) || 0;
    for (const t of spec.cols[side] || []) {
      if (t.space) { y += t.space; continue; }
      const tb = table(p, t.name, t.rows, X[side], y, t.w || W[side], { ref: t.ref });
      T[t.name] = tb; where[t.name] = side;
      y += tb.h + gap;
    }
  }
  // Entries on a centre table are spread along its side, in the order of their children's height.
  const lanes = { L: 0, R: 0 };
  const entries = {};
  const sideRels = spec.rels.filter(([c, q]) => where[c] !== where[q]);
  for (const r of sideRels) {
    const [c, q] = r; const s = where[c] === 'C' ? where[q] : where[c];
    const hub = where[c] === 'C' ? c : q;
    (entries[hub + s] = entries[hub + s] || []).push(r);
  }
  const spot = new Map();
  for (const [k, list] of Object.entries(entries)) {
    const hubName = list[0][0] in T && where[list[0][0]] === 'C' ? list[0][0] : list[0][1];
    list.sort((a, b) => {
      const oa = where[a[0]] === 'C' ? a[1] : a[0], ob = where[b[0]] === 'C' ? b[1] : b[0];
      return T[oa].y + T[oa].h / 2 - (T[ob].y + T[ob].h / 2);
    });
    const hub = T[hubName];
    list.forEach((r, i) => spot.set(r, hub.y + hub.h * (0.12 + 0.76 * (list.length === 1 ? 0.5 : i / (list.length - 1)))));
  }
  const laneOf = new Map();
  for (const sd of ['L', 'R']) {
    const rs = sideRels.filter(([c, q]) => (where[c] === 'C' ? where[q] : where[c]) === sd).map((r) => {
      const [c, q, , , o = {}] = r; const sideT = where[c] === 'C' ? T[q] : T[c];
      const ys = sideT.y + Math.min(sideT.h - 10, HEAD_H + ROW_H * (o.row !== undefined ? o.row + 0.5 : 1.5));
      return { r, ys, yh: spot.get(r) };
    });
    const down = rs.filter((a) => a.yh <= a.ys).sort((a, b) => a.ys - b.ys);
    const up = rs.filter((a) => a.yh > a.ys).sort((a, b) => b.ys - a.ys);
    [...down, ...up].forEach((a, i) => laneOf.set(a.r, i));
  }
  for (const r of spec.rels) {
    const [c, q, card, label, o = {}] = r;
    const A = T[c], B = T[q];
    if (!A || !B) throw new Error('rel: ' + c + ' / ' + q);
    if (where[c] === where[q]) {
      const x = A.x + A.w * (o.fx !== undefined ? o.fx : 0.5);
      rel(p, A, B, card, label, { x });
      continue;
    }
    const sideName = where[c] === 'C' ? where[q] : where[c];
    const sideT = where[c] === 'C' ? B : A, hubT = where[c] === 'C' ? A : B;
    const ySide = sideT.y + Math.min(sideT.h - 10, HEAD_H + ROW_H * (o.row !== undefined ? o.row + 0.5 : 1.5));
    const yHub = spot.get(r);
    const lane = laneOf.get(r);
    const l0 = spec.lane0 || 18; // distance of the first lane from the side column (beyond the crow's feet if larger)
    const gx = sideName === 'L' ? X.L + W.L + l0 + 12 * lane : X.R - l0 - 12 * lane;
    const pts = [[gx, sideT === A ? ySide : yHub], [gx, sideT === A ? yHub : ySide]];
    const oo = sideT === A
      ? { exit: [sideName === 'L' ? 1 : 0, (ySide - A.y) / A.h], entry: [sideName === 'L' ? 0 : 1, (yHub - B.y) / B.h], points: pts }
      : { exit: [sideName === 'L' ? 0 : 1, (yHub - A.y) / A.h], entry: [sideName === 'L' ? 1 : 0, (ySide - B.y) / B.h], points: pts };
    rel(p, A, B, card, o.label ? label : '', oo);
  }
  const width = X.R + W.R;
  let height = 0;
  for (const t of Object.values(T)) height = Math.max(height, t.y + t.h);
  return { T, width, height };
}

module.exports = { table, entity, rel, columns, tableWidth, ROW_H, HEAD_H };
