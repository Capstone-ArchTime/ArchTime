import type { ArchitectureView, Evidence } from './types.ts';
import { classScene, folderAria, type Scene, type SceneEdge, type SceneNode } from './scene.ts';

// Design 07 §3: finding one's way in a large diagram. Inside a big component the classes are folded into their folders
// first, and a folder opens on double click; search matches names and paths; a file links to its source at the mined
// commit on the Git host. Pure: tested under Node.

/** Above this many files a component is always folded: drawing them all would be too slow. */
export const CLASS_NODE_LIMIT = 300;
/**
 * From this many files, or arrows inside, a component opens folded too, but "Show all files" draws every file
 * (UX-20261216-02, Q-26). Both numbers are an ASSUMPTION about readability, to be tuned on real repositories.
 */
export const FOLD_FILES = 80;
export const FOLD_EDGES = 120;
export const FOLDER_PREFIX = 'folder:';
const MAX_DEPTH = 8;

const dirOf = (path: string) => path.split('/').slice(0, -1);

/** The folder each path is shown in: the shallowest level below the shared folder that splits them into two or more. */
export function folderGroups(paths: string[]): Map<string, string> {
  const dirs = paths.map(dirOf);
  const first = dirs[0] ?? [];
  let common = 0;
  while (common < first.length && dirs.every(d => d[common] === first[common])) common++;
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    const groups = new Map(paths.map((p, i) => [p, dirs[i].slice(0, common + depth).join('/') || '/']));
    if (new Set(groups.values()).size >= 2 || depth === MAX_DEPTH) return groups;
  }
  return new Map(paths.map(p => [p, first.slice(0, common).join('/') || '/']));
}

const folderTitle = (folder: string) => (folder === '/' ? '/' : folder.split('/').slice(-2).join('/') + '/');

/** How the inside of a component is drawn: `folded` into folders, and whether "Show all files" can unfold it. */
export interface DetailScene extends Scene { folded: boolean; canUnfold: boolean }

/**
 * The inside of a component: its classes, or, when it is big (above FOLD_FILES files or from FOLD_EDGES arrows, always
 * above CLASS_NODE_LIMIT files), its folders (`folder` null) or the classes of one folder with the other folders drawn as
 * neighbours. `allFiles` draws every file of a component up to CLASS_NODE_LIMIT. A component whose files all sit in one
 * folder is not folded below CLASS_NODE_LIMIT: one box would say nothing. Edges between folded nodes add up their evidence.
 */
export function detailScene(view: ArchitectureView, componentId: string, folder: string | null, options: { allFiles?: boolean } = {}): DetailScene {
  const base = classScene(view, componentId);
  const classes = base.nodes.filter(n => n.kind === 'class');
  const forced = classes.length > CLASS_NODE_LIMIT;
  const big = classes.length > FOLD_FILES || base.edges.length >= FOLD_EDGES;
  if (!forced && (!big || options.allFiles)) return { ...base, folded: false, canUnfold: false };
  const pathOf = new Map(view.classes.map(c => [c.id, c.path]));
  const groups = folderGroups(classes.map(n => pathOf.get(n.id) ?? ''));
  if (!forced && new Set(groups.values()).size < 2) return { ...base, folded: false, canUnfold: false };
  const groupOf = new Map(classes.map(n => [n.id, groups.get(pathOf.get(n.id) ?? '') ?? '/']));
  const shown = (id: string) => folder !== null && groupOf.get(id) === folder;
  const nodeOf = (id: string) => (groupOf.has(id) && !shown(id) ? `${FOLDER_PREFIX}${groupOf.get(id)}` : id);

  const counts = new Map<string, number>();
  for (const g of groupOf.values()) counts.set(g, (counts.get(g) ?? 0) + 1);
  const role = classes[0]?.role;
  const folderNode = (g: string, outside: boolean): SceneNode => ({
    id: `${FOLDER_PREFIX}${g}`, kind: outside ? 'neighbour' : 'folder', title: folderTitle(g), subtitle: `${counts.get(g)} · ${g}`, role,
    width: 188, height: outside ? 44 : 52, hint: g, aria: folderAria(view, g, counts.get(g) ?? 0),
  });
  const nodes: SceneNode[] = folder === null
    ? [...counts.keys()].sort().map(g => folderNode(g, false))
    : [...classes.filter(n => shown(n.id)), ...[...counts.keys()].filter(g => g !== folder).sort().map(g => folderNode(g, true))];
  nodes.push(...base.nodes.filter(n => n.kind === 'neighbour'));

  const present = new Set(nodes.map(n => n.id));
  const edges = new Map<string, SceneEdge>();
  for (const e of base.edges) {
    const source = nodeOf(e.source), target = nodeOf(e.target);
    if (source === target || !present.has(source) || !present.has(target)) continue;
    const id = `${source}->${target}`;
    const edge = edges.get(id) ?? { id, source, target, weight: 0, evidence: [] as Evidence[], kinds: {} };
    edge.weight += e.weight;
    edge.evidence.push(...e.evidence);
    for (const [kind, n] of Object.entries(e.kinds)) edge.kinds[kind as keyof typeof e.kinds] = (edge.kinds[kind as keyof typeof e.kinds] ?? 0) + (n ?? 0);
    edges.set(id, edge);
  }
  return { ...base, nodes, edges: [...edges.values()].sort((a, b) => a.id.localeCompare(b.id)), folded: true, canUnfold: !forced };
}

/** What a search box option matches: the shown name, plus the file path or folder, so typing a path finds the node. */
export function searchOptions(scene: Scene, view: Pick<ArchitectureView, 'classes' | 'components'>): { value: string; label: string; search: string }[] {
  const pathOf = new Map(view.classes.map(c => [c.id, c.path]));
  const componentPaths = new Map<string, string>();
  if (scene.mode === 'components') {
    for (const c of view.components) componentPaths.set(c.id, c.memberIds.map(id => pathOf.get(id) ?? '').filter(Boolean).slice(0, 50).join(' '));
  }
  return scene.nodes.map(n => ({
    value: n.id, label: n.title,
    search: `${n.title} ${pathOf.get(n.id) ?? ''} ${componentPaths.get(n.id) ?? ''} ${n.id.startsWith(FOLDER_PREFIX) ? n.id.slice(FOLDER_PREFIX.length) : ''}`.toLowerCase(),
  }));
}

export const matchesSearch = (input: string, option?: { search?: string; label?: unknown }) =>
  !!option && (option.search ?? String(option.label ?? '').toLowerCase()).includes(input.trim().toLowerCase());

/**
 * The page of a file at a commit on GitHub, GitLab or Bitbucket, or null for any other host (a self-hosted server
 * may use another URL scheme; nothing is guessed). Accepts https and git@ remotes, with or without ".git".
 */
export function sourceUrl(repoUrl: string, commit: string, path: string, line?: number): string | null {
  if (!repoUrl || !/^[0-9a-f]{7,40}$/i.test(commit) || !path) return null;
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|git@)(github\.com|gitlab\.com|bitbucket\.org)[/:]([^?#]+?)(?:\.git)?\/?$/i.exec(repoUrl.trim());
  if (!m) return null;
  const host = m[1].toLowerCase();
  const repo = m[2].split('/').filter(Boolean).map(encodeURIComponent).join('/');
  if (!repo.includes('/')) return null;
  const file = path.split('/').map(encodeURIComponent).join('/');
  const anchor = line && line > 0 ? (host === 'bitbucket.org' ? `#lines-${line}` : `#L${line}`) : '';
  if (host === 'github.com') return `https://github.com/${repo}/blob/${commit}/${file}${anchor}`;
  if (host === 'gitlab.com') return `https://gitlab.com/${repo}/-/blob/${commit}/${file}${anchor}`;
  return `https://bitbucket.org/${repo}/src/${commit}/${file}${anchor}`;
}
