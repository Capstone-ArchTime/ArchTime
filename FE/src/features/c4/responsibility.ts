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

const labels: Record<SignalKind, [string,string]> = {
  operation: ['Phương thức công khai', 'Public methods'],
  screen: ['Màn hình', 'Screens'], action: ['Thao tác giao diện', 'UI actions'],
  useCase: ['Ca sử dụng', 'Use cases'], handler: ['Controller', 'Controllers'],
  service: ['Dịch vụ', 'Services'], repository: ['Lớp truy cập dữ liệu', 'Repositories'],
  route: ['Khai báo API', 'Declared endpoints'], client: ['Lời gọi HTTP đã khớp', 'Matched HTTP calls'],
  read: ['Đọc dữ liệu', 'Data reads'], write: ['Ghi dữ liệu', 'Data writes'],
  integration: ['Dấu hiệu tích hợp', 'Integration evidence'], symbol: ['Ký hiệu trong mã', 'Source symbols'],
};
export const kinds = Object.keys(labels) as SignalKind[];
export const signalTitle = (kind: SignalKind, vi: boolean) => labels[kind][vi ? 0 : 1];

const words = (name: string) => name.replace(/(UseCase|Controller|Repository|Service)$/, '')
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/[_-]+/g,' ').trim();
const verbs: Record<string, string> = {
  create:'Tạo', delete:'Xóa', list:'Liệt kê', update:'Cập nhật', add:'Thêm', get:'Lấy', remove:'Gỡ', change:'Đổi',
  reset:'Đặt lại', send:'Gửi', verify:'Xác minh', invite:'Mời', sync:'Đồng bộ', export:'Xuất', import:'Nhập',
  scan:'Quét', mine:'Khai thác', login:'Đăng nhập', logout:'Đăng xuất', register:'Đăng ký', approve:'Duyệt',
  review:'Đánh giá', find:'Tìm', count:'Đếm', load:'Tải', assign:'Gán',
  reject:'Từ chối', start:'Bắt đầu', stop:'Dừng', cancel:'Hủy', compare:'So sánh', save:'Lưu', search:'Tìm kiếm',
};
const nouns: Record<string,string> = {
  project:'dự án', projects:'dự án', account:'tài khoản', user:'người dùng', users:'người dùng', task:'công việc',
  tasks:'công việc', organization:'tổ chức', organizations:'tổ chức', member:'thành viên', members:'thành viên',
  order:'đơn hàng', orders:'đơn hàng', password:'mật khẩu', report:'báo cáo', payment:'thanh toán', profile:'hồ sơ',
  settings:'cấu hình', notification:'thông báo', notifications:'thông báo', invitations:'lời mời', change:'thay đổi', changes:'các thay đổi',
  snapshots:'các bản chụp', snapshot:'bản chụp', permissions:'quyền', 'current user':'người dùng hiện tại',
  'project member':'thành viên dự án', 'project members':'danh sách thành viên dự án', 'all projects':'toàn bộ dự án',
  'account settings':'cấu hình tài khoản', 'mining jobs':'danh sách tác vụ khai thác', 'in project':'trong dự án',
  repository:'kho mã', role:'vai trò', invitation:'lời mời', subscription:'gói đăng ký', comment:'bình luận',
};
function operation(name: string, vi: boolean) {
  const title = words(name).replace(/Git Hub/g,'GitHub');
  const [verb, ...rest] = title.toLowerCase().split(' ');
  const noun = rest.join(' ');
  if (!vi) return title.charAt(0).toUpperCase() + title.slice(1);
  if (!Object.hasOwn(verbs,verb) || (noun && !Object.hasOwn(nouns,noun))) return name;
  return [verbs[verb], nouns[noun]].filter(Boolean).join(' ');
}
function top(profile: Responsibility, kind: SignalKind) {
  const rows = profile.signals.filter(s=>s.kind===kind);
  const rank = (s: ResponsibilitySignal) => profile.topics.filter(k=>s.name.toLowerCase().includes(k)).length;
  return [...new Set(rows.sort((a,b)=>rank(b)-rank(a)).map(s=>s.name))].slice(0,3);
}

/** Wording deliberately distinguishes a declaration, a static match and a database operation. */
export function describe(p: Responsibility, vi: boolean) {
  const text: string[] = [];
  const uses = top(p,'useCase').map(n=>operation(n,vi)).filter(Boolean);
  const methods = top(p,'operation').map(n=>n+'()');
  const screens = top(p,'screen'), actions = top(p,'action').filter(n=>!/^on[A-Z]/.test(n));
  if (uses.length) text.push((vi?'Xử lý các ca sử dụng như ':'Implements use cases including ') + uses.join(', '));
  if (methods.length) text.push((vi?'Cung cấp phương thức ':'Provides methods ')+methods.join(', '));
  if (screens.length) text.push((vi?'Hiển thị ':'Renders ') + screens.join(', '));
  if (actions.length) text.push((vi?'Có thao tác ':'Includes actions ') + actions.join(', '));
  for (const [kind, left, right] of [
    ['read','Đọc ','Reads '], ['write','Ghi ','Writes '], ['route','Khai báo ','Declares '],
    ['client','Gọi API tương ứng với ','Has calls matching '], ['integration','Có dấu hiệu tích hợp ','Has integration evidence for '],
  ] as const) {
    const values = top(p,kind);
    if (values.length) text.push((vi?left:right)+values.join(', '));
  }
  if (!text.length) {
    const names = [...top(p,'service'),...top(p,'handler'),...top(p,'repository')];
    if (names.length) text.push((vi?'Định nghĩa ':'Defines ')+names.slice(0,3).join(', '));
  }
  if (!text.length) text.push(vi?'Chưa đủ bằng chứng để suy luận trách nhiệm':'Insufficient evidence for a responsibility');
  return text;
}

export function caption(p: Responsibility, vi: boolean) {
  const use = top(p,'useCase').map(n=>operation(n,vi)).filter(n=>n.includes(' '));
  const methods = top(p,'operation').map(n=>operation(n,vi)).filter(n=>n.includes(' '));
  const operations = [...new Set([...use, ...methods])];
  if (operations.length) return operations.slice(0,2).join(' · ');
  const screens = top(p,'screen');
  if (screens.length) return (vi?'Màn hình ':'Screen ') + screens[0];
  const routes = top(p,'route');
  if (routes.length) return (vi?'Khai báo ':'Declares ') + routes[0];
  const services = top(p,'service');
  if (services.length) return (vi?'Dịch vụ ':'Service ') + words(services[0]);
  const api = top(p,'operation');
  if (api.length) return api.slice(0,2).map(x=>x+'()').join(' · ');
  const reads = top(p,'read'), writes = top(p,'write');
  const both = reads.find(x=>writes.includes(x));
  if (both) return (vi?'Đọc và ghi ':'Reads and writes ') + both;
  return describe(p,vi)[0];
}
