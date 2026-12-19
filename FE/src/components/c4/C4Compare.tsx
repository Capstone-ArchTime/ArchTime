import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Input, Select, Spin, Tag } from 'antd';
import { Link } from 'react-router-dom';
import { useThemeDefinition } from '@/features/ui-theme';
import { sourceUrl } from '@/features/architecture/navigation';
import { apiC4Source } from '@/features/c4/source';
import { compareWarnings, readPair, type Change, type Pair, type Row, type Side } from '@/features/c4/compare';
import { layoutComponents, layoutContainers } from '@/features/c4/layout';
import type { C4Component, C4Element, RelationshipEvidence } from '@/features/c4/types';
import C4Canvas, { type C4Selection, type NodeMeta, type EdgeMeta } from './C4Canvas';
import { ArrowUpRight } from 'lucide-react';

type Props = { project: string; projectName: string; ids: [string, string]; vi: boolean; extractorChanged: boolean; initialContainer?: string };
const marks = { added: '+', removed: '−', modified: 'Δ', same: '=' };
const colors = { added: 'green', removed: 'red', modified: 'orange', same: 'default' };
const labels = (vi: boolean) => vi
  ? { added: 'Thêm', removed: 'Bỏ', modified: 'Thay đổi', same: 'Giữ nguyên' }
  : { added: 'Added', removed: 'Removed', modified: 'Modified', same: 'Unchanged' };
const fieldNames: Record<string, string> = {
  name: 'Tên', members: 'Tệp thành viên', role: 'Vai trò', technology: 'Công nghệ', kind: 'Loại', type: 'Loại quan hệ',
  evidence: 'Số bằng chứng', confidence: 'Độ tin cậy', targetCheck: 'Xác minh đích', protocol: 'Giao thức', label: 'Nhãn',
  provides: 'Route khai báo', requires: 'Route sử dụng', calls: 'Lời gọi', providesTotal: 'Số route khai báo',
  requiresTotal: 'Số route sử dụng', basis: 'Căn cứ', responsibility: 'Trách nhiệm', identity: 'ID', outside: 'Ngoài hệ thống',
  imports: 'Import', runtimeImports: 'Import chạy mã', typeOnlyPairs: 'Cặp chỉ dùng kiểu', filePairs: 'Cặp tệp',
  endpoints: 'Endpoint', callSites: 'Vị trí gọi', uniqueMatches: 'Khớp duy nhất', resolvedByRules: 'Theo luật',
  ambiguous: 'Mơ hồ', conflicts: 'Xung đột', unmatched: 'Không khớp', unresolved: 'Chưa xác định',
};

function drawing(pair: Pair, vi: boolean, all: boolean, focus?: string) {
  const { rows, links } = pair.diff;
  const selected = rows.find(r => r.id === focus);
  const keep = new Set(rows.filter(r => selected ? r === selected : all || r.change !== 'same').map(r => r.id));
  const edges = new Map<string, EdgeMeta>(), nodes = new Map<string, NodeMeta>();
  const changes = new Map(rows.map(r => [r.id, r.change]));
  // C3 draws a context node only alongside the component it connects to.
  const context = new Set(rows.filter(r => {
    const n = r.after ?? r.before!;
    return 'components' in pair.b && keep.has(r.id) && 'kind' in n;
  }).map(r => r.id));
  const relationships = links.filter(e => keep.has(e.id) || context.has(e.source) || context.has(e.target) ||
    (selected && (e.source === focus || e.target === focus))).map(e => {
    keep.add(e.source);
    keep.add(e.target);
    const change = changes.get(e.id)!;
    edges.set(e.id, { change, basis: e.basis, dashed: e.metrics.some(m => m.key === 'runtimeImports' && !m.value) });
    return { ...e, label: (change === 'same' ? '' : marks[change] + ' ') + e.label };
  });
  const elements: C4Element[] = [], components: C4Component[] = [];
  for (const row of rows) {
    if (row.type !== 'node' || !keep.has(row.id)) continue;
    const n = row.after ?? row.before!;
    if ('source' in n) continue;
    nodes.set(row.id, { basis: n.basis, change: row.change, drillable: 'drillable' in n && n.drillable && !!row.before && !!row.after });
    if ('members' in n) components.push({ ...n, id: row.id });
    else elements.push({ ...n, id: row.id, drillable: nodes.get(row.id)?.drillable });
  }
  const words = { person: vi ? 'Người' : 'Person', 'web-app': 'Web', api: 'API', worker: 'Worker',
    datastore: vi ? 'Kho dữ liệu' : 'Data store', external: vi ? 'Hệ thống ngoài' : 'External system',
    component: vi ? 'Thành phần' : 'Component', file: vi ? 'Tệp' : 'File' };
  const subtitle = vi ? 'So sánh tĩnh · hai phiên bản' : 'Static comparison · two revisions';
  const layout = 'elements' in pair.b
    ? layoutContainers({ system: pair.b.system, elements, relationships }, words, subtitle)
    : layoutComponents({ container: pair.b.container, components, neighbors: elements, relationships }, words, subtitle);
  return { layout, nodes, edges };
}

function Evidence({ project, snapshot, id, vi }: { project: string; snapshot: string; id: string; vi: boolean }) {
  const [items, setItems] = useState<RelationshipEvidence[] | null>();
  useEffect(() => {
    const c = new AbortController();
    void apiC4Source.getRelationshipEvidence(project, id, snapshot, c.signal, { limit: 8 }).then(r => {
      if (!c.signal.aborted) setItems(r.status === 'ready' ? r.data : null);
    }).catch(() => { if (!c.signal.aborted) setItems(null); });
    return () => c.abort();
  }, [project, snapshot, id]);
  if (!items) return items === null ? <span>{vi ? 'Thiếu bằng chứng' : 'Unavailable'}</span> : <Spin size="small" />;
  return <ul>{items.map(e => <li className="my-1 break-all font-mono" key={e.id}>{e.source.file}:{e.source.line}
    <div>{e.method} {e.endpoint ?? e.target?.file} · {e.status}</div></li>)}</ul>;
}

function Inspector({ row, props }: { row: Row; props: Props }) {
  const { vi, ids, project } = props;
  return <div className="space-y-2 break-words text-xs">
    <Tag color={colors[row.change]}>{labels(vi)[row.change]}</Tag><strong>{row.name}</strong>
    {row.overlap !== undefined && <p>{vi ? 'Ghép suy luận theo tệp chung' : 'Inferred match by shared files'} · Jaccard {Math.round(row.overlap * 100)}%</p>}
    <div className="grid grid-cols-2 gap-2 font-semibold"><span>{vi ? 'Trước' : 'Before'}</span><span>{vi ? 'Sau' : 'After'}</span></div>
    {row.change === 'same' && <p>{vi ? 'Không đổi trong phạm vi so sánh.' : 'No change in the compared fields.'}</p>}
    {row.fields.map(field => <div key={field.key} className="border-t border-[var(--at-line)] pt-1">
      <div className="text-[var(--at-muted)]">{vi ? fieldNames[field.key] ?? field.key : field.key}</div>
      <div className="grid grid-cols-2 gap-2">{[field.before, field.after].map((values, i) =>
        <div key={i} className="max-h-48 overflow-auto break-all">{values.length ? values.map((v, j) => <div key={j}>{v || '—'}</div>) : '—'}</div>)}</div>
    </div>)}
    {row.type === 'edge' && <><p>{vi ? 'Bằng chứng · tối đa 8 mỗi bên' : 'Evidence · up to 8 per side'}</p>
      <div className="grid grid-cols-2 gap-2">{[row.before, row.after].map((n, i) => <div key={i}>
        {n && <Evidence key={n.id} project={project} snapshot={ids[i]} id={n.id} vi={vi} />}</div>)}</div></>}
  </div>;
}

function info(v: Side, vi: boolean) {
  const parts = [v.provenance.snapshot.hash, v.provenance.analysisVersion];
  if ('components' in v) {
    if (v.mapping) parts.push(v.mapping.source, v.mapping.generator, v.mapping.algorithmVersion);
    if (v.coverage) parts.push(v.coverage.assigned + '/' + v.coverage.files + (vi ? ' tệp' : ' files'));
  }
  return parts.join(' · ');
}

export function Result({ props, pair, open, timeline, initialFocus }: {
  props: Props; pair: Pair; open: (id: string) => void; timeline?: boolean; initialFocus?: string;
}) {
  const single = props.ids[0] === props.ids[1];
  const { vi, ids, project, projectName } = props;
  const [selected, select] = useState<C4Selection>(null);
  const [focus, setFocus] = useState(initialFocus);
  const [dark, setDark] = useState(false);
  const [present, setPresent] = useState(false);
  const [all, setAll] = useState(!!timeline);
  const [filter, setFilter] = useState<Change | 'changes'>(single || !pair.diff.rows.some(r => r.change !== 'same') ? 'same' : 'changes');
  const [query, setQuery] = useState('');
  const theme = useThemeDefinition().diagram;
  const { rows } = pair.diff;
  const c3 = 'components' in pair.b;
  const changes = rows.filter(r => r.change !== 'same');
  const active = rows.find(r => r.id === selected?.id);
  const showAll = all || !changes.length || filter === 'same';
  const graph = useMemo(() => drawing(pair, vi, showAll, focus), [pair, vi, showAll, focus]);
  const names = labels(vi);
  const summary = (Object.keys(names) as Change[]).map(key => ({
    key, n: rows.filter(r => r.change === key && r.type === 'node').length,
    e: rows.filter(r => r.change === key && r.type === 'edge').length,
  }));
  const displayed = rows.filter(r => (filter === 'changes' ? r.change !== 'same' : r.change === filter)
    && [r.name, ...r.fields.flatMap(f => [...f.before, ...f.after])].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const hashes = single ? pair.b.provenance.snapshot.hash : pair.a.provenance.snapshot.hash + ' → ' + pair.b.provenance.snapshot.hash;
  const issues = [...new Set([pair.a, pair.b].flatMap(compareWarnings))];
  const groupingChanged = 'components' in pair.a && 'components' in pair.b &&
    (pair.a.mapping?.source !== pair.b.mapping?.source || pair.a.mapping?.generator !== pair.b.mapping?.generator ||
      pair.a.mapping?.algorithmVersion !== pair.b.mapping?.algorithmVersion);
  if (c3 && props.extractorChanged) issues.push('extractor');
  const warnings: Record<string, string> = vi
    ? { extractor: 'khác phiên bản trích xuất phụ thuộc', stale: 'mapping đã cũ', partial: 'danh sách route hoặc số lời gọi chưa đủ', coverage: 'tệp hoặc quan hệ chưa gán được', mapping: 'khác phương pháp nhóm' }
    : { extractor: 'different dependency extractors', stale: 'stale mapping', partial: 'partial routes or calls', coverage: 'unassigned files or links', mapping: 'different grouping methods' };
  const warning = [...issues, ...(groupingChanged ? ['mapping'] : [])].map(key => warnings[key]).join(', ');
  const legend = single ? (vi ? 'Một snapshot' : 'Single snapshot') : vi ? '+ Thêm · − Bỏ · Δ Thay đổi' : '+ Added · − Removed · Δ Modified';
  const scope = focus ? (vi ? 'Lân cận' : 'Neighborhood') : showAll ? (vi ? 'Tất cả' : 'All') : (vi ? 'Thay đổi' : 'Changes');
  const openNode = (id: string) => {
    const item = rows.find(r => r.id === id)?.after;
    if (item && 'drillable' in item && item.drillable && !c3) open(item.id);
  };
  useEffect(() => {
    if (!present) return;
    const exit = (e: KeyboardEvent) => { if (e.key === 'Escape') setPresent(false); };
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [present]);
  return <>
    <div className="flex flex-wrap gap-3 text-xs">{[pair.a, pair.b].map((v, i) => {
      if (single && !i) return null;
      const params = new URLSearchParams({ c4: c3 ? 'components' : 'containers' });
      if ('container' in v) params.set('container', v.container.id);
      return <Link key={i} className="text-[var(--at-link)]" to={'/workspace/' + encodeURIComponent(project) + '?' + params + '#' + new URLSearchParams({ project, snapshot: ids[i] })}>
        {single ? 'Snapshot' : i ? (vi ? 'Sau' : 'After') : (vi ? 'Trước' : 'Before')} · {info(v, vi)}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>;
    })}</div>
    {!single && !c3 && <p className="text-xs text-[var(--at-muted)]">{vi
      ? 'Ghép container theo ID. Đổi đường dẫn có thể làm đổi ID và hiện thành một ô bỏ, một ô thêm. Quan hệ dựa trên bằng chứng tĩnh. Mở C3 để xem thay đổi từng route.'
      : 'Containers match by ID. A path change can appear as a removal and an addition. Edges reflect static evidence. Open C3 to inspect route changes.'}</p>}
    {!single && c3 && <p className="text-xs text-[var(--at-muted)]">{vi
      ? 'Trong cùng container, ID trùng cần Jaccard tệp ≥ 50%. Đổi ID chỉ ghép khi có một cặp duy nhất đạt Jaccard ≥ 60%. Nhóm không ghép được hiện riêng. Ô ngữ cảnh chỉ phản ánh liên kết với container này.'
      : 'Same IDs within a container require file Jaccard ≥ 50%. Changed IDs require a unique match with Jaccard ≥ 60%. Unmatched groups appear separately. Context nodes reflect links to this container only.'}</p>}
    {(issues.length > 0 || groupingChanged) && <Alert type="warning" showIcon message={(vi ? 'Kết quả có thể do thay đổi cách nhóm hoặc dữ liệu chưa đủ' : 'Grouping differences or incomplete data may affect results') + ' · ' + warning} />}
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {!single && summary.map(s => <Tag key={s.key} color={colors[s.key]}>{marks[s.key]} {names[s.key]} · {s.n} {vi ? 'ô' : 'nodes'} · {s.e} {vi ? 'quan hệ' : 'edges'}</Tag>)}
      {focus && <Button size="small" onClick={() => setFocus(undefined)}>{vi ? 'Bỏ tập trung' : 'Clear focus'}</Button>}
      {!!changes.length && <Button size="small" disabled={filter === 'same'} onClick={() => { setFocus(undefined); select(null); setAll(!all); }}>
        {all ? (vi ? 'Chỉ thay đổi' : 'Only changes') : (vi ? 'Toàn sơ đồ' : 'Full diagram')}</Button>}
    </div>
    {!single && !changes.length && <p>{vi ? 'Không có khác biệt trong các trường được so sánh.' : 'No differences in the compared fields.'}</p>}
    <div className="flex flex-col gap-2 lg:flex-row">
      <div className={present ? 'fixed inset-0 z-[999]' : 'h-[65vh] min-h-96 min-w-0 flex-1 border border-[var(--at-line)]'}>
        <C4Canvas mentor={{
          project, snapshotId:ids[1], baseId:single ? undefined : ids[0],
          container:'container' in pair.b ? pair.b.container.id : undefined,
          refs: rows.map(r=>({local:r.id,type:r.type,target:r.after?.id,base:r.before?.id})),
          sourceLink:(file,line,snapshot) => {
            const repo = (snapshot===ids[1] ? pair.b : pair.a).provenance.repository;
            return repo && sourceUrl(repo.url,repo.commit,file,line);
          },
        }} {...graph} level={c3 ? 'components' : 'containers'} theme={dark ? theme.dark : theme.light} lightTheme={theme.light}
          dark={dark} onDark={setDark} presenting={present} onPresent={setPresent} selected={selected} onSelect={select} onOpen={openNode}
          badge={<span className="rounded bg-[var(--at-panel)] px-2 py-1 text-xs">{hashes} · {scope} · {legend}</span>}
          ariaLabel={'C4 Compare ' + hashes} exportName={'c4-' + (c3 ? 'c3' : 'c2') + '-' + ids.join('-')}
          exportFrame={{ title: projectName + ' · C4 Compare · ' + (c3 ? 'C3' : 'C2'), facts: [hashes, scope, legend, pair.a.provenance.analysisVersion, vi ? 'Phân tích tĩnh' : 'Static analysis', ...(issues.length || groupingChanged ? ['⚠ ' + warning] : [])] }} />
      </div>
      <aside className="flex h-[65vh] min-h-96 flex-col gap-2 overflow-auto border border-[var(--at-line)] p-3 lg:w-80">
        {active ? <>
          <Button onClick={() => { select(null); setFocus(undefined); }}>{vi ? '← Danh sách' : '← List'}</Button>
          <Button onClick={() => setFocus(active.id)}>{vi ? 'Tập trung vào mục này' : 'Focus on this item'}</Button>
          {!c3 && active.before && active.after && 'drillable' in active.after && active.after.drillable &&
            <Button onClick={() => openNode(active.id)}>{vi ? 'So sánh C3' : 'Compare C3'}</Button>}
          {single ? <p className="text-sm">{active.name}</p> : <Inspector key={active.id} row={active} props={props} />}
        </> : <>
          {!single && <Select value={filter} onChange={v => { setFilter(v); setFocus(undefined); }}
            options={[{ value: 'changes', label: vi ? 'Tất cả thay đổi' : 'All changes' }, ...summary.map(s => ({ value: s.key, label: names[s.key] }))]} />}
          <Input allowClear placeholder={vi ? 'Tìm ô, tệp, route, quan hệ…' : 'Find node, file, route, edge…'} value={query} onChange={e => setQuery(e.target.value)} />
          <span className="text-xs">{displayed.length} {vi ? 'kết quả' : 'results'}</span>
          {displayed.map(r => <button key={r.id} className="break-words border-t border-[var(--at-line)] py-2 text-left text-xs hover:text-[var(--at-link)]"
            onClick={() => { select({ id: r.id, type: r.type }); setFocus(r.id); }}>{!single && <Tag color={colors[r.change]}>{marks[r.change]}</Tag>}{r.name}</button>)}
        </>}
      </aside>
    </div>
  </>;
}

function Load({ props, container, children }: { props: Props; container?: string; children: (pair: Pair) => React.ReactNode }) {
  const { project, ids: [a, b], vi } = props;
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<Pair | string>();
  useEffect(() => {
    const c = new AbortController();
    void readPair(apiC4Source, project, [a, b], c.signal, container)
      .then(pair => { if (!c.signal.aborted) setState(pair); })
      .catch(error => { if (!c.signal.aborted) setState(error instanceof Error ? error.message : 'error'); });
    return () => c.abort();
  }, [project, a, b, container, attempt]);
  if (!state) return <div className="p-8 text-center"><Spin /> {vi ? 'Đang đọc hai snapshot…' : 'Reading both snapshots…'}</div>;
  if (typeof state === 'string') return <Alert type="warning" showIcon
    message={vi ? 'Chưa thể so sánh C4. Cần hai bản phân tích đầy đủ và cùng phiên bản.' : 'C4 comparison requires two complete analyses of the same version.'}
    description={state} action={<Button onClick={() => { setState(undefined); retry(attempt + 1); }}>{vi ? 'Thử lại' : 'Retry'}</Button>} />;
  return children(state);
}

export default function C4Compare(props: Props) {
  const { vi } = props;
  const [choice, choose] = useState(props.initialContainer ?? '');
  return <section className="space-y-3 border border-[var(--at-line)] bg-[var(--at-panel)] p-3 text-[var(--at-text)]">
    <Load props={props}>{pair => {
      const containers = pair.diff.rows.filter(r => r.before && r.after && 'drillable' in r.before && r.before.drillable &&
        'drillable' in r.after && r.after.drillable).map(r => ({ value: r.after!.id, label: 'C3 · ' + r.name }));
      const container = containers.some(c => c.value === choice) ? choice : '';
      return <>
        <div className="flex flex-wrap items-center gap-3">
          <strong>C4 Compare</strong>
          <Select className="min-w-52" value={container} options={[{ value: '', label: 'C2 · Containers' }, ...containers]} onChange={choose} />
          <span className="text-xs">{vi ? 'So sánh tĩnh hai snapshot đã chọn. C3 chỉ có ở container chung.' : 'Static comparison of the selected snapshots. C3 requires a shared container.'}</span>
        </div>
        {choice && !container && <Alert type="info" message={vi ? 'Container không có ở cả hai bản. Đang hiển thị C2.' : 'Container not shared. Showing C2.'} />}
        {container ? <Load key={container} props={props} container={container}>{detail =>
          [detail.a, detail.b].some((v, i) => v.provenance.snapshot.hash !== (i ? pair.b : pair.a).provenance.snapshot.hash)
            ? <Alert type="error" message={vi ? 'Snapshot C3 không khớp C2.' : 'C3 snapshot does not match C2.'} />
            : <Result props={props} pair={detail} open={choose} />}</Load>
          : <Result props={props} pair={pair} open={choose} />}
      </>;
    }}</Load>
  </section>;
}
