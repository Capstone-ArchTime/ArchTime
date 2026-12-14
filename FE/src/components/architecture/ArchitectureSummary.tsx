import { useState } from 'react';
import { Button, Modal, Segmented, Tag, Tooltip } from 'antd';
import { ArrowRight, Check, ChevronDown, ChevronUp, CircleHelp, X } from 'lucide-react';
import type { ArchitectureOverview, Criterion, Layer, Level, ScopeResult, Style, StyleResult, ViewSource } from '@/features/architecture/overview';
import { layerFlow, shownStyles } from '@/features/architecture/overview';
import { formatDate } from '@/i18n/format';
import { defineMessages, useMessages } from '@/i18n/define';

// The strip above the diagram that answers, before anything else, "what am I looking at, and what architecture is
// this?" (council feedback CF-02/CF-03; design 07 §2 metadata header). Everything it says comes from the server's
// overview: checklists with evidence, never a made-up confidence number.

const MSG = defineMessages({
  whatIs: 'What is this architecture?', show: 'Show the summary', hide: 'Hide the summary',
  folderView: 'Folder view', folderTag: 'FACT', folderHint: 'Each box is a folder of the repository, exactly as it is. Arrows are imports found between the folders.',
  componentsView: 'Suggested components', componentsTag: 'INFERENCE', componentsHint: 'Files grouped by how they depend on each other, then named. A suggestion to review, not the official design.',
  noComponents: 'Not grouped yet', source: 'Snapshot {hash} · {date}', coverage: '{pct}% of files have a dependency found',
  coverageLow: 'Only {pct}% of files have a dependency found: the styles below are at most "possible", and the Folder view is shown first.',
  detected: '{style}', level_strong: 'Strong', level_moderate: 'Moderate', level_weak: 'Possible', level_none: 'Not detected',
  notDetected: 'No known architecture style detected', notDetectedWhy: 'The folders do not follow a known convention (controllers, services, domain, components…), or too few dependencies were found. The Folder view shows the structure as it is.',
  also: 'Also matches: {list}', why: 'Why?', whyTitle: '{scope}{style}: why ArchTime thinks so',
  whyIntro: 'Each criterion is checked on the folder names and the imports found in this snapshot. Required criteria decide the style; supporting ones make it Strong.',
  required: 'Required', supporting: 'Supporting', examples: 'For example:',
  disclaimer: 'A hint from ArchTime, worked out from folder names and the dependencies found; the dependency finder misses some imports. Not a research result. The thresholds (40% / 60% coverage) are assumptions.',
  layers: 'Layers', files: '{count} files', files_one: '1 file', deps: '{count} dependencies', deps_one: '1 dependency', depsTitle: 'How the layers depend on each other',
  close: 'Close', group: 'Group into components', groupTip: 'Group the files by their dependencies to get suggested components (no AI)',
  s_clean: 'Clean Architecture', s_layered: 'Layered architecture', s_hexagonal: 'Hexagonal (ports & adapters)', s_mvc: 'MVC',
  's_frontend-components': 'Component-based front end', 's_modular-monolith': 'Modular monolith',
  d_clean: 'The business rules (domain) sit in the centre and depend on nothing else; use cases sit around them, and the database, frameworks and the API are plugged in from outside.',
  d_layered: 'The code is split into stacked layers (API → business logic → data); each layer only calls the one below it.',
  d_hexagonal: 'The core talks to the outside world through ports (interfaces); adapters implement them for the database, the web, messaging.',
  d_mvc: 'Controllers receive requests, work with the models and choose the view to return.',
  'd_frontend-components': 'Pages are built from reusable components; state and data access live apart, in hooks, stores or features.',
  'd_modular-monolith': 'One application split into modules that are kept apart, with few dependencies between them.',
  l_presentation: 'Presentation (API)', l_application: 'Application (use cases)', l_domain: 'Domain (business rules)', l_infrastructure: 'Infrastructure (database, outside services)',
  l_model: 'Models', 'l_ui-page': 'Pages', 'l_ui-component': 'Components', 'l_ui-state': 'State & logic', l_shared: 'Shared', l_config: 'Configuration', l_other: 'Other',
  'c_layers-present': 'At least 3 of the 4 layers presentation / application / domain / infrastructure ({count}/4)',
  'c_layer-direction': 'At least 85% of the dependencies between layers go the right way, downwards or to the domain ({count}/{total})',
  'c_no-layer-skipping': 'The presentation layer rarely calls infrastructure directly ({count}/{total})',
  'c_no-layer-cycles': 'No two layers depend on each other ({count} pairs)',
  'c_domain-present': 'There is a domain layer and an application layer',
  'c_domain-independent': 'The domain imports nothing from application, infrastructure or presentation ({count} imports that do)',
  'c_application-not-presentation': 'The application layer does not import presentation ({count})',
  'c_dependency-inversion': 'The application layer seldom calls infrastructure directly, under 10% ({count}/{total})',
  'c_interfaces-present': 'There are interfaces / ports / contracts folders ({count} files)',
  'c_infrastructure-points-inward': 'Infrastructure depends inwards on the domain or application ({count})',
  'c_ports-and-adapters': 'There are ports and adapters folders',
  'c_core-not-adapters': 'The core does not import adapters ({count})',
  'c_adapters-use-ports': 'Adapters use the ports ({count})',
  'c_mvc-folders': 'There are controllers, models and views ({count}/3)',
  'c_controllers-use-models': 'Most of the controllers’ dependencies go to models ({count}/{total})',
  'c_views-not-controllers': 'Views do not import controllers ({count})',
  'c_components-present': 'There is a components folder ({count} files)',
  'c_pages-present': 'There is a pages / views folder ({count} files)',
  'c_state-present': 'There are hooks, stores or features folders ({count} files)',
  'c_pages-use-components': 'Pages use components ({count} dependencies)',
  'c_components-not-pages': 'Components do not import pages ({count})',
  'c_modules-present': 'At least 3 modules in a modules / features / packages folder ({count})',
  'c_modules-separate': 'Under 20% of the dependencies cross modules ({count}/{total})',
  'c_modules-public-api': 'Every module has an index file ({count}/{total})',
}, {
  whatIs: 'Đây là kiến trúc gì?', show: 'Hiện phần tóm tắt', hide: 'Ẩn phần tóm tắt',
  folderView: 'Theo thư mục', folderTag: 'SỰ THẬT', folderHint: 'Mỗi khối là một thư mục của repository, đúng như hiện có. Mũi tên là các import tìm thấy giữa các thư mục.',
  componentsView: 'Thành phần đề xuất', componentsTag: 'SUY LUẬN', componentsHint: 'Các tệp được gom theo cách chúng phụ thuộc nhau rồi đặt tên. Là gợi ý cần xem lại, không phải thiết kế chính thức.',
  noComponents: 'Chưa gom nhóm', source: 'Ảnh chụp {hash} · {date}', coverage: '{pct}% tệp tìm thấy phụ thuộc',
  coverageLow: 'Chỉ {pct}% tệp tìm thấy phụ thuộc: các kiểu kiến trúc bên dưới chỉ ở mức "có thể", và view theo thư mục được hiện trước.',
  detected: '{style}', level_strong: 'Mạnh', level_moderate: 'Vừa', level_weak: 'Có thể', level_none: 'Không thấy',
  notDetected: 'Chưa nhận ra kiểu kiến trúc quen thuộc nào', notDetectedWhy: 'Thư mục không theo quy ước quen thuộc (controllers, services, domain, components…), hoặc tìm thấy quá ít phụ thuộc. View theo thư mục cho thấy cấu trúc đúng như hiện có.',
  also: 'Cũng khớp: {list}', why: 'Vì sao?', whyTitle: '{scope}{style}: vì sao ArchTime nhận định như vậy',
  whyIntro: 'Mỗi tiêu chí được kiểm tra trên tên thư mục và các import tìm thấy trong ảnh chụp này. Tiêu chí bắt buộc quyết định kiểu kiến trúc; tiêu chí bổ trợ đưa lên mức Mạnh.',
  required: 'Bắt buộc', supporting: 'Bổ trợ', examples: 'Ví dụ:',
  disclaimer: 'Gợi ý của ArchTime, suy ra từ tên thư mục và các phụ thuộc tìm thấy; bộ tìm phụ thuộc có thể bỏ sót import. Không phải kết quả nghiên cứu. Các ngưỡng (độ phủ 40% / 60%) là giả định.',
  layers: 'Các lớp', files: '{count} tệp', deps: '{count} phụ thuộc', depsTitle: 'Các lớp phụ thuộc nhau thế nào',
  close: 'Đóng', group: 'Gom thành thành phần', groupTip: 'Gom các tệp theo phụ thuộc để có các thành phần đề xuất (không dùng AI)',
  s_clean: 'Clean Architecture', s_layered: 'Kiến trúc phân lớp (Layered)', s_hexagonal: 'Hexagonal (ports & adapters)', s_mvc: 'MVC',
  's_frontend-components': 'Front end theo component', 's_modular-monolith': 'Modular monolith',
  d_clean: 'Quy tắc nghiệp vụ (domain) nằm ở lõi và không phụ thuộc vào gì khác; các use case bao quanh, còn cơ sở dữ liệu, framework và API được gắn vào từ bên ngoài.',
  d_layered: 'Mã được chia thành các lớp xếp chồng (API → nghiệp vụ → dữ liệu); mỗi lớp chỉ gọi lớp bên dưới.',
  d_hexagonal: 'Lõi giao tiếp với bên ngoài qua các port (interface); adapter cài đặt port cho cơ sở dữ liệu, web, hàng đợi.',
  d_mvc: 'Controller nhận yêu cầu, làm việc với model và chọn view để trả về.',
  'd_frontend-components': 'Trang được ghép từ các component dùng lại; trạng thái và truy cập dữ liệu nằm riêng trong hooks, stores hoặc features.',
  'd_modular-monolith': 'Một ứng dụng chia thành các module tách biệt, ít phụ thuộc chéo nhau.',
  l_presentation: 'Trình bày (API)', l_application: 'Ứng dụng (use case)', l_domain: 'Domain (quy tắc nghiệp vụ)', l_infrastructure: 'Hạ tầng (cơ sở dữ liệu, dịch vụ ngoài)',
  l_model: 'Model', 'l_ui-page': 'Trang', 'l_ui-component': 'Component', 'l_ui-state': 'Trạng thái & logic', l_shared: 'Dùng chung', l_config: 'Cấu hình', l_other: 'Khác',
  'c_layers-present': 'Có ít nhất 3 trong 4 lớp presentation / application / domain / infrastructure ({count}/4)',
  'c_layer-direction': 'Ít nhất 85% phụ thuộc giữa các lớp đi đúng chiều, xuống dưới hoặc vào domain ({count}/{total})',
  'c_no-layer-skipping': 'Lớp presentation hầu như không gọi thẳng infrastructure ({count}/{total})',
  'c_no-layer-cycles': 'Không có hai lớp phụ thuộc vòng lẫn nhau ({count} cặp)',
  'c_domain-present': 'Có lớp domain và lớp application',
  'c_domain-independent': 'Domain không import application, infrastructure hay presentation ({count} import vi phạm)',
  'c_application-not-presentation': 'Lớp application không import presentation ({count})',
  'c_dependency-inversion': 'Lớp application ít gọi thẳng infrastructure, dưới 10% ({count}/{total})',
  'c_interfaces-present': 'Có thư mục interfaces / ports / contracts ({count} tệp)',
  'c_infrastructure-points-inward': 'Hạ tầng phụ thuộc vào trong, vào domain hoặc application ({count})',
  'c_ports-and-adapters': 'Có thư mục ports và adapters',
  'c_core-not-adapters': 'Lõi không import adapter ({count})',
  'c_adapters-use-ports': 'Adapter dùng port ({count})',
  'c_mvc-folders': 'Có controllers, models và views ({count}/3)',
  'c_controllers-use-models': 'Phần lớn phụ thuộc của controller đi tới model ({count}/{total})',
  'c_views-not-controllers': 'View không import controller ({count})',
  'c_components-present': 'Có thư mục components ({count} tệp)',
  'c_pages-present': 'Có thư mục pages / views ({count} tệp)',
  'c_state-present': 'Có thư mục hooks, stores hoặc features ({count} tệp)',
  'c_pages-use-components': 'Trang dùng component ({count} phụ thuộc)',
  'c_components-not-pages': 'Component không import trang ({count})',
  'c_modules-present': 'Có ít nhất 3 module trong thư mục modules / features / packages ({count})',
  'c_modules-separate': 'Dưới 20% phụ thuộc đi chéo giữa các module ({count}/{total})',
  'c_modules-public-api': 'Mỗi module có tệp index ({count}/{total})',
});

type M = ReturnType<typeof useMessages<typeof MSG['en']>>;
const LEVEL_COLOR: Record<Level, string | undefined> = { strong: 'green', moderate: 'blue', weak: 'gold', none: undefined };
const pct = (ratio: number) => Math.round(ratio * 100);

function criterionText(m: M, c: Criterion): string {
  const key = `c_${c.id}` as Parameters<M>[0];
  try { return m(key, { count: c.evidence.count ?? 0, total: c.evidence.total ?? 0 }); } catch { return c.id; }
}

function WhyModal({ scope, result, onClose }: { scope: ScopeResult; result: StyleResult; onClose: () => void }) {
  const m = useMessages(MSG);
  const groups: [string, Criterion[]][] = [[m('required'), result.criteria.filter(c => c.required)], [m('supporting'), result.criteria.filter(c => !c.required)]];
  return <Modal open onCancel={onClose} footer={<Button onClick={onClose}>{m('close')}</Button>} width={640}
    title={m('whyTitle', { scope: scope.name ? `${scope.name} · ` : '', style: m(`s_${result.style}` as Parameters<M>[0]) })}>
    <p className="mb-3 text-sm text-[var(--at-muted)]">{m(`d_${result.style}` as Parameters<M>[0])}</p>
    <p className="mb-3 text-xs text-[var(--at-muted)]">{m('whyIntro')}</p>
    {groups.map(([title, list]) => list.length > 0 && <section key={title} className="mb-3">
      <h4 className="mb-1 text-xs font-medium uppercase tracking-wider text-[var(--at-muted)]">{title}</h4>
      <ul className="space-y-1.5">{list.map(c => <li key={c.id} className="flex gap-2 text-sm">
        <span className={`mt-0.5 shrink-0 ${c.met ? 'text-green-600' : 'text-[var(--at-muted)]'}`} aria-label={c.met ? '✓' : '✗'}>{c.met ? <Check size={15} /> : <X size={15} />}</span>
        <span>
          <span className={c.met ? '' : 'text-[var(--at-muted)]'}>{criterionText(m, c)}</span>
          {!!c.evidence.examples?.length && <span className="mt-0.5 block font-mono text-[11px] text-[var(--at-muted)]">{m('examples')} {c.evidence.examples.join(' · ')}</span>}
        </span>
      </li>)}</ul>
    </section>)}
    <p className="mt-4 border-t border-[var(--at-line)] pt-3 text-xs text-[var(--at-muted)]">{m('disclaimer')}</p>
  </Modal>;
}

/** The layers of one part of the repository, outside first, with the heaviest dependencies between them. */
function LayerFlow({ scope }: { scope: ScopeResult }) {
  const m = useMessages(MSG);
  const { layers, edges } = layerFlow(scope);
  if (!layers.length) return null;
  const label = (l: Layer) => m(`l_${l}` as Parameters<M>[0]);
  return <div className="space-y-1.5">
    <div className="flex flex-wrap items-center gap-1.5" aria-label={m('layers')}>
      {layers.map(l => <Tooltip key={l.layer} title={l.folders.join(', ')}>
        <span className="rounded-md border border-[var(--at-line)] bg-[var(--at-panel)] px-2 py-0.5 text-xs">
          {label(l.layer)} <span className="text-[var(--at-muted)]">· {m('files', { count: l.files })}</span>
        </span>
      </Tooltip>)}
    </div>
    {edges.length > 0 && <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-[var(--at-muted)]" aria-label={m('depsTitle')}>
      {edges.map(e => <li key={`${e.from}>${e.to}`} className="flex items-center gap-1">
        {label(e.from)} <ArrowRight size={11} aria-hidden="true" /> {label(e.to)} <span>({m('deps', { count: e.count })})</span>
      </li>)}
    </ul>}
  </div>;
}

function ScopeSummary({ scope, multiple, threshold }: { scope: ScopeResult; multiple: boolean; threshold: number }) {
  const m = useMessages(MSG);
  const [why, setWhy] = useState<StyleResult | null>(null);
  const { confirmed, possible } = shownStyles(scope);
  const main = confirmed[0] ?? possible[0] ?? null;
  const others = (confirmed.length ? confirmed : possible).slice(1);
  const styleName = (s: Style) => m(`s_${s}` as Parameters<M>[0]);
  return <div className="min-w-0 flex-1 space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {multiple && <span className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--at-muted)]">{scope.name}</span>}
      {main ? <>
        <span className="text-base font-semibold text-[var(--at-text-strong)]">{styleName(main.style)}</span>
        <Tag color={LEVEL_COLOR[main.level]}>{m(`level_${main.level}` as Parameters<M>[0])}</Tag>
        <Button size="small" type="link" icon={<CircleHelp size={13} />} className="!px-0" onClick={() => setWhy(main)}>{m('why')}</Button>
      </> : <span className="text-base font-semibold text-[var(--at-text-strong)]">{m('notDetected')}</span>}
    </div>
    <p className="max-w-3xl text-xs leading-relaxed text-[var(--at-muted)]">{main ? m(`d_${main.style}` as Parameters<M>[0]) : m('notDetectedWhy')}</p>
    {others.length > 0 && <p className="text-xs text-[var(--at-muted)]">{m.rich('also', { list: <span key="l">{others.map((s, i) => <span key={s.style}>{i ? ', ' : ''}<button type="button" className="text-[var(--at-link)] hover:underline" onClick={() => setWhy(s)}>{styleName(s.style)}</button> ({m(`level_${s.level}` as Parameters<M>[0])})</span>)}</span> })}</p>}
    {scope.coverage.ratio < threshold && <p className="text-xs text-amber-600">{m('coverageLow', { pct: pct(scope.coverage.ratio) })}</p>}
    <LayerFlow scope={scope} />
    {why && <WhyModal scope={scope} result={why} onClose={() => setWhy(null)} />}
  </div>;
}

/**
 * The summary strip: which view is drawn (and whether it is fact or inference), where it comes from, and what
 * architecture the code shows, per part of the repository (a back end and a front end are told apart).
 */
export default function ArchitectureSummary({ overview, source, onSource, hasComponents, onGroup }: {
  overview: ArchitectureOverview;
  source: ViewSource;
  onSource: (source: ViewSource) => void;
  hasComponents: boolean;
  /** Offered to maintainers while the snapshot has no components yet. */
  onGroup?: { run: () => void; busy: boolean };
}) {
  const m = useMessages(MSG);
  const [open, setOpen] = useState(true);
  const { identification, snapshot } = overview;
  const scopes = identification.scopes;
  const threshold = identification.thresholds.weakBelowCoverage;
  return <section aria-label={m('whatIs')} className="shrink-0 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 py-2.5">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--at-muted)]">{m('whatIs')}</h2>
      <Segmented size="small" value={source} onChange={value => onSource(value as ViewSource)} options={[
        { value: 'folder', label: <Tooltip title={m('folderHint')}><span>{m('folderView')} <span className="font-mono text-[10px] opacity-70">{m('folderTag')}</span></span></Tooltip> },
        { value: 'components', disabled: !hasComponents, label: <Tooltip title={hasComponents ? m('componentsHint') : m('noComponents')}><span>{m('componentsView')} <span className="font-mono text-[10px] opacity-70">{m('componentsTag')}</span></span></Tooltip> },
      ]} />
      <span className="text-xs text-[var(--at-muted)]">{m.rich('source', { hash: <code key="h">{snapshot.hash}</code>, date: formatDate(snapshot.date) })}</span>
      <span className="text-xs text-[var(--at-muted)]">· {m('coverage', { pct: pct(identification.coverage.ratio) })}</span>
      {onGroup && <Tooltip title={m('groupTip')}><Button size="small" loading={onGroup.busy} disabled={onGroup.busy} onClick={onGroup.run}>{m('group')}</Button></Tooltip>}
      <Button size="small" type="text" className="ml-auto" aria-expanded={open} aria-label={open ? m('hide') : m('show')} icon={open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} onClick={() => setOpen(v => !v)} />
    </div>
    {open && <div className="mt-2 flex flex-col gap-4 lg:flex-row">
      {scopes.length
        ? scopes.map(scope => <ScopeSummary key={scope.scope || 'root'} scope={scope} multiple={scopes.length > 1} threshold={threshold} />)
        : <p className="text-sm text-[var(--at-muted)]">{m('notDetectedWhy')}</p>}
    </div>}
  </section>;
}
