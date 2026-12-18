import type { FeatureFlow, FlowNode, FlowEdge } from './flow.ts'
export interface ScreenSite { file: string; line: number; name: string }
export interface ScreenCall {
  id: string; status: string; method: string; endpoint: string;
  choices?: { label: string; entry: string; container: string }[];
  candidates?: string[]; target?: { container: string; entry: string };
  agreement?: string; steps: ScreenSite[];
}
export interface ScreenAction extends ScreenSite {
  id: string; event: string; kind: "action" | "effect" | "navigation";
  labelSource: "text" | "key" | "symbol"; calls: ScreenCall[]; incomplete: boolean;
}
export interface Screen extends ScreenSite {
  id: string; path: string; declaration: ScreenSite; wrappers: string[];
  component?: { id: string; name: string }; actions: ScreenAction[];
  confidence: "resolved" | "unresolved"; incomplete: boolean;
}
export interface ScreenView {
  version: string; fullHash: string; snapshotId: string; containerId: string;
  screens: Screen[]; limitations: string[];
}

export function fromScreen(flow: FeatureFlow, view: ScreenView, screen: Screen, action: ScreenAction, call: ScreenCall, manual = false): FeatureFlow | undefined {
  const target = manual && ['weak','ambiguous'].includes(call.status)
    ? call.choices?.find(c => c.entry === flow.entry.id && c.container === flow.entry.containerId)
    : ['unique','order','specific'].includes(call.status) ? call.target : undefined;
  if (!target || target.entry !== flow.entry.id || target.container !== flow.entry.containerId
      || view.fullHash !== flow.fullHash || view.snapshotId !== flow.snapshotId) return;
  const endpoint = flow.nodes.find(n => n.kind === 'endpoint');
  if (!endpoint) return;
  const nodes: FlowNode[] = [screen.declaration, action, ...call.steps].map((s,i) => ({
    id: 'ui-' + i, kind: i === 0 ? 'screen' : i === 1 ? 'action' : 'function',
    name: i === 0 ? screen.path : i === 1 ? action.event + ' · ' + action.name : s.name,
    file: s.file, startLine: s.line, basis: i === 1 && action.labelSource === 'symbol' ? 'INFERENCE' : 'FACT',
    containerId: view.containerId, componentName: i === 0 ? screen.component?.name : undefined,
    componentId: i === 0 ? screen.component?.id : undefined,
  }));
  const edges: FlowEdge[] = nodes.map((n,i) => ({
    id: 'ui-edge-' + i, source: n.id, target: nodes[i+1]?.id ?? endpoint.id,
    kind: i === nodes.length - 1 ? 'HTTP_MATCH' : i === 0 ? 'UI_EVENT' : 'FUNCTION_CALL',
    at: { file: n.file!, line: n.startLine! }, count: 1, timing: i === 0 ? 'callback' : 'sync',
    basis: manual && i === nodes.length - 1 ? 'AMBIGUOUS' : 'INFERENCE', via: i === nodes.length - 1 ? (manual ? 'User selection · ' : '') + call.status + ' · ' + (call.agreement ?? '?') : undefined,
  }));
  return { ...flow, nodes: [...nodes, ...flow.nodes], edges: [...edges, ...flow.edges] };
}

/** Keep the first levels of a large server graph, without inventing shortcut edges. */
export function initialFolds(flow: FeatureFlow) {
  const folded = new Set<string>();
  if (flow.nodes.length < 26) return folded;
  let layer = flow.nodes.filter(n => n.kind === 'endpoint').map(n => n.id);
  const seen = new Set(layer);
  for (let depth=0; depth<4 && layer.length; depth++) {
    const outgoing = flow.edges.filter(e => layer.includes(e.source) && !seen.has(e.target));
    if (seen.size + outgoing.length > 14 || depth === 3) {
      outgoing.forEach(e => { if (depth) folded.add(e.source); });
      if (depth) break;
    }
    layer = outgoing.map(e => e.target);
    layer.forEach(t => seen.add(t));
  }
  return folded;
}
