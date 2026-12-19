// Minimal draw.io (mxGraph) writer used to produce the D-xx diagrams.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#xa;');

const FONT = 'fontFamily=Helvetica;';
const S = {
  action: `rounded=1;arcSize=20;whiteSpace=wrap;html=1;fillColor=#F2F2F2;strokeColor=#000000;${FONT}fontSize=11;`,
  decision: `rhombus;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;${FONT}fontSize=10;`,
  merge: `rhombus;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;`,
  start: 'ellipse;shape=startState;html=1;fillColor=#000000;strokeColor=#000000;',
  end: 'ellipse;shape=endState;html=1;fillColor=#000000;strokeColor=#000000;',
  text: `text;html=1;align=center;verticalAlign=middle;whiteSpace=wrap;${FONT}fontSize=11;`,
  note: `shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;strokeColor=#000000;${FONT}fontSize=10;`,
  flow: `edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;endFill=1;strokeColor=#000000;${FONT}fontSize=10;labelBackgroundColor=#FFFFFF;`,
  line: `endArrow=block;endFill=1;endSize=8;html=1;strokeWidth=1.2;strokeColor=#000000;`,
};

class Page {
  constructor(name) { this.name = name; this.cells = []; this.n = 2; }
  nid(p = 'c') { return p + this.n++; }
  vertex({ id, value = '', style, x, y, w, h, parent = '1' }) {
    id = id || this.nid();
    this.cells.push(`<mxCell id="${id}" value="${esc(value)}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" as="geometry"/></mxCell>`);
    return id;
  }
  /** Centered vertex helper. */
  at(style, value, cx, cy, w, h, id) { return this.vertex({ id, value, style, x: cx - w / 2, y: cy - h / 2, w, h }); }
  edge({ id, value = '', style = S.flow, source, target, points = [], sp, tp, parent = '1' }) {
    id = id || this.nid('e');
    const st = source ? ` source="${source}"` : '';
    const tt = target ? ` target="${target}"` : '';
    const pts = points.length ? `<Array as="points">${points.map(([x, y]) => `<mxPoint x="${r(x)}" y="${r(y)}"/>`).join('')}</Array>` : '';
    const spx = sp ? `<mxPoint x="${r(sp[0])}" y="${r(sp[1])}" as="sourcePoint"/>` : '';
    const tpx = tp ? `<mxPoint x="${r(tp[0])}" y="${r(tp[1])}" as="targetPoint"/>` : '';
    this.cells.push(`<mxCell id="${id}" value="${esc(value)}" style="${style}" edge="1" parent="${parent}"${st}${tt}><mxGeometry relative="1" as="geometry">${spx}${tpx}${pts}</mxGeometry></mxCell>`);
    return id;
  }
  xml() {
    return `<diagram name="${esc(this.name)}" id="${esc(this.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 20))}"><mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0" background="#FFFFFF"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${this.cells.join('')}</root></mxGraphModel></diagram>`;
  }
}
const r = (v) => Math.round(v * 10) / 10;

function save(file, pages) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `<mxfile host="ArchTime" agent="ArchTime diagrams (report v2, D-tasks)" version="24.0.0">${pages.map((p) => p.xml()).join('')}</mxfile>`);
}

const DRAWIO = 'C:/Program Files/draw.io/draw.io.exe';
/** Exports page `index` (1-based) of a .drawio file to PNG at 2x on white. */
function png(file, out, index = 1, scale = 2) {
  execFileSync(DRAWIO, ['-x', '-f', 'png', '-s', String(scale), '-b', '20', '-p', String(index), '-o', out, file], { stdio: 'pipe' });
}

module.exports = { Page, S, save, png, esc };
