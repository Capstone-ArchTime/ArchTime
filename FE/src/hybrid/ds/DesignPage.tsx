import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, Button, Drawer, Dropdown, Input, Modal, Select, Switch, Table, Tabs, Tooltip } from 'antd';
import { ArrowRight, List, Search } from 'lucide-react';
import { defineMessages, useMessages } from '@/i18n/define';
import { localizeContainerView } from '@/features/c4/localize';
import { useThemeDefinition } from '@/features/ui-theme';
import { buildLine } from '@/features/c4/timeline';
import type { ContainerView } from '@/features/c4/types';
import Art from '../assets/Art';
import { ART } from '../assets/registry';
import { samplePoints, sampleSource } from '../data/sample';
import { boxOf, drawingOf, type Card } from '../lib/drawing';
import Timeline from '../parts/Timeline';
import { useSay } from '../parts/useSay';
import { pairsOf } from './contrast';
import HybridTheme from './HybridTheme';
import NodeCard from './NodeCard';
import { EXTRA, HYBRID } from './theme';
import { Action, Badge, Notice, Reading, Segmented, StateNote, type Tone } from './ui';

const D = defineMessages({
  title: 'Hybrid design system', intro: 'Every piece the three preview pages are made of, drawn by the same code. Buttons, inputs, menus and dialogs of the app stay antd’s and wear the same tokens.',
  dark: 'Dark', light: 'Light', colours: 'Colours', contrast: 'Contrast', type: 'Type', actions: 'Buttons', antd: 'antd in the same tokens', status: 'Status and notices', shell: 'Navigation', states: 'Empty, reading, failed', nodes: 'Architecture parts', time: 'Timeline', art: 'Pictures',
  worst: 'Lowest: {what}, {ratio}:1 (needs {least}:1). {n} pairs checked, {bad} under.', sample: 'Sample data', main: 'Main action', normal: 'Action', quiet: 'Quiet', disabled: 'Disabled', openModal: 'Open a dialog', openDrawer: 'Open a panel', search: 'Search', pick: 'Choose a workspace',
  info: 'Up to 46 commits between them were not analysed.', bad: 'The architecture could not be read.', ok: 'Saved.', reading: 'Reading 5efb9b8…', empty: 'No architecture yet', emptyBody: 'It appears here once the repository is analysed.', failed: 'Could not be read', failedBody: 'The drawing shown before was put away, so it is not taken for this commit.', retry: 'Try again',
  same: 'As it was', added: 'Came', removed: 'Went', modified: 'Changed inside', selected: 'Selected', dim: 'Out of focus', hub: 'Most links', group: 'Group',
  h1: 'Page heading', h2: 'Section heading', body: 'Body text, 14 px. A change is always said in words as well as in colour.', small: 'Secondary text, 13 px', mono: 'src/hybrid/lib/changes.ts:14', overlay: 'Overlay', side: 'Side by side', hint: 'Press Tab to see the focus ring.',
}, {
  title: 'Design system Hybrid', intro: 'Mọi thành phần của ba màn hình preview, vẽ bằng đúng mã đang dùng. Nút, ô nhập, menu và hộp thoại của ứng dụng vẫn là antd, mặc cùng bộ token.',
  dark: 'Tối', light: 'Sáng', colours: 'Màu', contrast: 'Tương phản', type: 'Chữ', actions: 'Nút', antd: 'antd với cùng token', status: 'Trạng thái và thông báo', shell: 'Điều hướng', states: 'Trống, đang đọc, lỗi', nodes: 'Các phần của kiến trúc', time: 'Trục thời gian', art: 'Hình ảnh',
  worst: 'Thấp nhất: {what}, {ratio}:1 (cần {least}:1). Đã kiểm {n} cặp, {bad} cặp chưa đạt.', sample: 'Dữ liệu mẫu', main: 'Hành động chính', normal: 'Hành động', quiet: 'Phụ', disabled: 'Không dùng được', openModal: 'Mở hộp thoại', openDrawer: 'Mở ngăn bên', search: 'Tìm kiếm', pick: 'Chọn không gian',
  info: 'Tới 46 commit ở giữa chưa được phân tích.', bad: 'Không đọc được kiến trúc.', ok: 'Đã lưu.', reading: 'Đang đọc 5efb9b8…', empty: 'Chưa có kiến trúc', emptyBody: 'Kiến trúc sẽ hiện ở đây khi repository được phân tích.', failed: 'Không đọc được', failedBody: 'Bản vẽ trước đó đã được cất đi để không bị nhầm là của commit này.', retry: 'Thử lại',
  same: 'Như cũ', added: 'Thêm', removed: 'Bớt', modified: 'Đổi bên trong', selected: 'Đang chọn', dim: 'Ngoài tiêu điểm', hub: 'Nhiều liên kết nhất', group: 'Nhóm',
  h1: 'Tiêu đề trang', h2: 'Tiêu đề mục', body: 'Chữ thường, 14 px. Mọi thay đổi đều được nói bằng chữ, không chỉ bằng màu.', small: 'Chữ phụ, 13 px', mono: 'src/hybrid/lib/changes.ts:14', overlay: 'Chồng lớp', side: 'Song song', hint: 'Nhấn Tab để thấy viền focus.',
});

const SWATCHES = ['floor-color', 'sidebar', 'panel', 'panel-2', 'line', 'line-strong', 'text', 'muted', 'link', 'accent', 'fill', 'fill-hover', 'on-fill', 'success', 'danger', 'warn'] as const;
const Block = ({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) => <section className={`hy-panel min-w-0 p-5 ${wide ? 'lg:col-span-2' : ''}`}><h2 className="mb-4 text-lg font-semibold">{title}</h2>{children}</section>;
const Swatch = ({ name, value }: { name: string; value: string }) => <li className="min-w-0"><span className="block h-10 rounded-md border border-[var(--at-overlay-edge)]" style={{ background: value }} /><span className="mt-1 block truncate text-xs">{name}</span><span className="hy-mono block truncate text-[11px] text-[var(--at-muted)]">{value}</span></li>;

/** The whole look on one page, from the code the preview runs on. */
export default function DesignPage() {
  const m = useMessages(D), say = useSay(), page = useThemeDefinition().tokens['color-scheme'];
  const [tone, setTone] = useState<'dark' | 'light'>(page);
  const [modal, setModal] = useState(false), [drawer, setDrawer] = useState(false), [view, setView] = useState<'overlay' | 'side'>('overlay');
  const [data, setData] = useState<ContainerView>(), [chosen, setChosen] = useState<string>();
  const [at, setAt] = useState(12), line = useMemo(() => buildLine(samplePoints, []), []);
  useEffect(() => { let live = true; void sampleSource.getContainers('sample', samplePoints[19].id).then(r => { if (live && 'data' in r) setData(r.data); }); return () => { live = false; }; }, []);
  const cards = useMemo(() => (data ? drawingOf(localizeContainerView(data, m.language), say, { aspect: 2, maxParts: 20, maxWires: 40, all: true, gather: true }).cards : []), [data, say, m.language]);
  const checks = useMemo(() => pairsOf(tone), [tone]), worst = [...checks].sort((a, b) => a.ratio / a.least - b.ratio / b.least)[0];
  // The sample has too few services to be put together by itself: shown here with what it has.
  const outs = cards.filter(c => c.outside), group: Card | undefined = cards.find(c => c.group) ?? (outs[0] && { ...outs[0], id: 'group', name: say.outside(outs.length), group: outs });
  const plain = cards.find(c => c.kind === 'datastore'), shown: [string, Card | undefined, { selected?: boolean; dim?: boolean }][] = [
    [m('same'), plain, {}], [m('added'), plain && { ...plain, change: 'added' }, {}], [m('removed'), plain && { ...plain, change: 'removed' }, {}], [m('modified'), plain && { ...plain, change: 'modified' }, {}],
    [m('selected'), plain, { selected: true }], [m('dim'), plain, { dim: true }], [m('hub'), cards.find(c => c.hub), {}], [m('group'), group, {}]];
  const tones: [Tone, string][] = [['neutral', m('same')], ['success', m('added')], ['danger', m('removed')], ['warn', m('modified')], ['accent', m('selected')]];

  return <HybridTheme tone={tone} className="h-dvh overflow-y-auto" data-design={tone}><main className="mx-auto max-w-[1360px] px-6 py-7">
    <header className="mb-6 flex flex-wrap items-start gap-4"><div className="min-w-0 flex-1"><h1>{m('title')}</h1><p className="mt-1 max-w-3xl text-[var(--at-muted)]">{m('intro')}</p></div>
      <Segmented label={m('colours')} value={tone} onChange={setTone} options={[{ value: 'dark', label: m('dark') }, { value: 'light', label: m('light') }]} /></header>
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title={m('colours')} wide><ul className="grid grid-cols-4 gap-3 sm:grid-cols-8">{SWATCHES.map(k => <Swatch key={k} name={k} value={HYBRID[tone].tokens[k]} />)}</ul>
        <ul className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-11">{Object.entries(EXTRA[tone]).map(([k, v]) => <Swatch key={k} name={k} value={v} />)}</ul>
        <p className="mt-4 text-[13px] text-[var(--at-muted)]" data-contrast={checks.filter(c => c.ratio < c.least).length}>{m('worst', { what: worst.what, ratio: worst.ratio.toFixed(2), least: worst.least, n: checks.length, bad: checks.filter(c => c.ratio < c.least).length })}</p></Block>
      <Block title={m('type')}><p className="text-[30px] font-bold leading-tight">{m('h1')}</p><p className="mt-2 text-lg font-semibold">{m('h2')}</p><p className="mt-2">{m('body')}</p><p className="mt-1.5 text-[13px] text-[var(--at-muted)]">{m('small')}</p><p className="hy-mono mt-1.5 text-xs">{m('mono')}</p></Block>
      <Block title={m('actions')}><div className="flex flex-wrap items-center gap-2.5"><Action kind="main">{m('main')}<ArrowRight size={17} aria-hidden /></Action><Action>{m('normal')}</Action><Action kind="quiet"><List size={16} aria-hidden />{m('quiet')}</Action><Action kind="main" disabled>{m('disabled')}</Action><Action size="s">{m('normal')}</Action><Action size="s" icon aria-label={m('search')}><Search size={15} aria-hidden /></Action></div>
        <div className="mt-4"><Segmented label={m('actions')} value={view} onChange={setView} options={[{ value: 'overlay', label: m('overlay') }, { value: 'side', label: m('side') }]} /></div><p className="mt-3 text-[13px] text-[var(--at-muted)]">{m('hint')}</p></Block>
      <Block title={m('antd')} wide><div className="flex flex-wrap items-center gap-3"><Button type="primary" onClick={() => setModal(true)}>{m('openModal')}</Button><Button onClick={() => setDrawer(true)}>{m('openDrawer')}</Button><Input aria-label={m('search')} placeholder={m('search')} style={{ width: 200 }} /><Select aria-label={m('pick')} placeholder={m('pick')} style={{ width: 210 }} options={[{ value: 'a', label: 'ArchTime' }, { value: 'b', label: 'acme-cli' }]} />
        <Dropdown menu={{ items: [{ key: '1', label: 'ArchTime' }, { key: '2', label: 'acme-cli' }] }} trigger={['click']}><Button>{m('normal')}</Button></Dropdown><Tooltip title={m('hint')}><Button type="text">{m('quiet')}</Button></Tooltip><Switch defaultChecked aria-label={m('normal')} /></div>
        <Tabs className="!mt-3" items={[{ key: 'a', label: m('added') }, { key: 'b', label: m('removed') }]} /><Table size="small" pagination={false} rowKey="k" columns={[{ title: m('nodes'), dataIndex: 'k' }, { title: m('status'), dataIndex: 'v' }]} dataSource={[{ k: 'Backend API', v: m('modified') }, { k: 'MongoDB', v: m('same') }]} />
        <Modal open={modal} onCancel={() => setModal(false)} onOk={() => setModal(false)} title={m('openModal')}>{m('body')}</Modal><Drawer open={drawer} onClose={() => setDrawer(false)} title={m('openDrawer')}>{m('body')}</Drawer></Block>
      <Block title={m('status')}><div className="flex flex-wrap gap-2">{tones.map(([t, w]) => <Badge key={t} tone={t}>{w}</Badge>)}</div><div className="mt-4 space-y-2"><Notice tone="warn">{m('info')}</Notice><Notice tone="danger" action={<Action size="s">{m('retry')}</Action>}>{m('bad')}</Notice><Notice tone="success">{m('ok')}</Notice><Alert type="info" showIcon title={m('info')} /></div></Block>
      <Block title={m('states')}><div className="grid gap-4 sm:grid-cols-2"><StateNote art="cloud" title={m('empty')} body={m('emptyBody')} /><StateNote art="server" title={m('failed')} body={m('failedBody')}><Action size="s">{m('retry')}</Action></StateNote></div><div className="mt-2 flex items-center gap-6"><Reading>{m('reading')}</Reading><div className="hy-skeleton h-8 flex-1" /></div></Block>
      <Block title={`${m('nodes')} · ${m('sample')}`} wide><ul className="flex flex-wrap items-start gap-6">{shown.map(([name, card, o]) => card && <li key={name}><NodeCard card={card} box={boxOf(card, 'large')} size="large" expert={false} showSame="edge" selected={!!o.selected || chosen === name} dim={!!o.dim} onSelect={() => setChosen(chosen === name ? undefined : name)} /><p className="mt-2 text-xs text-[var(--at-muted)]">{name}</p></li>)}</ul></Block>
      <section className="min-w-0 lg:col-span-2"><h2 className="mb-3 text-lg font-semibold">{m('time')} · {m('sample')}</h2><Timeline line={line} months={[]} value={{ kind: 'point', at }} onChange={v => { if (v.kind === 'point') setAt(v.at); }} playing={false} onPlay={() => {}} expert={false} /></section>
      <Block title={m('art')} wide><ul className="grid grid-cols-4 gap-4 sm:grid-cols-8 lg:grid-cols-11">{ART.map(a => <li key={a} className="flex flex-col items-center text-center"><Art name={a} size={64} /><span className="mt-1 text-xs text-[var(--at-muted)]">{a}</span></li>)}</ul></Block>
    </div></main></HybridTheme>;
}
