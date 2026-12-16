import { useEffect, useState } from 'react';
import { Alert, Button, Popconfirm, Tag, Tooltip } from 'antd';
import { ChevronDown, ChevronUp, FolderTree, Sparkles } from 'lucide-react';
import type { ArchitectureOverview, Level } from '@/features/architecture/overview';
import { architectureModels, drawnArrows } from '@/features/architecture/model-view';
import type { ArrowStatus, ModelArrow, ModelRegion, ModelShape, PatternStyle, RegionId, ScopeModel } from '@/features/architecture/model-view';
import { aiScopeModel, drawnAiSystem } from '@/features/architecture/ai-reading';
import type { AiModelChoice, AiReading, AiSystem } from '@/features/architecture/ai-reading';
import { getAiReading, runAiReading } from '@/features/architecture/api';
import { defineMessages, useMessages } from '@/i18n/define';
import { ARCH_MSG } from './architecture-messages';

// The architecture in the shape of its pattern (see model-view.ts): rings for Clean Architecture, a hexagon for
// ports and adapters, stacked layers, an MVC triangle. Boxes are the layers ArchTime found from folder names; arrows
// are the imports between them, green where the pattern allows them and red where they go against it.

const MSG = defineMessages({
  title: 'The architecture as its pattern', hint: 'Each part of the pattern holds the folders ArchTime filed under it; arrows count the imports between parts.',
  ok: 'allowed direction', against: 'against the pattern', neutral: 'no rule', imports: '{count} imports', imports_one: '1 import', files: '{count} files', files_one: '1 file', empty: 'none found',
  outside: 'Not part of the pattern: {list}.', placed: '{placed} of {files} files sit in the drawing.', noPattern: 'No pattern recognised: layers in reading order.', openFolders: 'Open the folder view',
  r_frameworks: 'Frameworks & Drivers', r_adapters: 'Interface Adapters', r_usecases: 'Use Cases', r_entities: 'Entities',
  r_driving: 'Driving adapters', r_driven: 'Driven adapters', r_ports: 'Application & ports', r_core: 'Business model',
  r_presentation: 'Presentation', r_application: 'Application', r_domain: 'Domain', r_infrastructure: 'Infrastructure',
  r_controller: 'Controller', r_view: 'View', r_model: 'Model', r_pages: 'Pages', r_components: 'Components', r_state: 'State & logic', r_shared: 'Shared',
  r_gateway: 'Gateway', r_services: 'Services', r_modules: 'Modules', r_producers: 'Event producers', r_events: 'Events & bus', r_consumers: 'Event consumers', r_plugins: 'Plug-ins',
  s_microservices: 'Microservices', 's_event-driven': 'Event-driven', s_microkernel: 'Microkernel (plug-ins)', s_unclear: 'No clear pattern',
  sameRow: 'Imports between boxes of the same row: {list}.',
  hidden: '{count} more arrows are not drawn: {list}.', hidden_one: '1 more arrow is not drawn: {list}.',
  aiTitle: 'AI reading', aiTag: 'INFERENCE', aiRun: 'Identify with AI', aiRerun: 'Ask again', aiShow: 'Show the reading', aiHide: 'Hide the reading', aiRunning: 'The AI is reading the folders. A local model can take a few minutes…',
  aiWhat: 'The AI sees folder names and import counts only, never the source code; a model on this server\'s own network is preferred. It is an inference to compare with the rule-based result below, not a replacement for it.',
  aiNone: 'No AI reading for this snapshot yet.', aiNoneReader: 'A project manager can ask for one.', aiNoModel: 'No AI model is available for this workspace. An administrator can add one, preferably on the server\'s own network (for example a model served by Ollama).',
  aiBy: '{model} · {time}', aiWillUse: 'Uses {model}', aiLoadError: 'Could not load the AI reading.',
  aiWillUseExternal: 'Uses {model} at {host}, outside this server\'s network: only folder names and import counts are sent.',
  aiSendTitle: 'Send folder names to an external model?', aiSendText: '{model} runs at {host}, outside this server\'s network. ArchTime sends it the folder names, file counts and import counts of this snapshot, never source code.',
  aiSendOk: 'Send', aiSendCancel: 'Cancel', aiNoAnswer: 'The model gave no usable answer. Try again or choose another model.', aiBusy: 'The AI is already reading this snapshot.',
  conf_high: 'AI confidence: high', conf_medium: 'AI confidence: medium', conf_low: 'AI confidence: low',
  conf_lowered: 'Confidence: low (checked by ArchTime)',
  conf_why: 'The AI said "{claimed}", but {reasons}.', conf_claimed_high: 'high', conf_claimed_medium: 'medium',
  'cr_no-evidence': 'none of the folders it gave as evidence is in the code', 'cr_low-placement': 'it placed fewer than half of the files in the pattern',
  'cr_against-imports': 'most imports between the parts go against the pattern',
  agree: 'Matches the rule-based result', disagree: 'Differs from the rules ({rule})', noRule: 'The rules found no pattern here',
  ruleParts: 'The rules read this as {count} parts: compare each one below',
  evidence: 'Why the AI thinks so', drawing: 'Drawn as the AI reads it',
  f_dropped: 'The AI named {count} folders that are not in the code ({examples}); they were left out.',
  f_dropped_one: 'The AI named 1 folder that is not in the code ({examples}); it was left out.',
  f_against: '{count} of {total} imports between the parts go against this pattern, e.g. {examples}.',
  f_low: 'The AI placed only {count} of {total} files in the pattern.',
  f_overlap: 'The AI put {count} folders in two parts; the first was kept.',
}, {
  title: 'Kiến trúc theo mô hình', hint: 'Mỗi phần của mô hình gồm các thư mục ArchTime xếp vào đó; mũi tên đếm số import giữa các phần.',
  ok: 'đúng chiều', against: 'ngược mô hình', neutral: 'không có quy tắc', imports: '{count} import', files: '{count} tệp', empty: 'không có',
  outside: 'Ngoài mô hình: {list}.', placed: '{placed}/{files} tệp nằm trong hình.', noPattern: 'Chưa nhận ra mô hình: các lớp xếp theo thứ tự đọc.', openFolders: 'Mở chế độ theo thư mục',
  r_frameworks: 'Framework & hạ tầng', r_adapters: 'Bộ chuyển đổi (controller, gateway)', r_usecases: 'Use case', r_entities: 'Thực thể',
  r_driving: 'Adapter phía vào', r_driven: 'Adapter phía ra', r_ports: 'Ứng dụng & cổng', r_core: 'Mô hình nghiệp vụ',
  r_presentation: 'Trình bày', r_application: 'Ứng dụng', r_domain: 'Miền nghiệp vụ', r_infrastructure: 'Hạ tầng',
  r_controller: 'Controller', r_view: 'View', r_model: 'Model', r_pages: 'Trang', r_components: 'Component', r_state: 'Trạng thái & logic', r_shared: 'Dùng chung',
  r_gateway: 'Cổng (gateway)', r_services: 'Dịch vụ', r_modules: 'Module', r_producers: 'Nơi phát sự kiện', r_events: 'Sự kiện & bus', r_consumers: 'Nơi nhận sự kiện', r_plugins: 'Plug-in',
  s_microservices: 'Microservices', 's_event-driven': 'Hướng sự kiện (event-driven)', s_microkernel: 'Microkernel (plug-in)', s_unclear: 'Không rõ mô hình',
  sameRow: 'Import giữa các hộp cùng hàng: {list}.',
  hidden: 'Còn {count} mũi tên không vẽ: {list}.',
  aiTitle: 'Nhận định của AI', aiTag: 'SUY LUẬN', aiRun: 'Nhận diện bằng AI', aiRerun: 'Hỏi lại', aiShow: 'Xem kết quả', aiHide: 'Ẩn kết quả', aiRunning: 'AI đang đọc cấu trúc thư mục. Model nội bộ có thể mất vài phút…',
  aiWhat: 'AI chỉ thấy tên thư mục và số lượng import, không thấy mã nguồn; model chạy trong mạng nội bộ của máy chủ được ưu tiên. Đây là suy luận để đối chiếu với kết quả theo quy tắc bên dưới, không thay thế kết quả đó.',
  aiNone: 'Chưa có nhận định AI cho snapshot này.', aiNoneReader: 'Người quản lý dự án có thể chạy nhận diện.', aiNoModel: 'Không gian làm việc này chưa có model AI nào dùng được. Quản trị viên có thể thêm một model, tốt nhất là chạy trong mạng nội bộ (ví dụ model chạy bằng Ollama).',
  aiBy: '{model} · {time}', aiWillUse: 'Dùng {model}', aiLoadError: 'Không tải được nhận định AI.',
  aiWillUseExternal: 'Dùng {model} tại {host}, ngoài mạng của máy chủ: chỉ gửi tên thư mục và số lượng import.',
  aiSendTitle: 'Gửi tên thư mục cho model bên ngoài?', aiSendText: '{model} chạy tại {host}, ngoài mạng của máy chủ. ArchTime gửi cho model này tên thư mục, số tệp và số lượng import của snapshot, không gửi mã nguồn.',
  aiSendOk: 'Gửi', aiSendCancel: 'Hủy', aiNoAnswer: 'Model không đưa ra câu trả lời dùng được. Hãy thử lại hoặc chọn model khác.', aiBusy: 'AI đang đọc snapshot này rồi.',
  conf_high: 'AI tự đánh giá: chắc chắn', conf_medium: 'AI tự đánh giá: khá chắc', conf_low: 'AI tự đánh giá: chưa chắc',
  conf_lowered: 'Độ tin cậy: thấp (ArchTime đã kiểm)',
  conf_why: 'AI tự đánh giá "{claimed}", nhưng {reasons}.', conf_claimed_high: 'chắc chắn', conf_claimed_medium: 'khá chắc',
  'cr_no-evidence': 'không thư mục nào AI nêu làm bằng chứng có trong mã', 'cr_low-placement': 'AI xếp chưa tới một nửa số tệp vào mô hình',
  'cr_against-imports': 'phần lớn import giữa các phần đi ngược mô hình',
  agree: 'Khớp với kết quả theo quy tắc', disagree: 'Khác quy tắc ({rule})', noRule: 'Quy tắc chưa nhận ra mô hình ở phần này',
  ruleParts: 'Quy tắc chia phần này thành {count} phần: hãy đối chiếu từng phần bên dưới',
  evidence: 'Vì sao AI cho là vậy', drawing: 'Hình theo nhận định của AI',
  f_dropped: 'AI nêu {count} thư mục không có trong mã ({examples}); đã bỏ qua.',
  f_against: '{count}/{total} import giữa các phần đi ngược mô hình này, ví dụ {examples}.',
  f_low: 'AI chỉ xếp được {count}/{total} tệp vào mô hình.',
  f_overlap: 'AI xếp {count} thư mục vào hai phần; giữ phần đầu tiên.',
});
type M = ReturnType<typeof useMessages<typeof MSG['en']>>;
type A = ReturnType<typeof useMessages<typeof ARCH_MSG['en']>>;

const COLORS = ['#60a5fa', '#34d399', '#fb7185', '#fbbf24', '#a78bfa', '#94a3b8'];
const ARROW: Record<ArrowStatus, string> = { ok: '#22c55e', against: '#ef4444', neutral: '#94a3b8' };
const LEVEL_COLOR: Record<Level, string | undefined> = { strong: 'green', moderate: 'blue', weak: 'gold', none: undefined };
const TEXT = { fill: 'var(--at-text)' };
const MUTED = { fill: 'var(--at-muted)' };

function regionName(m: M, a: A, id: RegionId): string {
  if (id.startsWith('layer:')) return a(`l_${id.slice(6)}` as Parameters<A>[0]);
  // One box per folder (a service, a module, a plug-in) is named after its folder.
  if (id.includes(':')) return id.slice(id.indexOf(':') + 1).split('/').pop() || id;
  return m(`r_${id}` as Parameters<M>[0]);
}

function styleName(m: M, a: A, style: PatternStyle | 'unclear' | null): string {
  if (!style || style === 'unclear') return m('s_unclear');
  if (style === 'microservices' || style === 'event-driven' || style === 'microkernel') return m(`s_${style}`);
  return a(`s_${style}` as Parameters<A>[0]);
}

/** Arrow heads, one per colour, so each drawing can be exported or printed on its own. */
function Defs({ id }: { id: string }) {
  return <defs>{(Object.keys(ARROW) as ArrowStatus[]).map(s => <marker key={s} id={`${id}-${s}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
    <path d="M0,1 L10,5 L0,9 Z" fill={ARROW[s]} /></marker>)}</defs>;
}

function ArrowPath({ d, arrow, id, label, at }: { d: string; arrow: ModelArrow; id: string; label: string; at: { x: number; y: number } }) {
  return <g>
    <title>{label}</title>
    <path d={d} fill="none" stroke={ARROW[arrow.status]} strokeWidth={2} markerEnd={`url(#${id}-${arrow.status})`} />
    <g transform={`translate(${at.x},${at.y})`}>
      <rect x={-15} y={-9} width={30} height={17} rx={8} fill="var(--at-panel)" stroke={ARROW[arrow.status]} />
      <text textAnchor="middle" y={4} fontSize={11} fontWeight={600} style={TEXT}>{arrow.count}</text>
    </g>
  </g>;
}

/** A region's name and size, with its folders on hover; an empty region says so instead of vanishing. */
function Label({ x, y, region, name, m, anchor = 'middle' }: { x: number; y: number; region: ModelRegion; name: string; m: M; anchor?: 'start' | 'middle' }) {
  return <g>
    <title>{region.folders.length ? `${name}\n${region.folders.join('\n')}` : name}</title>
    <text x={x} y={y} textAnchor={anchor} fontSize={13} fontWeight={700} style={region.files ? TEXT : MUTED}>{name}</text>
    <text x={x} y={y + 15} textAnchor={anchor} fontSize={11} style={MUTED}>{region.files ? m('files', { count: region.files }) : m('empty')}</text>
  </g>;
}

const arrowText = (m: M, a: A, arrow: ModelArrow) => `${regionName(m, a, arrow.from)} → ${regionName(m, a, arrow.to)}: ${m('imports', { count: arrow.count })} (${m(arrow.status)})`;

function Rings({ model, id, m, a }: { model: ScopeModel; id: string; m: M; a: A }) {
  const size = 480, c = size / 2;
  const radii = [230, 172, 116, 60];
  const rank = new Map(model.regions.map((r, i) => [r.id, i]));
  const mid = (i: number) => (radii[i] + radii[i + 1]) / 2;
  const { shown } = drawnArrows(model);
  const inward = shown.filter(x => x.status !== 'against');
  const outward = shown.filter(x => x.status === 'against');
  // Rows across the middle, below the ring names; an arrow runs from the edge of one ring to the edge of the other.
  const lane = (k: number, n: number) => c + 30 + (k - (n - 1) / 2) * 30;
  return <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full max-w-[480px]" role="img" aria-label={model.name}>
    <Defs id={id} />
    {model.regions.map((r, i) => <circle key={r.id} cx={c} cy={c} r={radii[i]} fill={COLORS[i]} fillOpacity={r.files ? 0.2 : 0.05} stroke={COLORS[i]} strokeOpacity={r.files ? 0.9 : 0.4} strokeDasharray={r.files ? undefined : '5 4'} strokeWidth={1.5} />)}
    {model.regions.map((r, i) => <Label key={r.id} x={c} y={i === radii.length - 1 ? c - 4 : c - mid(i) - 6} region={r} name={regionName(m, a, r.id)} m={m} />)}
    {inward.map((x, k) => {
      const y = lane(k, inward.length), from = c - radii[rank.get(x.from)!] + 4, to = c - radii[rank.get(x.to)!] + 3;
      return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={`M${from},${y} L${to},${y}`} at={{ x: (from + to) / 2, y: y - 1 }} label={arrowText(m, a, x)} />;
    })}
    {outward.map((x, k) => {
      const y = lane(k, outward.length), from = c + radii[rank.get(x.from)!] - 4, to = c + radii[rank.get(x.to)!] - 10;
      return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={`M${from},${y} L${to},${y}`} at={{ x: (from + to) / 2, y: y - 1 }} label={arrowText(m, a, x)} />;
    })}
  </svg>;
}

function Hexagon({ model, id, m, a }: { model: ScopeModel; id: string; m: M; a: A }) {
  const w = 720, h = 400, cx = w / 2, cy = h / 2, R = 150, r = 82;
  const hex = (s: number) => [0, 60, 120, 180, 240, 300].map(d => `${cx + s * Math.cos((d * Math.PI) / 180)},${cy + s * Math.sin((d * Math.PI) / 180)}`).join(' ');
  // A part with no folder is drawn empty (dashed, saying so) rather than breaking the drawing.
  const region = (rid: RegionId): ModelRegion => model.regions.find(x => x.id === rid) ?? { id: rid, layers: [], files: 0, folders: [], rank: 0 };
  const box = { driving: { x: 10, y: cy - 45, w: 130, h: 90 }, driven: { x: w - 140, y: cy - 45, w: 130, h: 90 } };
  // Where an arrow meets each part: adapters on their inner side, the hexagon on the side facing the other end.
  const point = (rid: RegionId, other: RegionId, dy: number): { x: number; y: number } => {
    if (rid === 'driving') return { x: box.driving.x + box.driving.w, y: cy + dy };
    if (rid === 'driven') return { x: box.driven.x, y: cy + dy };
    const side = other === 'driven' ? 1 : -1;
    if (rid === 'ports') return other === 'core' ? { x: cx, y: cy - R * 0.866 + 6 } : { x: cx + side * (R - 6), y: cy + dy };
    return other === 'ports' ? { x: cx, y: cy - r * 0.866 } : { x: cx + side * (r - 4), y: cy + dy };
  };
  const { shown } = drawnArrows(model);
  // Arrows on the same side of the hexagon get their own rows.
  const rows = new Map<string, number>();
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full max-w-[720px]" role="img" aria-label={model.name}>
    <Defs id={id} />
    {(['driving', 'driven'] as const).map((rid, i) => { const b = box[rid], reg = region(rid); return <g key={rid}>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={10} fill={COLORS[i ? 4 : 0]} fillOpacity={reg.files ? 0.2 : 0.05} stroke={COLORS[i ? 4 : 0]} strokeDasharray={reg.files ? undefined : '5 4'} />
      <Label x={b.x + b.w / 2} y={b.y + 40} region={reg} name={regionName(m, a, rid)} m={m} />
    </g>; })}
    <polygon points={hex(R)} fill={COLORS[1]} fillOpacity={region('ports').files ? 0.18 : 0.05} stroke={COLORS[1]} strokeWidth={1.5} strokeDasharray={region('ports').files ? undefined : '5 4'} />
    <polygon points={hex(r)} fill={COLORS[3]} fillOpacity={region('core').files ? 0.25 : 0.05} stroke={COLORS[3]} strokeWidth={1.5} strokeDasharray={region('core').files ? undefined : '5 4'} />
    <Label x={cx} y={cy + R * 0.866 - 34} region={region('ports')} name={regionName(m, a, 'ports')} m={m} />
    <Label x={cx} y={cy + 4} region={region('core')} name={regionName(m, a, 'core')} m={m} />
    {shown.map(x => {
      if ((x.from === 'driving' && x.to === 'driven') || (x.from === 'driven' && x.to === 'driving')) {
        // Adapter to adapter passes under the hexagon.
        const left = x.from === 'driving';
        const y0 = box.driving.y + box.driving.h, y = h - 16;
        const d = left ? `M${box.driving.x + 65},${y0} V${y} H${box.driven.x + 65} V${y0 + 4}` : `M${box.driven.x + 65},${y0} V${y} H${box.driving.x + 65} V${y0 + 4}`;
        return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={d} at={{ x: cx, y }} label={arrowText(m, a, x)} />;
      }
      const side = x.from === 'driven' || x.to === 'driven' ? 'right' : x.from === 'driving' || x.to === 'driving' ? 'left' : 'inside';
      const k = rows.get(side) ?? 0; rows.set(side, k + 1);
      const dy = (k % 2 ? 1 : -1) * (12 + Math.floor(k / 2) * 26);
      const p = point(x.from, x.to, dy), q = point(x.to, x.from, dy);
      const at = side === 'inside' ? { x: cx + 22, y: (p.y + q.y) / 2 } : { x: (p.x + q.x) / 2, y: p.y };
      return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={`M${p.x},${p.y} L${q.x},${q.y}`} at={at} label={arrowText(m, a, x)} />;
    })}
  </svg>;
}

function Stack({ model, id, m, a }: { model: ScopeModel; id: string; m: M; a: A }) {
  const { shown } = drawnArrows(model);
  const gutter = 36 + shown.length * 22, bandH = 60, gap = 30, w = 580;
  const h = model.regions.length * (bandH + gap) - gap + 20;
  const top = (i: number) => 10 + i * (bandH + gap);
  const index = new Map(model.regions.map((r, i) => [r.id, i]));
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full max-w-[580px]" role="img" aria-label={model.name}>
    <Defs id={id} />
    {model.regions.map((r, i) => <g key={r.id}>
      <rect x={gutter} y={top(i)} width={w - gutter - 10} height={bandH} rx={10} fill={COLORS[i % COLORS.length]} fillOpacity={r.files ? 0.2 : 0.05} stroke={COLORS[i % COLORS.length]} strokeDasharray={r.files ? undefined : '5 4'} />
      <Label x={gutter + 16} y={top(i) + 26} region={r} name={regionName(m, a, r.id)} m={m} anchor="start" />
      {r.folders.length > 0 && <text x={w - 22} y={top(i) + 34} textAnchor="end" fontSize={11} fontFamily="ui-monospace, monospace" style={MUTED}>{r.folders.slice(0, 2).join(' · ').slice(0, 48)}</text>}
    </g>)}
    {shown.map((x, k) => {
      const lx = 18 + k * 22, ya = top(index.get(x.from)!) + bandH / 2 + (k % 2 ? 8 : -8), yb = top(index.get(x.to)!) + bandH / 2 + (k % 2 ? 8 : -8);
      return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={`M${gutter},${ya} H${lx} V${yb} H${gutter - 2}`} at={{ x: lx, y: (ya + yb) / 2 }} label={arrowText(m, a, x)} />;
    })}
  </svg>;
}

function Triangle({ model, id, m, a }: { model: ScopeModel; id: string; m: M; a: A }) {
  const w = 500, h = 320, bw = 150, bh = 70;
  const place: Record<string, { x: number; y: number }> = { controller: { x: w / 2, y: 50 }, view: { x: 95, y: h - 50 }, model: { x: w - 95, y: h - 50 } };
  const edge = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const dx = to.x - from.x, dy = to.y - from.y;
    const t = Math.min(Math.abs(bw / 2 / (dx || 1e-9)), Math.abs(bh / 2 / (dy || 1e-9)));
    return { x: from.x + dx * t, y: from.y + dy * t };
  };
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full max-w-[500px]" role="img" aria-label={model.name}>
    <Defs id={id} />
    {model.regions.map((r, i) => { const p = place[r.id]; return <g key={r.id}>
      <rect x={p.x - bw / 2} y={p.y - bh / 2} width={bw} height={bh} rx={10} fill={COLORS[i]} fillOpacity={r.files ? 0.2 : 0.05} stroke={COLORS[i]} strokeDasharray={r.files ? undefined : '5 4'} />
      <Label x={p.x} y={p.y - 2} region={r} name={regionName(m, a, r.id)} m={m} />
    </g>; })}
    {drawnArrows(model).shown.map(x => {
      const p0 = place[x.from], q0 = place[x.to];
      // Two arrows between the same boxes sit side by side.
      const nx = -(q0.y - p0.y), ny = q0.x - p0.x, len = Math.hypot(nx, ny) || 1, off = 12;
      const p = { x: p0.x + (nx / len) * off, y: p0.y + (ny / len) * off }, q = { x: q0.x + (nx / len) * off, y: q0.y + (ny / len) * off };
      const s = edge(p, q), e = edge(q, p);
      return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={`M${s.x},${s.y} L${e.x},${e.y}`} at={{ x: s.x + (e.x - s.x) * 0.35, y: s.y + (e.y - s.y) * 0.35 }} label={arrowText(m, a, x)} />;
    })}
  </svg>;
}

/** Rows of boxes: a gateway over services over shared code, modules over a shared kernel, plug-ins over a core, producers and consumers around the events. */
function Tiers({ model, id, m, a }: { model: ScopeModel; id: string; m: M; a: A }) {
  const w = 720, pad = 10, rowH = 58, gap = 56, cap = 18, hgap = 10, perRow = 8;
  const tiers = [...new Set(model.regions.map(r => r.tier ?? 0))].sort((x, y) => x - y);
  // A tier with many boxes wraps onto several rows of at most `perRow`.
  const rows = tiers.flatMap(t => {
    const regs = model.regions.filter(r => (r.tier ?? 0) === t);
    return Array.from({ length: Math.ceil(regs.length / perRow) }, (_, k) => ({ tier: t, first: k === 0, regs: regs.slice(k * perRow, (k + 1) * perRow) }));
  });
  const top = (i: number) => 10 + cap + i * (rowH + gap);
  const h = top(rows.length - 1) + rowH + 12;
  const box = new Map<RegionId, { x: number; y: number; w: number; row: number; tier: number; color: string }>();
  rows.forEach((row, i) => {
    const bw = (w - 2 * pad - (row.regs.length - 1) * hgap) / row.regs.length;
    row.regs.forEach((r, k) => box.set(r.id, { x: pad + k * (bw + hgap), y: top(i), w: bw, row: i, tier: row.tier, color: COLORS[tiers.indexOf(row.tier) % COLORS.length] }));
  });
  const { shown: cross, sameRow: same } = drawnArrows(model);
  // Arrows leaving or entering the same box are spread along its edge.
  const slots = new Map<string, number>(), used = new Map<string, number>();
  for (const x of cross) for (const end of [x.from, x.to]) slots.set(end, (slots.get(end) ?? 0) + 1);
  const along = (rid: RegionId) => {
    const b = box.get(rid)!, n = slots.get(rid) ?? 1, k = used.get(rid) ?? 0;
    used.set(rid, k + 1);
    return b.x + b.w / 2 + (k - (n - 1) / 2) * Math.min(18, (b.w - 20) / Math.max(1, n));
  };
  return <div className="flex w-full max-w-[720px] flex-col gap-2">
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label={model.name}>
      <Defs id={id} />
      {rows.map((row, i) => row.first && <text key={`cap-${row.tier}`} x={pad} y={top(i) - 6} fontSize={11} fontWeight={600} style={MUTED}>
        {[...new Set(row.regs.map(r => r.id.split(':')[0] as RegionId))].map(p => regionName(m, a, p)).join(' · ')}
      </text>)}
      {model.regions.map(r => { const b = box.get(r.id)!; const name = r.label ?? regionName(m, a, r.id); return <g key={r.id}>
        <title>{r.folders.length ? `${name}\n${r.folders.join('\n')}` : name}</title>
        <rect x={b.x} y={b.y} width={b.w} height={rowH} rx={8} fill={b.color} fillOpacity={r.files ? 0.2 : 0.05} stroke={b.color} strokeDasharray={r.files ? undefined : '5 4'} />
        <text x={b.x + b.w / 2} y={b.y + 26} textAnchor="middle" fontSize={b.w < 100 ? 11 : 13} fontWeight={700} style={r.files ? TEXT : MUTED}>{name.length * 7 > b.w ? `${name.slice(0, Math.max(3, Math.floor(b.w / 7) - 1))}…` : name}</text>
        <text x={b.x + b.w / 2} y={b.y + 42} textAnchor="middle" fontSize={11} style={MUTED}>{r.files ? m('files', { count: r.files }) : m('empty')}</text>
      </g>; })}
      {cross.map(x => {
        const p = box.get(x.from)!, q = box.get(x.to)!, down = q.row > p.row;
        const x1 = along(x.from), x2 = along(x.to);
        const y1 = down ? p.y + rowH : p.y, y2 = down ? q.y - 2 : q.y + rowH + 2;
        return <ArrowPath key={`${x.from}>${x.to}`} id={id} arrow={x} d={`M${x1},${y1} L${x2},${y2}`} at={{ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }} label={arrowText(m, a, x)} />;
      })}
    </svg>
    {same.length > 0 && <p className="text-xs text-[var(--at-muted)]">{m('sameRow', { list: same.map(x => `${regionName(m, a, x.from)} → ${regionName(m, a, x.to)} (${x.count}, ${m(x.status)})`).join('; ') })}</p>}
  </div>;
}

/** The arrows a drawing had no room for, in words, so none is left out without saying so. */
function HiddenArrows({ model, m, a }: { model: ScopeModel; m: M; a: A }) {
  const { hidden } = drawnArrows(model);
  if (!hidden.length) return null;
  return <p className="text-xs text-[var(--at-muted)]">{m('hidden', { count: hidden.length, list: hidden.map(x => arrowText(m, a, x)).join('; ') })}</p>;
}

type ShapeProps = { model: ScopeModel; id: string; m: M; a: A };
const SHAPES: Record<ModelShape, (props: ShapeProps) => React.JSX.Element> = { rings: Rings, hexagon: Hexagon, stack: Stack, triangle: Triangle, tiers: Tiers };

function ScopeCard({ model, m, a, level }: { model: ScopeModel; m: M; a: A; level?: Level }) {
  const id = `model-${model.scope.replace(/[^A-Za-z0-9_-]/g, '_') || 'root'}`;
  const Shape = SHAPES[model.shape];
  return <section className="flex min-w-0 flex-col gap-3 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] p-4" aria-label={model.name || model.style || ''}>
    <header className="flex flex-wrap items-center gap-2">
      {model.name && <span className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--at-muted)]">{model.name}</span>}
      <h3 className="text-base font-semibold text-[var(--at-text-strong)]">{model.style ? styleName(m, a, model.style) : m('noPattern')}</h3>
      {model.style && level && <Tag color={LEVEL_COLOR[level]}>{a(`level_${level}` as Parameters<A>[0])}</Tag>}
    </header>
    <div className="flex justify-center"><Shape model={model} id={id} m={m} a={a} /></div>
    <HiddenArrows model={model} m={m} a={a} />
    <footer className="space-y-1 text-xs text-[var(--at-muted)]">
      <p>{m('placed', { placed: model.placed, files: model.files })}</p>
      {model.outside.length > 0 && <p>{m('outside', { list: model.outside.map(o => `${a(`l_${o.layer}` as Parameters<A>[0])} (${m('files', { count: o.files })})`).join(', ') })}</p>}
    </footer>
  </section>;
}

/** Where the AI reading comes from and who may ask for one. */
export interface AiReadingContext {
  projectId: string;
  snapshotId?: string;
  /** Project managers may ask; everyone who can read the project sees the stored reading. */
  canRun: boolean;
  /** The model that would be asked (a local one when there is one); null when none is available. */
  model: AiModelChoice | null;
}

const CONFIDENCE_COLOR = { high: 'green', medium: 'blue', low: 'gold' } as const;

function AiSystemCard({ system: stored, m, a, index }: { system: AiSystem; m: M; a: A; index: number }) {
  // Every part of a fixed shape, and arrows judged by the drawing's own ranks (see drawnAiSystem).
  const system = drawnAiSystem(stored);
  const model = aiScopeModel(system);
  const Shape = model ? SHAPES[model.shape] : null;
  const agreement = system.rule.agrees === true ? <Tag color="green">{m('agree')}</Tag>
    : system.rule.agrees === false ? <Tag color="orange">{m('disagree', { rule: styleName(m, a, system.rule.style) })}</Tag>
    : system.rule.parts ? <Tag>{m('ruleParts', { count: system.rule.parts })}</Tag>
    : <Tag>{m('noRule')}</Tag>;
  const flagText = (f: AiSystem['flags'][number]) => {
    const params = { count: f.count, total: f.total ?? 0, examples: (f.examples ?? []).join(', ') };
    return f.code === 'dropped-folders' ? m('f_dropped', params) : f.code === 'against-imports' ? m('f_against', params) : f.code === 'low-placement' ? m('f_low', params) : m('f_overlap', params);
  };
  return <section className="flex min-w-0 flex-col gap-2 rounded-md border border-[var(--at-line)] bg-[var(--at-panel)] p-3">
    <header className="flex flex-wrap items-center gap-2">
      {system.root && <span className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--at-muted)]">{system.root}</span>}
      <h4 className="text-sm font-semibold text-[var(--at-text-strong)]">{styleName(m, a, system.style)}</h4>
      <Tag color={CONFIDENCE_COLOR[system.confidence]} className="!m-0">{system.confidenceLowered ? m('conf_lowered') : m(`conf_${system.confidence}`)}</Tag>
      {agreement}
    </header>
    {system.confidenceLowered && system.confidenceLowered.claimed !== 'low' && <p className="text-xs text-[var(--at-warn)]">{m('conf_why', {
      claimed: m(`conf_claimed_${system.confidenceLowered.claimed}`),
      reasons: system.confidenceLowered.reasons.map(r => m(`cr_${r}`)).join('; '),
    })}</p>}
    {system.summary && <p className="text-sm leading-relaxed text-[var(--at-text)]">{system.summary}</p>}
    {system.evidence.length > 0 && <div>
      <p className="text-xs font-semibold text-[var(--at-muted)]">{m('evidence')}</p>
      <ul className="mt-1 space-y-0.5 text-xs">{system.evidence.map(e => <li key={e.folder}><code className="font-mono text-[var(--at-text-strong)]">{e.folder}</code>{e.reason ? <span className="text-[var(--at-muted)]"> · {e.reason}</span> : null}</li>)}</ul>
    </div>}
    {system.flags.length > 0 && <ul className="space-y-0.5 text-xs text-[var(--at-warn)]">{system.flags.map(f => <li key={f.code}>{flagText(f)}</li>)}</ul>}
    {model && Shape && model.regions.some(r => r.folders.length > 0) && <details open className="mt-1">
      <summary className="cursor-pointer text-xs font-semibold text-[var(--at-muted)]">{m('drawing')}</summary>
      <div className="mt-2 flex justify-center"><Shape model={model} id={`ai-${index}`} m={m} a={a} /></div>
      <HiddenArrows model={model} m={m} a={a} />
      <p className="mt-1 text-xs text-[var(--at-muted)]">{m('placed', { placed: model.placed, files: model.files })}</p>
    </details>}
  </section>;
}

/** One system of an AI reading, with the hooks it needs; exported for tests. */
export function AiReadingSystem({ system }: { system: AiSystem }) {
  return <AiSystemCard system={system} m={useMessages(MSG)} a={useMessages(ARCH_MSG)} index={0} />;
}

/** The AI's reading, labelled as an inference, beside (never instead of) the rule-based drawings. */
function AiPanel({ ctx, m, a }: { ctx: AiReadingContext; m: M; a: A }) {
  const key = `${ctx.projectId}:${ctx.snapshotId ?? 'latest'}`;
  const [loaded, setLoaded] = useState<{ key: string; reading: AiReading | null; failed?: boolean } | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  // A stored reading waits folded under its title, so the drawings come first (UX-05); asking again unfolds it.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getAiReading(ctx.projectId, ctx.snapshotId, controller.signal)
      .then(reading => setLoaded({ key, reading }))
      .catch(() => { if (!controller.signal.aborted) setLoaded({ key, reading: null, failed: true }); });
    return () => controller.abort();
  }, [ctx.projectId, ctx.snapshotId, key]);
  const current = loaded?.key === key ? loaded : null;
  const reading = current?.reading ?? null;
  const busy = running === key;
  const run = async () => {
    if (!ctx.model) return;
    setRunning(key);
    setError(null);
    try {
      const next = await runAiReading(ctx.projectId, { snapshotId: ctx.snapshotId, modelId: ctx.model.id, language: m.language === 'vi' ? 'vi' : 'en' });
      setLoaded({ key, reading: next });
      setOpen(true);
    } catch (e) {
      const status = (e as { status?: number }).status;
      const text = e instanceof Error ? e.message : '';
      // The server's English sentence tells the known refusals apart; anything else is shown as the client translated it.
      const raw = (e as { raw?: string }).raw ?? text;
      setError({ key, text: status === 409 ? m('aiBusy') : /no usable answer/.test(raw) ? m('aiNoAnswer') : text || m('aiNoAnswer') });
    } finally {
      setRunning(r => (r === key ? null : r));
    }
  };
  const when = reading?.createdAt ? new Date(reading.createdAt).toLocaleString(m.language === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const target = ctx.model;
  const host = target?.host || '?';
  const external = !!target?.external;
  const runButton = <Button size="small" type={reading ? 'default' : 'primary'} icon={<Sparkles size={13} />} loading={busy} disabled={!target} onClick={external ? undefined : run} className="ml-auto">
    {reading ? m('aiRerun') : m('aiRun')}
  </Button>;
  // An external model is asked only after the user agrees to send it the folder names (PO decision 14/12/2026).
  const button = ctx.canRun && <Tooltip title={!target ? m('aiNoModel') : external ? m('aiWillUseExternal', { model: target.name, host }) : m('aiWillUse', { model: target.name })}>
    {external && target
      ? <Popconfirm title={m('aiSendTitle')} description={<span className="block max-w-xs">{m('aiSendText', { model: target.name, host })}</span>} okText={m('aiSendOk')} cancelText={m('aiSendCancel')} onConfirm={run} disabled={busy}>
          {runButton}
        </Popconfirm>
      : runButton}
  </Tooltip>;
  return <section aria-label={m('aiTitle')} className="mb-4 flex flex-col gap-2 rounded-lg border border-dashed border-[var(--at-line-strong,var(--at-line))] bg-[var(--at-panel-2)] p-3">
    <header className="flex flex-wrap items-center gap-2">
      <Sparkles size={15} aria-hidden className="text-[var(--at-muted)]" />
      <h3 className="text-sm font-semibold text-[var(--at-text-strong)]">{m('aiTitle')}</h3>
      <Tag color="purple" className="!m-0">{m('aiTag')}</Tag>
      {reading && <span className="text-xs text-[var(--at-muted)]">{m('aiBy', { model: reading.model.displayName || reading.model.model, time: when })}</span>}
      {reading && <Button size="small" type="link" className="!px-0" aria-expanded={open} icon={open ? <ChevronUp size={13} /> : <ChevronDown size={13} />} onClick={() => setOpen(v => !v)}>{open ? m('aiHide') : m('aiShow')}</Button>}
      {button}
    </header>
    {(!reading || open) && <p className="max-w-3xl text-xs text-[var(--at-muted)]">{m('aiWhat')}</p>}
    {busy && <p role="status" className="text-xs text-[var(--at-text)]">{m('aiRunning')}</p>}
    {error?.key === key && <Alert type="error" showIcon message={error.text} />}
    {current?.failed && <p className="text-xs text-[var(--at-muted)]">{m('aiLoadError')}</p>}
    {current && !current.failed && !reading && !busy && <p className="text-xs text-[var(--at-muted)]">
      {m('aiNone')} {!ctx.canRun ? m('aiNoneReader') : !ctx.model ? m('aiNoModel') : ''}
    </p>}
    {reading && open && <div className="grid gap-3 xl:grid-cols-2">{reading.systems.map((s, i) => <AiSystemCard key={s.root || 'root'} system={s} m={m} a={a} index={i} />)}</div>}
  </section>;
}

/** The model view of the whole repository: one drawing per part, side by side when there is room. */
export default function ModelView({ overview, onOpenFolders, ai }: { overview: ArchitectureOverview; onOpenFolders?: () => void; ai?: AiReadingContext }) {
  const m = useMessages(MSG);
  const a = useMessages(ARCH_MSG);
  const models = architectureModels(overview.identification.scopes);
  const levelOf = (scope: string, style: PatternStyle | null) => overview.identification.scopes.find(s => s.scope === scope)?.styles.find(s => s.style === style)?.level;
  return <div className="h-full overflow-auto p-4">
    {ai && <AiPanel ctx={ai} m={m} a={a} />}
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--at-muted)]">
      <span className="max-w-2xl">{m('hint')}</span>
      {(Object.keys(ARROW) as ArrowStatus[]).map(s => <span key={s} className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-5" style={{ background: ARROW[s] }} />{m(s)}</span>)}
      {onOpenFolders && <Button size="small" icon={<FolderTree size={13} />} className="ml-auto" onClick={onOpenFolders}>{m('openFolders')}</Button>}
    </div>
    {models.length
      ? <div className="grid gap-4 xl:grid-cols-2">{models.map(model => <ScopeCard key={model.scope || 'root'} model={model} m={m} a={a} level={levelOf(model.scope, model.style)} />)}</div>
      : <p className="text-sm text-[var(--at-muted)]">{a('notDetectedWhy')}</p>}
  </div>;
}
