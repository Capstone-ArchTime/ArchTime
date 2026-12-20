export type HealthView = {
  snapshotId: string;
  containerId: string;
  hash: string;
  check: 'current' | 'unchecked' | 'stale';
  skipped: number;
  tasks: string[];
  history: { days: number; sampled: number; partial: boolean };
  findings: {
    id: string; type: string; severity: 'error' | 'warning'; rule: string | null; source: string; target: string;
    nodes: string[]; edges: string[]; imports: { from: string; to: string }[]; total: number; files: string[];
  }[];
  cycles: { nodes: string[]; edges: string[] }[];
  components: {
    id: string; files: string[]; fanIn: number; fanOut: number; errors: number; warnings: number;
    cycle: number; broad: boolean; groups: string[]; minimum: number;
    change: null | { commits: number; level: string; topFiles: { file: string; commits: number }[] };
  }[];
};

export type HealthTone = 'error' | 'warning' | 'neutral';
/** How often a component changes, drawn as flames as on the component map. */
export type HealthHeat = 'hot' | 'active';

/** The label drawn on a component: open findings and the signals, and its flames. The drawing colours it from the diagram theme. */
export function healthBadge(h:HealthView, id:string): { text:string; tone:HealthTone; heat?:HealthHeat } | undefined {
  const row = h.components.find(c=>c.id===id);
  if (!row) return;
  const text = [h.check==='current' ? String(row.errors+row.warnings) : '?',
    row.cycle>=0?'↻':'',row.broad?'≋':''].filter(Boolean).join(' ');
  const level = row.change?.level;
  return {text,tone:row.errors?'error':row.warnings || row.cycle>=0?'warning':'neutral',...(level==='hot'||level==='active'?{heat:level}:{})};
}
