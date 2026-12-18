export type SignalKind = "operation" | "route" | "client" | "handler" | "useCase" | "service" | "repository" | "screen" | "action" | "read" | "write" | "integration" | "symbol";
export interface ResponsibilitySignal {
  kind: SignalKind;
  name: string;
  file: string;
  line: number;
  detail?: string;
  entry?: string;
  screen?: string;
  action?: string;
}
export interface Responsibility {
  id: string;
  basis: "INFERENCE" | "UNKNOWN";
  support: "corroborated" | "single" | "limited" | "unknown";
  topics: string[];
  mixed: boolean;
  signals: ResponsibilitySignal[];
  totals: Partial<Record<SignalKind, number>>;
  usedBy: string[];
  dependsOn: string[];
  evidenceFiles: number;
  members: number;
}
export interface ResponsibilityView {
  version: string;
  fullHash: string;
  snapshotId: string;
  containerId: string;
  stale: boolean;
  partial: boolean;
  profiles: Responsibility[];
}

export const RESPONSIBILITY_VERSION = "responsibility-v1";
export interface SourceSignals { signals: ResponsibilitySignal[]; partial: boolean }
interface Context {
  owners: Map<string, { id: string; name: string }>;
  links: { source: string; target: string }[];
  stale: boolean;
}
const technical = new Set("get post put delete patch head options api rest http ui app page screen list add create read find new save update remove edit show hide start stop cancel handle run set all by with use case usecase submit click service controller repository gateway model mongo mongodb sql database data id name index root main dashboard button router default form common shared type types latest active current item items me self is has from to on and or of the a an for in out as this".split(" "));
const tokens = (s: ResponsibilitySignal) => {
  const value = s.name.replace(/\/:[^/]+/g, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter(k => k.length > 2 && !technical.has(k) && !/^v?\d+$/.test(k))
    .map(k => k.length > 4 && /[^siu]s$/.test(k) ? k.slice(0,-1) : k));
};
const family = (k: SignalKind) => k === "read" || k === "write" ? "data"
  : k === "route" || k === "client" ? "http" : k === "screen" || k === "action" ? "ui"
  : k === "integration" ? "integration" : "code";

/** No path, mapping name or folder is used as evidence of a business topic.
 * Repeated names in a single evidence family are one source of support. */
export function projectResponsibilities(input: SourceSignals, ctx: Context): Responsibility[] {
  const members = new Map<string, number>();
  const grouped = new Map<string, ResponsibilitySignal[]>();
  for (const { id } of ctx.owners.values()) members.set(id, (members.get(id) ?? 0) + 1);
  for (const signal of input.signals) {
    const id = ctx.owners.get(signal.file)?.id;
    if (!id) continue;
    const bucket = grouped.get(id) ?? [];
    bucket.push(signal);
    grouped.set(id, bucket);
  }
  return [...members].sort(([a],[b])=>a.localeCompare(b)).map(([id, count]): Responsibility => {
    const rows = grouped.get(id) ?? [];
    const seen = new Set<string>();
    const files = new Set<string>();
    const groups = new Map<SignalKind, ResponsibilitySignal[]>();
    const words = new Map<string, { families: Set<string>; signals: Set<string> }>();
    for (const s of rows) {
      const key = JSON.stringify([s.kind,s.file,s.line,s.name,s.detail]);
      if (seen.has(key)) continue;
      seen.add(key);
      const list = groups.get(s.kind) ?? [];
      list.push(s);
      groups.set(s.kind,list);
      if (s.kind === "symbol") continue;
      files.add(s.file);
      for (const word of tokens(s)) {
        const score = words.get(word) ?? { families: new Set<string>(), signals: new Set<string>() };
        score.families.add(family(s.kind));
        score.signals.add(s.name);
        words.set(word,score);
      }
    }
    const ranked = [...words].sort(([a,x],[b,y])=> y.families.size-x.families.size || y.signals.size-x.signals.size || a.localeCompare(b));
    const supported = ranked.filter(([,w])=>w.families.size >= 2);
    const topics = (supported.length ? supported : ranked.filter(([,w])=>w.signals.size >= 2)).slice(0,3).map(([word])=>word);
    const support = !files.size ? "unknown" : ctx.stale || input.partial ? "limited" : supported.length ? "corroborated" : "single";
    const totals: Responsibility["totals"] = {};
    const signals: ResponsibilitySignal[] = [];
    for (const [kind, list] of groups) {
      totals[kind] = list.length;
      // Keep source order stable, and avoid filling a section with repeated accesses to one model.
      const distinct = [...new Map(list.map(s=>[s.name,s])).values()];
      if (kind === "operation") {
        const weight = (s: ResponsibilitySignal) => Number(/^(get|list|add|create|start|save|send|delete|update|scan|check|read|find|load|build|compare|cancel|login|register|verify|approve|reject|review|generate|invite|revoke|publish|extract|compute|analyze|upload|import|reset|export|remove|resolve|validate|sync|match|detect|link|apply|accept|submit|request|change|confirm|assign|attach|open|close|search)[A-Z]/.test(s.name)) * 2
          + Number(/(Controller|UseCase)$/.test(s.detail ?? ""));
        distinct.sort((a,b) => weight(b)-weight(a));
      }
      const selected = new Set([...distinct, ...list]);
      // Include every declared route in ordinary projects so feature lookup can find
      // endpoints on large routers, even beyond the 100 displayed by the interface.
      signals.push(...[...selected].slice(0,kind === "symbol" ? 6 : kind === "route" || kind === "client" ? 250 : 24));
    }
    const peers = (out: boolean) => [...new Set(ctx.links.filter(l => (out ? l.source : l.target) === id)
      .map(l=>out ? l.target : l.source).filter(k=>k !== id && members.has(k)))].sort();
    return { id, members:count, evidenceFiles:files.size, totals, signals, topics, support,
      mixed: supported.length >= 2 && !rows.some(s => { const t = tokens(s); return t.has(topics[0]) && t.has(topics[1]); }),
      basis: files.size ? "INFERENCE" : "UNKNOWN", dependsOn:peers(true), usedBy:peers(false) };
  });
}
