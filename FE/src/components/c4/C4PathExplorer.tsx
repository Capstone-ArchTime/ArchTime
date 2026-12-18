// The Path Explorer panel of the C4 views: a route from one element to another, or what an element depends on or is
// used by, over the relationships drawn by the analysis. Each step names its kind and opens its evidence. A path is a
// chain of static dependencies in the code; the panel says so and never calls it an execution flow.
import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Segmented, Select, Spin, Switch, Tag } from 'antd';
import { ArrowDown, ArrowRight, Crosshair, ExternalLink, X } from 'lucide-react';
import { PATH_KINDS, pathSearchStatus, scopeComplete, type DrawnStep, type PathEdge, type PathGraph, type PathKind, type PathQuery, type PathResult, type PathScope } from '@/features/c4/paths';
import type { C4Result, EvidenceQuery, RelationshipEvidence } from '@/features/c4/types';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Path Explorer', close: 'Close the Path Explorer',
  note: 'Static dependencies read from the code: each step is a relationship the analysis found (an import, an HTTP call matched to a route, a driver or SDK in use). A path says what the code can reach, not an order of execution at run time.',
  route: 'From A to B', upstream: 'Used by (upstream)', downstream: 'Depends on (downstream)',
  from: 'From', to: 'To', of: 'Element', pick: 'Choose an element', swap: 'Swap',
  kinds: 'Kinds of step', k_http: 'HTTP call matched to a route', k_import: 'Import (runs code)', 'k_type-import': 'Type-only import', k_data: 'Data store used', k_external: 'External system used', k_other: 'Other',
  across: 'Through other containers (components of every container, joined by matched HTTP calls)', loadingAcross: 'Loading the components of the other containers…',
  none: 'No path from {from} to {to} with these kinds of step.', tooLong: 'A path exists but takes {n} steps, more than the {max} shown.',
  routes: '{n} paths, shortest first ({shortest} steps)', routes_one: '1 path ({shortest} steps)', pathN: 'Path {n}', steps: '{n} steps', steps_one: '1 step',
  reached: '{n} elements', reached_one: '1 element', reachedNone: 'Nothing, with these kinds of step.', stepsAway: '{n} steps away', stepsAway_one: '1 step away',
  findRoute: 'Path to here', evidence: 'Evidence', hideEvidence: 'Hide', count_http: '{n} matched calls', count_import: '{n} file pairs', 'count_type-import': '{n} file pairs', count_other: '{n} evidence items',
  calledAt: '{method} {path} · {calls} calls · called in {file}:{line}, declared in {declared}:{dline}', noRel: 'Matched through the components\' HTTP interfaces: the calls are listed above.',
  moreRoutes: '… and {n} more routes (the component\'s Interface tab lists them all)', evFailed: 'The evidence could not be loaded ({message}).', more: '… and more in the Inspector', open: 'Open its container', show: 'Show on the diagram',
  focusPath: 'Draw only this path', otherContainer: 'in {name}',
  scopeOne: 'Searched: the components of this container only ({total} containers have components; turn on "Through other containers" for the others).',
  scope: 'Containers with components: {eligible} · loaded: {loaded} · failed to load: {failed} · left out (limit {limit}): {limited}.',
  failedList: 'Could not be loaded: {names}.', limitedList: 'Left out, past the limit of containers loaded at once: {names}.', partialList: 'Links to other containers may be missing (interface listed in part by an older analysis): {names}.',
  s_FOUND: 'Found', s_NOT_FOUND: 'Not found', s_INCOMPLETE: 'Incomplete data', s_EXCEEDED_LIMIT: 'Longer than the limit',
  noneIncomplete: 'No path from {from} to {to} in the data loaded. This does not show there is none: part of the data is missing.',
  reachedIncomplete: 'Part of the data is missing: there may be more.', routesIncomplete: 'Part of the data is missing: there may be other paths, shorter ones included.', loadingResults: 'Results are shown once the other containers are loaded.',
  aggregate: 'On the diagram: the line {label} with {n} evidence items, all the calls between the two boxes; this step is {m} of them.', showAggregate: 'Select that line',
  scoped: 'Evidence of this step: {n} call sites, only those of {source} reaching {files}.', scopedShort: 'Only {n} of the {calls} calls still have stored evidence (the evidence kept was shortened).',
  loadMore: 'Load {n} more', allRoutes: 'Show all {n} routes listed', fewerRoutes: 'Show fewer', notListed: '{n} more routes are not listed in the interface (its list is cut); they are counted in this step.',
}, {
  title: 'Khám phá đường đi', close: 'Đóng Khám phá đường đi',
  note: 'Phụ thuộc tĩnh đọc từ mã nguồn: mỗi bước là một quan hệ mà phân tích tìm thấy (import, lời gọi HTTP khớp route, driver hoặc SDK được dùng). Đường đi cho biết mã có thể chạm tới đâu, không phải thứ tự thực thi lúc chạy.',
  route: 'Từ A đến B', upstream: 'Ai dùng nó (upstream)', downstream: 'Nó dùng gì (downstream)',
  from: 'Từ', to: 'Đến', of: 'Phần tử', pick: 'Chọn một phần tử', swap: 'Đổi chiều',
  kinds: 'Loại bước', k_http: 'Lời gọi HTTP khớp route', k_import: 'Import (chạy mã)', 'k_type-import': 'Import chỉ kiểu', k_data: 'Kho dữ liệu được dùng', k_external: 'Hệ thống ngoài được dùng', k_other: 'Khác',
  across: 'Qua các container khác (thành phần của mọi container, nối bằng lời gọi HTTP đã khớp)', loadingAcross: 'Đang tải thành phần của các container khác…',
  none: 'Không có đường từ {from} đến {to} với các loại bước này.', tooLong: 'Có đường nhưng dài {n} bước, quá {max} bước được hiển thị.',
  routes: '{n} đường, ngắn nhất trước ({shortest} bước)', pathN: 'Đường {n}', steps: '{n} bước',
  reached: '{n} phần tử', reachedNone: 'Không có, với các loại bước này.', stepsAway: 'cách {n} bước',
  findRoute: 'Đường tới đây', evidence: 'Bằng chứng', hideEvidence: 'Ẩn', count_http: '{n} lời gọi khớp', count_import: '{n} cặp tệp', 'count_type-import': '{n} cặp tệp', count_other: '{n} bằng chứng',
  calledAt: '{method} {path} · {calls} lời gọi · gọi ở {file}:{line}, khai báo ở {declared}:{dline}', noRel: 'Khớp qua giao diện HTTP của các thành phần: các lời gọi được liệt kê ở trên.',
  moreRoutes: '… và {n} route khác (tab Giao diện của thành phần liệt kê đủ)', evFailed: 'Không tải được bằng chứng ({message}).', more: '… xem thêm trong Inspector', open: 'Mở container của nó', show: 'Chọn trên sơ đồ',
  focusPath: 'Chỉ vẽ đường này', otherContainer: 'trong {name}',
  scopeOne: 'Phạm vi tìm: chỉ thành phần của container này ({total} container có thành phần; bật "Qua các container khác" để tìm cả các container còn lại).',
  scope: 'Container có thành phần: {eligible} · đã tải: {loaded} · tải lỗi: {failed} · bị giới hạn (tối đa {limit}): {limited}.',
  failedList: 'Không tải được: {names}.', limitedList: 'Chưa tải vì vượt giới hạn số container tải cùng lúc: {names}.', partialList: 'Có thể thiếu liên kết sang container khác (giao diện chỉ liệt kê một phần, từ bản phân tích cũ): {names}.',
  s_FOUND: 'Tìm thấy', s_NOT_FOUND: 'Không có', s_INCOMPLETE: 'Thiếu dữ liệu', s_EXCEEDED_LIMIT: 'Vượt giới hạn',
  noneIncomplete: 'Không tìm thấy đường từ {from} đến {to} trong phần dữ liệu đã tải. Chưa thể kết luận là không có đường vì còn thiếu dữ liệu.',
  reachedIncomplete: 'Còn thiếu một phần dữ liệu: có thể còn phần tử khác.', routesIncomplete: 'Còn thiếu một phần dữ liệu: có thể còn đường khác, kể cả đường ngắn hơn.', loadingResults: 'Kết quả sẽ hiện khi đã tải xong các container khác.',
  aggregate: 'Trên sơ đồ là quan hệ tổng hợp {label} với {n} bằng chứng, gồm mọi lời gọi giữa hai khối; bước này là {m} trong số đó.', showAggregate: 'Chọn quan hệ tổng hợp',
  scoped: 'Bằng chứng của bước này: {n} vị trí gọi, chỉ những lời gọi của {source} tới {files}.', scopedShort: 'Chỉ {n} trong {calls} lời gọi còn bằng chứng lưu trữ (bằng chứng đã được rút gọn khi lưu).',
  loadMore: 'Tải thêm {n}', allRoutes: 'Hiện cả {n} route đã liệt kê', fewerRoutes: 'Thu gọn', notListed: 'Còn {n} route không có trong danh sách giao diện (danh sách bị cắt); chúng vẫn được tính vào bước này.',
});
type M = ReturnType<typeof useMessages<typeof MSG.en>>;

const KIND_COLOR: Record<PathKind, string> = { http: 'blue', import: 'geekblue', 'type-import': 'default', data: 'cyan', external: 'purple', other: 'default' };
const file = (f: string) => f.split('/').pop() ?? f;

export type PathOutcome = { mode: 'route'; result: PathResult } | { mode: 'reach'; nodes: { key: string; steps: number }[] } | null;

interface Props {
  graph: PathGraph;
  query: PathQuery;
  onQuery: (q: PathQuery) => void;
  onClose: () => void;
  outcome: PathOutcome;
  /** At C3: other containers' components can be joined in. */
  canCross: boolean;
  crossLoading: boolean;
  maxHops: number;
  /** The name of an element or component, with its container when that is not the one shown. */
  nameOf: (key: string) => string;
  /** The line drawn on the diagram for a step, if any (it can then be selected): the step itself, or a broader line. */
  drawnEdge: (edge: PathEdge) => DrawnStep | undefined;
  /** At C3: the containers whose components were searched, and those that were not (a missing path then proves nothing). */
  scope?: PathScope;
  /** Containers loaded at once at most (named in the scope line). */
  acrossLimit?: number;
  onSelectEdge: (id: string) => void;
  /** A component of another container: open that container's components (same project and snapshot). */
  onOpenContainer?: (key: string) => void;
  /** Whether `onOpenContainer` leads elsewhere for this node (a component of another container). */
  elsewhere?: (key: string) => boolean;
  onFocusPath?: (index: number) => void;
  /** A page of a relationship's evidence; `query.targets` keeps a step's scope. */
  loadEvidence: (relId: string, signal: AbortSignal, query?: EvidenceQuery) => Promise<C4Result<RelationshipEvidence[]>>;
}

export default function C4PathExplorer(props: Props) {
  const { graph, query, onQuery, onClose, canCross, crossLoading, nameOf } = props;
  const m = useMessages(MSG);
  const kinds = new Set<PathKind>(query.kinds);
  const options = [...graph.nodes.values()].map(n => ({ value: n.key, label: nameOf(n.key) })).sort((a, b) => a.label.localeCompare(b.label));
  const pick = (key: 'from' | 'to', value?: string) => onQuery({ ...query, [key]: value });
  const select = (key: 'from' | 'to', label: string) => <label className="block text-[11px] text-[var(--at-muted)]">{label}
    <Select showSearch={{ optionFilterProp: 'label' }} allowClear size="small" className="mt-0.5 w-full" placeholder={m('pick')} value={query[key]} options={options}
      onChange={(v?: string) => pick(key, v)} aria-label={label} /></label>;

  return <section aria-labelledby="c4-path-title" className="mb-4 space-y-3 border-b border-[var(--at-line)] pb-4 text-xs">
    <div className="flex items-center gap-2">
      <Crosshair size={14} aria-hidden className="text-[var(--at-link)]" />
      <h2 id="c4-path-title" className="flex-1 text-sm font-semibold text-[var(--at-text-strong)]">{m('title')}</h2>
      <Button size="small" type="text" icon={<X size={13} />} onClick={onClose} aria-label={m('close')} />
    </div>
    <p className="leading-snug text-[var(--at-muted)]">{m('note')}</p>
    <Segmented size="small" block value={query.mode} onChange={v => onQuery({ ...query, mode: v as PathQuery['mode'] })}
      options={[{ value: 'route', label: m('route') }, { value: 'upstream', label: m('upstream') }, { value: 'downstream', label: m('downstream') }]} />
    {query.mode === 'route' ? <div className="space-y-1.5">
      {select('from', m('from'))}
      <div className="flex justify-center"><Button size="small" type="text" icon={<ArrowDown size={13} />} onClick={() => onQuery({ ...query, from: query.to, to: query.from })}>{m('swap')}</Button></div>
      {select('to', m('to'))}
    </div> : select('from', m('of'))}
    <fieldset>
      <legend className="mb-1 text-[11px] text-[var(--at-muted)]">{m('kinds')}</legend>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {PATH_KINDS.map(k => <Checkbox key={k} checked={kinds.has(k)} onChange={e => onQuery({ ...query, kinds: PATH_KINDS.filter(x => x === k ? e.target.checked : kinds.has(x)) })}>
          <span className="text-[11px]">{m(`k_${k}`)}</span></Checkbox>)}
      </div>
    </fieldset>
    {canCross && <label className="flex items-start gap-2"><Switch size="small" checked={query.across} onChange={on => onQuery({ ...query, across: on })} />
      <span className="leading-snug text-[11px] text-[var(--at-text)]">{m('across')}</span></label>}
    {crossLoading && <div role="status" className="flex items-center gap-2 text-[var(--at-muted)]"><Spin size="small" />{m('loadingAcross')}</div>}
    {props.scope && props.scope.eligible > 1 && !crossLoading && <div className="space-y-1">
      <p className="text-[11px] text-[var(--at-muted)]">{props.scope.across
        ? m('scope', { eligible: props.scope.eligible, loaded: props.scope.loaded, failed: props.scope.failed.length, limited: props.scope.limited.length, limit: props.acrossLimit ?? 0 })
        : m('scopeOne', { total: props.scope.eligible })}</p>
      {!scopeComplete(props.scope) && <Alert type="warning" showIcon className="text-xs" title={<div className="space-y-0.5">
        {props.scope.failed.length > 0 && <p>{m('failedList', { names: props.scope.failed.join(', ') })}</p>}
        {props.scope.limited.length > 0 && <p>{m('limitedList', { names: props.scope.limited.join(', ') })}</p>}
        {props.scope.partial.length > 0 && <p>{m('partialList', { names: props.scope.partial.join(', ') })}</p>}
      </div>} />}
    </div>}
    {crossLoading ? <p className="text-[var(--at-muted)]">{m('loadingResults')}</p> : <Results {...props} m={m} />}
  </section>;
}

function Results({ query, outcome, maxHops, nameOf, onQuery, onFocusPath, scope, m, ...rest }: Props & { m: M }) {
  if (!outcome || !query.from || (query.mode === 'route' && !query.to)) return null;
  const incomplete = !scopeComplete(scope);
  if (outcome.mode === 'reach') {
    if (!outcome.nodes.length) return <p className="text-[var(--at-muted)]">{m('reachedNone')}{incomplete ? ` ${m('reachedIncomplete')}` : ''}</p>;
    return <div>
      <p className="mb-1 font-semibold text-[var(--at-text-strong)]">{m('reached', { n: outcome.nodes.length, count: outcome.nodes.length })}</p>
      {incomplete && <p className="mb-1 text-[var(--at-muted)]">{m('reachedIncomplete')}</p>}
      <ul className="space-y-1">{outcome.nodes.map(n => <li key={n.key} className="flex items-center gap-2 rounded-lg border border-[var(--at-line)] px-2 py-1">
        <span className="min-w-0 flex-1 truncate" title={nameOf(n.key)}>{nameOf(n.key)}</span>
        <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--at-muted)]">{m('stepsAway', { n: n.steps, count: n.steps })}</span>
        <Button size="small" type="link" className="!px-0" onClick={() => onQuery({ ...query, mode: 'route', ...(query.mode === 'downstream' ? { to: n.key } : { from: n.key, to: query.from }) })}>{m('findRoute')}</Button>
      </li>)}</ul>
    </div>;
  }
  const { result } = outcome;
  const status = pathSearchStatus(result, maxHops, !incomplete);
  const badge = <Tag color={status === 'FOUND' ? 'green' : status === 'NOT_FOUND' ? 'default' : 'orange'} className="!m-0 !text-[10.5px]" data-status={status}>{m(`s_${status}`)}</Tag>;
  if (status !== 'FOUND') return <Alert type={status === 'NOT_FOUND' ? 'info' : 'warning'} showIcon className="text-xs"
    title={<span className="flex flex-wrap items-center gap-1.5">{badge}{status === 'EXCEEDED_LIMIT' ? m('tooLong', { n: result.shortest ?? 0, max: maxHops })
      : m(status === 'INCOMPLETE' ? 'noneIncomplete' : 'none', { from: nameOf(query.from), to: nameOf(query.to!) })}</span>} />;
  return <div className="space-y-2">
    <p className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--at-text-strong)]">{badge}{m('routes', { n: result.routes.length, count: result.routes.length, shortest: result.shortest ?? 0 })}</p>
    {incomplete && <p className="text-[var(--at-muted)]">{m('routesIncomplete')}</p>}
    <ol className="space-y-2">{result.routes.map((r, i) => <li key={r.edges.map(e => e.id).join('|')} className="rounded-lg border border-[var(--at-line)] p-2">
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 font-semibold text-[var(--at-text-strong)]">{m('pathN', { n: i + 1 })} · {m('steps', { n: r.edges.length, count: r.edges.length })}</span>
        {onFocusPath && <Button size="small" type="link" className="!px-0" onClick={() => onFocusPath(i)}>{m('focusPath')}</Button>}
      </div>
      <p className="mb-1 truncate font-medium text-[var(--at-text)]" title={nameOf(r.nodes[0])}>{nameOf(r.nodes[0])}</p>
      <ol className="space-y-1">{r.edges.map(e => <Step key={e.id} edge={e} nameOf={nameOf} m={m} {...rest} />)}</ol>
    </li>)}</ol>
  </div>;
}

function Step({ edge, nameOf, m, drawnEdge, onSelectEdge, onOpenContainer, elsewhere, loadEvidence }: Pick<Props, 'nameOf' | 'drawnEdge' | 'onSelectEdge' | 'onOpenContainer' | 'elsewhere' | 'loadEvidence'> & { edge: PathEdge; m: M }) {
  const [open, setOpen] = useState(false);
  const drawn = drawnEdge(edge);
  const countKey = edge.kind === 'http' ? 'count_http' : edge.kind === 'import' ? 'count_import' : edge.kind === 'type-import' ? 'count_type-import' : 'count_other';
  return <li className="border-l-2 border-[var(--at-line-strong)] pl-2">
    <div className="flex flex-wrap items-center gap-1">
      <ArrowRight size={12} aria-hidden className="text-[var(--at-muted)]" />
      <Tag color={KIND_COLOR[edge.kind]} className="!m-0 !text-[10.5px]">{m(`k_${edge.kind}`)}</Tag>
      <span className="tabular-nums text-[10.5px] text-[var(--at-muted)]">{m(countKey, { n: edge.count })}</span>
      <Button size="small" type="link" className="!h-auto !px-1 !text-[11px]" onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? m('hideEvidence') : m('evidence')}</Button>
      {drawn?.exact && <Button size="small" type="link" className="!h-auto !px-1 !text-[11px]" onClick={() => onSelectEdge(drawn.id)}>{m('show')}</Button>}
    </div>
    {/* The line drawn between the two boxes is broader than this step: said so, with its own count, before it is selected. */}
    {drawn && !drawn.exact && <p className="text-[10.5px] leading-snug text-[var(--at-muted)]">{m('aggregate', { label: drawn.label, n: drawn.count, m: edge.count })}{' '}
      <Button size="small" type="link" className="!h-auto !p-0 !text-[10.5px]" onClick={() => onSelectEdge(drawn.id)}>{m('showAggregate')}</Button></p>}
    <p className="flex items-center gap-1 truncate font-medium text-[var(--at-text)]" title={nameOf(edge.target)}>
      <span className="min-w-0 truncate">{nameOf(edge.target)}</span>
      {onOpenContainer && elsewhere?.(edge.target) && <button type="button" onClick={() => onOpenContainer(edge.target)} title={m('open')} aria-label={`${m('open')}: ${nameOf(edge.target)}`} className="shrink-0 text-[var(--at-link)]"><ExternalLink size={11} /></button>}
    </p>
    {open && <StepEvidence edge={edge} m={m} loadEvidence={loadEvidence} nameOf={nameOf} />}
  </li>;
}

const SCOPE_PAGE = 20;

function StepEvidence({ edge, m, loadEvidence, nameOf }: { edge: PathEdge; m: M; loadEvidence: Props['loadEvidence']; nameOf: Props['nameOf'] }) {
  // A step between components of two containers reads its own items (scope); any other step, its relationship's first items.
  const [state, setState] = useState<C4Result<RelationshipEvidence[]> | null>(null);
  const [items, setItems] = useState<RelationshipEvidence[]>([]);
  const [offset, setOffset] = useState(0);
  const [allRoutes, setAllRoutes] = useState(false);
  const relId = edge.scope?.relId ?? edge.relId;
  const scopeKey = edge.scope ? edge.scope.targets.join(',') : '';
  useEffect(() => {
    if (!relId) return;
    const controller = new AbortController();
    const query: EvidenceQuery = edge.scope ? { targets: edge.scope.targets, offset, limit: SCOPE_PAGE } : { limit: 3 };
    loadEvidence(relId, controller.signal, query).then(r => {
      if (controller.signal.aborted) return;
      setState(r);
      if ('data' in r) setItems(prev => offset ? [...prev, ...r.data.filter(e => !prev.some(p => p.id === e.id))] : r.data);
    }).catch((error: unknown) => { if (!controller.signal.aborted) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }); });
    return () => controller.abort();
    // scopeKey stands for edge.scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relId, scopeKey, offset, loadEvidence]);
  const routes = [...(edge.routes ?? [])].sort((a, b) => b.calls - a.calls);
  const shown = allRoutes ? routes : routes.slice(0, 5);
  const notListed = Math.max(0, (edge.routesTotal ?? routes.length) - routes.length);
  const matched = state && 'page' in state ? state.page?.matched ?? items.length : items.length;
  return <div className="mt-1 space-y-1 rounded border border-[var(--at-line)] bg-[var(--at-solid)] p-1.5 text-[10.5px] text-[var(--at-text)]">
    {shown.map(r => <p key={`${r.method} ${r.path} ${r.file}:${r.line}`} className="break-all font-mono">{m('calledAt', { method: r.method, path: r.path, calls: r.calls, file: file(r.file), line: r.line, declared: file(r.declared.file), dline: r.declared.line })}</p>)}
    {routes.length > 5 && <Button size="small" type="link" className="!h-auto !p-0 !text-[10.5px]" onClick={() => setAllRoutes(a => !a)}>{allRoutes ? m('fewerRoutes') : m('allRoutes', { n: routes.length })}</Button>}
    {notListed > 0 && <p className="text-[var(--at-muted)]">{m('notListed', { n: notListed })}</p>}
    {!relId ? <p className="text-[var(--at-muted)]">{m('noRel')}</p>
      : !state ? <Spin size="small" />
      : state.status === 'error' ? <p className="text-[var(--at-muted)]">{m('evFailed', { message: state.message })}</p>
      : 'data' in state ? <>
        {edge.scope && <p className="text-[var(--at-muted)]">{m('scoped', { n: matched, source: nameOf(edge.source), files: edge.scope.targets.map(file).join(', ') })}</p>}
        {edge.scope && matched < edge.count && <p className="text-[var(--at-muted)]">{m('scopedShort', { n: matched, calls: edge.count })}</p>}
        <div className={edge.scope ? 'max-h-64 space-y-1 overflow-y-auto' : 'space-y-1'}>
          {(edge.scope ? items : items.slice(0, 3)).map(e => <div key={e.id}>
            <p className="break-all font-mono" title={e.source.file}>{file(e.source.file)}:{e.source.line ?? '?'}{e.target ? ` → ${file(e.target.file)}:${e.target.line ?? '?'}` : ''}{e.method ? ` · ${e.method} ${e.target?.route?.path ?? e.endpoint ?? ''}` : ''}</p>
            {e.source.code && <code className="block truncate text-[var(--at-muted)]" title={e.source.code}>{e.source.code}</code>}
          </div>)}
        </div>
        {edge.scope ? items.length < matched && <Button size="small" type="link" className="!h-auto !p-0 !text-[10.5px]" onClick={() => setOffset(items.length)}>{m('loadMore', { n: Math.min(SCOPE_PAGE, matched - items.length) })}</Button>
          : (state.page?.total ?? state.data.length) > 3 && <p className="text-[var(--at-muted)]">{m('more')}</p>}
      </> : <p className="text-[var(--at-muted)]">{'reason' in state ? state.reason : ''}</p>}
  </div>;
}
