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

export function healthBadge(h:HealthView, id:string) {
  const row = h.components.find(c=>c.id===id);
  if (!row) return;
  const text = [h.check==='current' ? String(row.errors+row.warnings) : '?',
    row.cycle>=0?'↻':'',row.change?.level==='hot'?'HOT':'',row.broad?'≋':''].filter(Boolean).join(' ');
  return {text,color:row.errors?'#b91c1c':row.warnings || row.cycle>=0?'#92400e':'#475569'};
}
