import { createHash } from 'node:crypto';
import { ALGORITHM_VERSION } from '../architecture/buildView.js';
import { CLUSTER_ALGORITHMS, clusterFiles, type ClusterAlgorithm } from '../architecture/cluster.js';
import { describeGroups, titleCase } from '../architecture/naming.js';
import type { MappingInput } from './components.js';
import type { ComponentMappingInfo, RelationshipEvidence } from './types.js';

/**
 * The name of a proposal, by the algorithm that groups files without key words. adaptive-v2: component ids no longer hash
 * the member list (see componentId). adaptive-v3: the same with cluster-louvain-2.
 */
export const C3_GROUPING_VERSIONS: Record<ClusterAlgorithm, string> = { 'cluster-louvain-1': 'adaptive-v2', 'cluster-louvain-2': 'adaptive-v3' };
type Edge = { source: string; target: string };
type Scores = Map<string, number>;
type Proposal = { components: MappingInput[]; info: ComponentMappingInfo };
const technical = new Set(('get set post put patch delete create update register list all by add remove save load edit my new use case api service controller repository model mongo provider port interface route helper util index panel view page store client server context component layout message shared types type hook manage handler query table form modal dialog button detail data common dto input output default app main config theme test script ui db admin').split(' '));
const genericFolders = new Set(('src lib app test tests api common shared util utils components features layout models routes controllers pages views hooks services interfaces entities middlewares commands policies presenters modals helpers providers repositories infrastructure domain application presentation').split(' '));

const folder = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const leaf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
function terms(s: string): string[] {
  const words = s.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z][a-z0-9]+/g) ?? [];
  return words.map(w => w.length > 4 && /s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w)
    .filter(w => !technical.has(w) && w.length <= 48);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'group';
const shortHash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 8);

/**
 * A component id that survives files being added to or removed from the group: the group's key word when the grouping
 * is lexical ("auto-mining"), else its anchor, the member most imported within the container (ties: the first path),
 * as "auto-f-<file name>-<hash of its path>". It changes only when the key word or the anchor file changes, so two
 * snapshots can be compared by id first; groups whose key or anchor changed still need matching by members.
 */
export function componentId(key: string | undefined, members: string[], importance: Map<string, number>): string {
  if (key) return `auto-${slug(key)}`;
  const anchor = [...members].sort((a, b) => (importance.get(b) ?? 0) - (importance.get(a) ?? 0) || (a < b ? -1 : a > b ? 1 : 0))[0] ?? '';
  return `auto-f-${slug(leaf(anchor).split('.')[0])}-${shortHash(anchor)}`;
}

function add(scores: Scores, key: string, weight: number) {
  scores.set(key, (scores.get(key) ?? 0) + weight);
}
function ranked(scores: Scores) {
  return [...scores].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
}
// Bound propagation at hubs. We need only the leading candidates, never a files x labels matrix.
function normalize(scores: Scores): Scores {
  const best = ranked(scores).slice(0, 6);
  const sum = best.reduce((s, [, w]) => s + w, 0);
  return new Map(best.map(([k, w]) => [k, w / sum]));
}

// Use only a resource word already present in local filenames. Never turn an URL,
// identifier, arbitrary parameter or HTTP call into a new component or import edge.
function httpSignals(evidence: Iterable<RelationshipEvidence[]>, files: Set<string>, roots: Set<string>) {
  const resources = new Map<string, Set<string>>();
  for (const list of evidence) for (const e of list) {
    if (e.kind !== 'http-call' || !e.target || !e.endpoint || e.targetFit?.agreement === 'differs'
      || !['unique', 'specific', 'order'].includes(e.status) || e.source.note === 'shared code') continue;
    const source = files.has(e.source.file), target = files.has(e.target.file);
    if (source === target) continue;
    const file = source ? e.source.file : e.target.file;
    const segments = (e.targetFit?.rewritten ?? e.endpoint).replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0].split('/');
    const keys = segments.filter(s => /^[a-z][a-z_-]*$/i.test(s)).flatMap(terms).filter(w => roots.has(w));
    const key = keys.at(-1);
    if (!key) continue;
    if (!resources.has(file)) resources.set(file, new Set());
    resources.get(file)!.add(key);
  }
  // A router or API wrapper spanning multiple resources is not an anchor.
  return new Map([...resources].filter(([, keys]) => keys.size === 1).map(([p, keys]) => [p, [...keys][0]]));
}

export function proposeContainerGroups(owned: string[], dependencies: Edge[], evidence: Iterable<RelationshipEvidence[]>, algorithm: ClusterAlgorithm = ALGORITHM_VERSION): Proposal {
  const local = new Set(owned);
  const files = [...local].sort();
  const edges = dependencies.filter(e => local.has(e.source) && local.has(e.target) && e.source !== e.target)
    .sort((a,b) => a.source < b.source ? -1 : a.source > b.source ? 1 : a.target < b.target ? -1 : a.target > b.target ? 1 : 0);
  const outgoing = new Map(files.map(p => [p, new Set<string>()]));
  const incoming = new Map(files.map(p => [p, new Set<string>()]));
  for (const {source, target} of edges) {
    outgoing.get(source)!.add(target);
    incoming.get(target)!.add(source);
  }
  const words = new Map(files.map(p => [p, terms(leaf(p).split('.')[0])]));
  const directories = new Map<string, Set<string>>();
  const frequency: Scores = new Map();
  const folders = new Map<string, string[]>();
  for (const p of files) {
    const dir = folder(p);
    if (!folders.has(dir)) folders.set(dir, []);
    folders.get(dir)!.push(p);
    const key = words.get(p)![0];
    if (!key) continue;
    add(frequency, key, 1);
    if (!directories.has(key)) directories.set(key, new Set());
    directories.get(key)!.add(dir);
  }
  const roots = new Set([...frequency].filter(([,n]) => n >= 3).map(([k]) => k));
  const repeated = [...frequency].reduce((n,[k,v]) => n + (directories.get(k)!.size >= 3 ? v : 0), 0);
  const dominant = Math.max(0, ...frequency.values());
  const hints = httpSignals(evidence, local, roots);
  // These are selection heuristics, not confidence estimates. Repetition across
  // layers suggests vertical slices; a single ubiquitous service name does not.
  const signal = files.length > 0 && dominant < files.length * .3 &&
    (repeated >= files.length * .4 || (hints.size >= 4 && new Set(hints.values()).size >= 3 && repeated >= files.length * .25));
  const groups = new Map<string, string[]>();
  const append = (key: string, path: string) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(path);
  };
  let preservedFolders = 0;
  let usedApi = 0;
  if (signal) {
    const fixed = new Map<string, string>();
    // Keep cohesive feature folders even inside a predominantly layered container.
    for (const [dir, paths] of folders) {
      const label = leaf(dir);
      if (paths.length < 5 || !label || genericFolders.has(label.toLowerCase())) continue;
      const linked = paths.filter(p => [...outgoing.get(p)!, ...incoming.get(p)!].some(q => folder(q) === dir));
      if (linked.length < .6 * paths.length) continue;
      const tokens = terms(label);
      if (tokens.length !== 1) continue;
      // Collocate equivalent module names across layers, including singular/plural variants.
      const key = tokens[0];
      roots.add(key);
      for (const p of paths) fixed.set(p, key);
      preservedFolders++;
    }
    const seeds = new Map<string, Scores>();
    for (const p of files) {
      const scores: Scores = new Map();
      const key = fixed.get(p);
      if (key) scores.set(key, 8);
      else {
        const tokens = words.get(p)!;
        tokens.forEach((t,i) => { if (roots.has(t)) add(scores,t,i === 0 ? 4 : 2); });
        const dirs = folder(p).split('/');
        const parent = dirs.at(-2);
        if (parent && ['domain','features','components','use-cases'].includes(parent)) {
          const part = dirs.at(-1)!;
          const tokens = terms(part);
          if (!genericFolders.has(part) && tokens.length === 1 && roots.has(tokens[0])) add(scores,tokens[0],3);
        }
        const resource = hints.get(p);
        if (resource) { add(scores, resource, 3); usedApi++; }
      }
      seeds.set(p,scores);
    }
    let scores = new Map(files.map(p => [p, normalize(seeds.get(p)!)]));
    for (let n = 0; n < 6; n++) {
      const next = new Map<string, Scores>();
      for (const p of files) {
        const neighbours: Scores = new Map();
        for (const q of outgoing.get(p)!) {
          const weight = (1 + incoming.get(q)!.size) ** -.6;
          for (const [k,v] of scores.get(q)!) add(neighbours,k,v * weight);
        }
        for (const q of incoming.get(p)!) {
          const weight = .75 / Math.sqrt(1 + outgoing.get(q)!.size);
          for (const [k,v] of scores.get(q)!) add(neighbours,k,v * weight);
        }
        const mixed = normalize(neighbours);
        for (const [k,v] of seeds.get(p)!) add(mixed,k,v * .42);
        next.set(p,normalize(mixed));
      }
      scores = next;
    }
    for (const p of files) {
      const [best,second] = ranked(scores.get(p)!);
      if (!best || best[1] - (second?.[1] ?? 0) < .05) continue;
      if (!seeds.get(p)!.size && (best[1] < .35 || incoming.get(p)!.size >= 15 || outgoing.get(p)!.size >= 40)) continue;
      append(best[0],p);
    }
  }
  const lexical = groups.size >= 2;
  const partitions = lexical ? [...groups.values()] : clusterFiles({files,edges},{minComponents:8,maxComponents:15,...CLUSTER_ALGORITHMS[algorithm]}).groups;
  const keys = [...groups.keys()];
  const importance = new Map(files.map(p => [p,incoming.get(p)!.size]));
  const usedNames = new Set<string>();
  const components = describeGroups(partitions,importance).map((g,i) => {
    const key = keys[i];
    const label = lexical ? titleCase(key) : g.name;
    let name = label, suffix = 1;
    while (usedNames.has(name)) name = label + ' ' + (++suffix);
    usedNames.add(name);
    const memberIds = [...g.members].sort();
    // The basis of the name, shown with it: the key word and the member paths that contain it, or the clustering's folder.
    const naming = lexical
      ? {method:'path-term' as const, term:key, filesWithTerm:memberIds.filter(p => terms(p).includes(key)).length, files:memberIds.length}
      : {method:'folder' as const, files:memberIds.length, basis:g.description};
    return {id:componentId(lexical ? key : undefined, memberIds, importance),name,memberIds,role:g.role,label:'INFERENCE',description:g.description,naming};
  });
  return {components,info:{source:'proposed',generator:lexical ? 'feature-imports' : 'container-louvain',
    algorithmVersion:C3_GROUPING_VERSIONS[algorithm],stale:false,confirmed:null,
    signals:{repeated, files:files.length, dominant, apiFiles:lexical ? usedApi : 0, preservedFolders:lexical ? preservedFolders : 0}}};
}
