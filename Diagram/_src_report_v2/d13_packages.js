// D-13 (18/12/2026): UML package diagrams of BE/src and FE/src (Report 4 §1.5, Report 7). Redrawn from the code at
// 5e53ee3. The dependencies are the imports between top-level folders, test files left out:
//   BE  root → presentation, application, domain, infrastructure, config
//       presentation → application(26 files), domain(18), infrastructure(26), shared(34)
//       application → domain(86), config(1), shared(78)          (no import of infrastructure)
//       infrastructure → application(8, the ports), domain(104), config(2), shared(17)
//       domain → shared(2);  shared/types/express.d.ts → domain, application (type declarations only)
//   FE  root → pages (lazy), auth, components, features, i18n, theme
//       pages → api, auth, components, features, hooks, i18n, theme
//       components → auth, features, hooks, i18n, lib, theme;  features → api, auth, i18n, theme
//       hooks → features, lib;  theme → features;  auth ⇄ api;  api → i18n;  auth → i18n
// Cross-cutting packages (shared, config, i18n, theme, lib) are drawn without arrows and named in a note, so that no
// arrow crosses another. Every arrow is orthogonal and attached to its packages.
const path = require('path');
const { Page, save, png } = require('./dio');

const F = 'fontFamily=Helvetica;';
const ST = {
  pkg: `shape=folder;tabWidth=90;tabHeight=16;tabPosition=left;html=1;whiteSpace=wrap;align=left;verticalAlign=top;spacingLeft=8;spacingTop=16;spacingRight=6;fillColor=#F2F2F2;strokeColor=#000000;${F}fontSize=13;`,
  cross: `shape=folder;tabWidth=60;tabHeight=14;tabPosition=left;html=1;whiteSpace=wrap;align=left;verticalAlign=top;spacingLeft=8;spacingTop=14;fillColor=#FFFFFF;strokeColor=#000000;dashed=1;${F}fontSize=13;`,
  note: `shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=6;fillColor=#FFFFFF;strokeColor=#000000;${F}fontSize=12;`,
  use: `edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=open;endSize=10;dashed=1;strokeColor=#000000;${F}fontSize=12;labelBackgroundColor=#FFFFFF;`,
  label: `text;html=1;whiteSpace=wrap;verticalAlign=middle;${F}fontSize=12;`,
};

function diagram(name) {
  const p = new Page(name), B = {};
  return {
    p,
    pkg(key, x, y, w, h, html, style = ST.pkg) { B[key] = { id: p.vertex({ value: html, style, x, y, w, h }), x, y, w, h }; },
    use(from, to, pts, value = '', extra = '') {
      const a = B[from], b = B[to], s = pts[0], t = pts[pts.length - 1];
      const st = `${ST.use}exitX=${((s[0] - a.x) / a.w).toFixed(4)};exitY=${((s[1] - a.y) / a.h).toFixed(4)};exitDx=0;exitDy=0;entryX=${((t[0] - b.x) / b.w).toFixed(4)};entryY=${((t[1] - b.y) / b.h).toFixed(4)};entryDx=0;entryDy=0;`;
      p.edge({ value, source: a.id, target: b.id, points: pts.slice(1, -1), style: st + extra });
    },
    note(html, x, y, w, h) { p.vertex({ value: html, style: ST.note, x, y, w, h }); },
    label(html, x, y, w, h, align = 'left') { p.vertex({ value: html, style: ST.label + `align=${align};`, x, y, w, h }); },
  };
}

// ── Back end (BE/src) ──
const be = diagram('Back-end packages');
be.pkg('root', 330, 20, 340, 64, '<b>composition root</b><br>container.ts · app.ts · server.ts');
be.pkg('pres', 160, 150, 680, 84, '<b>presentation</b><br>routes · controllers · middlewares (authenticate, authorize, projectRole, rate limits) · mcp (MCP server for AI coding agents) · swagger');
be.pkg('app', 60, 310, 390, 124, '<b>application</b><br>use-cases: accounts · admin · agent · billing · conformance · llm · members · notifications · onboarding · organizations · pm · projects · tasks · workspace<br>services: ProjectAccessPolicy, OrganizationAccessPolicy');
be.pkg('infra', 590, 310, 350, 124, '<b>infrastructure</b><br>database/models · repositories · services (mining, architecture, notifications, e-mail …) · llm · billing (payment gateways) · jira · c4 (analysis worker)');
be.pkg('domain', 160, 512, 680, 84, '<b>domain</b><br>entities · interfaces (repository and service ports) · mining · architecture · mentor · onboarding · evaluation · tasks · agent · billing · c4');
be.pkg('shared', 60, 670, 250, 60, '<b>shared</b><br>errors · types · utils', ST.cross);
be.pkg('config', 340, 670, 220, 60, '<b>config</b><br>env · db · method', ST.cross);
be.note('Dashed arrow: «use» (an import between the folders).<br>Dashed packages are used across the layers and drawn without arrows: <b>shared</b> by every package; <b>config</b> by the composition root, application and infrastructure.', 590, 660, 350, 86);
// composition root
be.use('root', 'pres', [[500, 84], [500, 150]]);
be.use('root', 'app', [[330, 62], [110, 62], [110, 310]]);
be.use('root', 'infra', [[670, 62], [890, 62], [890, 310]]);
be.use('root', 'domain', [[330, 38], [30, 38], [30, 560], [160, 560]]);
// layers
be.use('pres', 'app', [[300, 234], [300, 310]]);
be.use('pres', 'infra', [[700, 234], [700, 310]]);
be.use('pres', 'domain', [[560, 234], [560, 512]]);
be.use('app', 'domain', [[300, 434], [300, 512]]);
be.use('infra', 'domain', [[700, 434], [700, 512]]);
be.use('infra', 'app', [[590, 372], [450, 372]], '', 'jumpStyle=arc;jumpSize=12;');
be.label('implements the ports', 452, 378, 104, 36, 'center');

// ── Front end (FE/src) ──
const fe = diagram('Front-end packages');
fe.pkg('root', 300, 20, 400, 64, '<b>root</b> (main.tsx · App.tsx)<br>data router, lazy pages, providers');
fe.pkg('pages', 140, 150, 720, 84, '<b>pages</b><br>public (Login, HomePage …) · developer-analyst · project-maintainer · system-administrator · organizations · billing · Profile · Settings · MyWork');
fe.pkg('comp', 60, 310, 380, 84, '<b>components</b><br>layout · architecture · c4 · chat · compare · onboarding · ui');
fe.pkg('hooks', 560, 310, 280, 84, '<b>hooks</b><br>useFocusTrap · usePagination · useUnsavedChanges …');
fe.pkg('feat', 140, 470, 720, 84, '<b>features</b><br>API modules (*-api.ts: mining, pm, llm, billing, organizations …) · architecture · c4 · view helpers');
fe.pkg('api', 140, 630, 300, 70, '<b>api</b><br>client.ts (apiRequest, ApiError)');
fe.pkg('auth', 560, 630, 300, 70, '<b>auth</b><br>AuthProvider · RouteGuard · session · permissions');
fe.pkg('i18n', 960, 150, 200, 60, '<b>i18n</b><br>messages (en, vi) · format', ST.cross);
fe.pkg('theme', 960, 240, 200, 60, '<b>theme</b><br>antd · themes · fonts', ST.cross);
fe.pkg('lib', 960, 330, 200, 60, '<b>lib</b><br>utils · pagination', ST.cross);
fe.note('Dashed arrow: «use» (an import between the folders).<br>Dashed packages are drawn without arrows: <b>i18n</b> is used by every package except hooks and lib; <b>theme</b> by the root, pages, components and features (and reads the display settings in features); <b>lib</b> by components and hooks.<br>Also not drawn: the root uses components and features; components use auth.<br>auth and api use each other: the client reads the session, and the session is renewed through the client.', 960, 420, 200, 280);
fe.use('root', 'pages', [[500, 84], [500, 150]]);
fe.use('root', 'auth', [[700, 52], [920, 52], [920, 680], [860, 680]]);
fe.use('pages', 'comp', [[250, 234], [250, 310]]);
fe.use('pages', 'hooks', [[700, 234], [700, 310]]);
fe.use('pages', 'feat', [[500, 234], [500, 470]]);
fe.use('pages', 'api', [[140, 200], [30, 200], [30, 665], [140, 665]]);
fe.use('pages', 'auth', [[860, 200], [890, 200], [890, 650], [860, 650]]);
fe.use('comp', 'hooks', [[440, 352], [560, 352]]);
fe.use('comp', 'feat', [[250, 394], [250, 470]]);
fe.use('hooks', 'feat', [[700, 394], [700, 470]]);
fe.use('feat', 'api', [[290, 554], [290, 630]]);
fe.use('feat', 'auth', [[710, 554], [710, 630]]);
fe.use('api', 'auth', [[440, 652], [560, 652]]);
fe.use('auth', 'api', [[560, 682], [440, 682]]);

const dir = path.join(__dirname, '..', '06_Package_Diagram');
const file = path.join(dir, 'D-13_Package_Diagram_2026-12-18.drawio');
save(file, [be.p, fe.p]);
png(file, path.join(dir, 'D-13_Package_Diagram_Back-end_2026-12-18.png'), 1, 2);
png(file, path.join(dir, 'D-13_Package_Diagram_Front-end_2026-12-18.png'), 2, 2);
console.log('written', file);
