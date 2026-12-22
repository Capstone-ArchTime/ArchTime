// The words of Feature Journey on the simple pages (features/c4/journey-plain.ts picks them).
import { defineMessages } from '@/i18n/define';
import type { Said } from '@/features/c4/journey-plain';

export const PLAIN_MSG = defineMessages({
  pt_screen: '{page}', pt_open: 'Page opens', pt_navigation: 'Page changes', pt_action: 'Click “{label}”', pt_symbol: 'An action',
  pt_client: 'Prepares the request', pt_request: 'Asks the server', pt_handler: 'Server receives', 'pt_use-case': 'Plans the work',
  pt_service: 'Does the work', pt_code: 'A helper step', pt_callback: 'Code handed over', pt_read: 'Reads {model}', pt_write: 'Saves {model}',
  pt_use: 'Uses {model}', pt_external: 'Outside service', pt_async: 'Runs later', pt_unresolved: 'Not known',

  ph_screen: 'It starts on the {page} page', ps_screen: 'Everything begins on this page.',
  ph_open: 'When the page opens, it asks the server', ps_open: 'Nothing to click: the page asks as soon as it shows.',
  ph_action: 'You click “{label}”', ps_action: 'This starts the next steps.',
  ph_symbol: 'You do something on the page', ps_symbol: 'ArchTime could not read the words on this control.',
  ph_navigation: 'The page moves on', ps_navigation: 'The next steps start from going to another page.',
  ph_client: 'The page prepares its request', ps_client: 'Its code gathers what has to be sent.',
  ph_request: 'The page sends a request to the server', ph_requestFirst: 'It starts with a request to the server',
  ps_request: 'What it asks for: {what}.', ps_requestBare: 'The server is asked to do one thing.',
  ps_guards: 'Before the work, the server runs {n} shared steps declared for this route.',
  ph_handler: 'The server receives the request', ps_handler: 'The part that receives it hands the work on.',
  'ph_use-case': 'The work is planned', 'ps_use-case': 'A step in between arranges what has to be done.',
  ph_service: 'The main work is done', ps_service: 'By how the code is organised, this is where the request’s business logic sits.',
  ph_code: 'A helper step runs', ps_code: 'A small step on the way.',
  ph_callback: 'Code handed over runs', ps_callback: 'It runs when the code it was handed to decides.',
  ph_read: 'It reads the saved {model} data', ph_write: 'It saves {model} data', ph_use: 'It uses {model} data',
  ps_store: 'From the database ({store}).', ps_data: 'Data kept by the system.',
  ph_external: 'It calls a service outside the system', ps_external: '{name} is not part of this code.',
  ph_async: 'Something runs later, apart from the request', ps_async: 'The request does not wait for it.',
  ph_unresolved: 'ArchTime cannot follow it from here', ps_unresolved: 'The code here does not tell where the call goes.',
  ps_grouped: 'This step holds {n} smaller ones.',

  pl_http: 'sends', pl_open: 'on open', pl_event: 'on click', pl_reads: 'reads', pl_writes: 'saves', pl_uses: 'uses', pl_handles: 'hands to',
  pl_out: 'calls out', pl_callback: 'calls back', pl_then: 'then',

  pd_unsure: 'ArchTime is not sure about this step. Open the evidence to see why.', pd_async: 'This step runs later; nothing waits for it.',
  pd_callback: 'This step runs only when the code it was handed to decides.', pd_cut: 'ArchTime stopped following here (too deep).',

  lane_web: 'The web page', lane_server: 'The server', lane_data: 'Data and outside services', step: 'Step {i} of {n}', built: 'Rebuilt from the code',
  c_eyebrow: 'Conclusion', c_how: 'How it is done', c_step: 'Step {n}', c_atLine: 'line {n}', c_outcome: 'What comes out',
  c_example: 'On this workspace', c_exampleHelp: 'The reading order of Start here, computed at the same commit ({hash}).',
  c_exampleOther: 'Example', c_exampleOtherHelp: 'A drawing of the rule, not this workspace’s data.',
  c_foundation: 'builds on no other part', c_buildsOn: 'after {names}', c_cycle: 'read together (they import each other)', c_more: '+{n} more steps',
  c_ex_ui: 'Screens', c_ex_logic: 'Rules', c_ex_data: 'Data', c_ex_uses: 'uses',
  c_checked: 'Written by the team, checked against the code at the lines cited.', c_proof: 'Open the lines that show it',
  c_expert: 'Technical details', c_expertHelp: 'Switch to Expert: function names, conditions, the list of calls.',
  c_none: '{name} hands the work to {n} other steps', c_noneBody: 'There is no checked explanation of what they add up to for this workspace. The Expert view lists them by line.',
}, {
  pt_screen: '{page}', pt_open: 'Trang mở ra', pt_navigation: 'Chuyển trang', pt_action: 'Bấm “{label}”', pt_symbol: 'Một thao tác',
  pt_client: 'Chuẩn bị yêu cầu', pt_request: 'Hỏi máy chủ', pt_handler: 'Máy chủ nhận', 'pt_use-case': 'Sắp xếp việc',
  pt_service: 'Xử lý chính', pt_code: 'Bước phụ', pt_callback: 'Mã được giao', pt_read: 'Đọc {model}', pt_write: 'Lưu {model}',
  pt_use: 'Dùng {model}', pt_external: 'Dịch vụ ngoài', pt_async: 'Chạy sau', pt_unresolved: 'Chưa rõ',

  ph_screen: 'Bắt đầu ở trang {page}', ps_screen: 'Mọi thứ bắt đầu từ trang này.',
  ph_open: 'Khi trang mở ra, nó hỏi máy chủ', ps_open: 'Bạn không cần bấm gì: trang hỏi ngay khi hiện lên.',
  ph_action: 'Bạn bấm “{label}”', ps_action: 'Thao tác này bắt đầu các bước tiếp theo.',
  ph_symbol: 'Bạn thực hiện một thao tác trên trang', ps_symbol: 'ArchTime không đọc được chữ trên nút này.',
  ph_navigation: 'Trang chuyển sang chỗ khác', ps_navigation: 'Các bước tiếp theo bắt đầu từ việc chuyển trang.',
  ph_client: 'Trang chuẩn bị yêu cầu', ps_client: 'Mã của trang gom những gì cần gửi đi.',
  ph_request: 'Trang gửi yêu cầu tới máy chủ', ph_requestFirst: 'Bắt đầu bằng một yêu cầu tới máy chủ',
  ps_request: 'Việc được nhờ: {what}.', ps_requestBare: 'Máy chủ được nhờ làm một việc.',
  ps_guards: 'Trước khi làm, máy chủ chạy {n} bước chung được khai báo cho đường này.',
  ph_handler: 'Máy chủ nhận yêu cầu', ps_handler: 'Phần tiếp nhận chuyển việc cho phần xử lý.',
  'ph_use-case': 'Công việc được sắp xếp', 'ps_use-case': 'Một bước trung gian sắp xếp những việc cần làm.',
  ph_service: 'Phần xử lý chính bắt tay vào việc', ps_service: 'Theo cách tổ chức mã, đây là nơi đặt phần nghiệp vụ của yêu cầu.',
  ph_code: 'Chạy một bước phụ', ps_code: 'Một bước nhỏ trên đường đi.',
  ph_callback: 'Chạy đoạn mã được giao', ps_callback: 'Nó chạy khi phần nhận nó quyết định.',
  ph_read: 'Đọc dữ liệu {model} đã lưu', ph_write: 'Lưu dữ liệu {model}', ph_use: 'Dùng dữ liệu {model}',
  ps_store: 'Lấy từ cơ sở dữ liệu ({store}).', ps_data: 'Dữ liệu do hệ thống lưu giữ.',
  ph_external: 'Gọi một dịch vụ bên ngoài', ps_external: '{name} không thuộc mã này.',
  ph_async: 'Một việc chạy sau, tách khỏi yêu cầu', ps_async: 'Yêu cầu không chờ việc này xong.',
  ph_unresolved: 'Đến đây ArchTime không lần tiếp được', ps_unresolved: 'Mã ở bước này không cho biết nó gọi tới đâu.',
  ps_grouped: 'Bước này gồm {n} bước nhỏ.',

  pl_http: 'gửi', pl_open: 'khi mở', pl_event: 'khi bấm', pl_reads: 'đọc', pl_writes: 'lưu', pl_uses: 'dùng', pl_handles: 'giao cho',
  pl_out: 'gọi ra ngoài', pl_callback: 'gọi lại', pl_then: 'rồi',

  pd_unsure: 'ArchTime chưa chắc chắn ở bước này. Mở Bằng chứng để xem vì sao.', pd_async: 'Bước này chạy sau, không ai chờ nó.',
  pd_callback: 'Bước này chỉ chạy khi phần nhận nó quyết định.', pd_cut: 'ArchTime dừng lần theo ở đây (quá sâu).',

  lane_web: 'Trang web', lane_server: 'Máy chủ', lane_data: 'Dữ liệu và dịch vụ ngoài', step: 'Bước {i}/{n}', built: 'Dựng lại từ mã',
  c_eyebrow: 'Kết luận', c_how: 'Cách làm', c_step: 'Bước {n}', c_atLine: 'dòng {n}', c_outcome: 'Kết quả',
  c_example: 'Trên workspace này', c_exampleHelp: 'Thứ tự đọc ở trang Bắt đầu, tính ở cùng commit ({hash}).',
  c_exampleOther: 'Ví dụ', c_exampleOtherHelp: 'Hình minh họa quy tắc, không phải dữ liệu của workspace này.',
  c_foundation: 'không dựa vào phần nào', c_buildsOn: 'sau {names}', c_cycle: 'đọc cùng nhau (import lẫn nhau)', c_more: '+{n} bước nữa',
  c_ex_ui: 'Giao diện', c_ex_logic: 'Quy tắc', c_ex_data: 'Dữ liệu', c_ex_uses: 'dùng',
  c_checked: 'Do nhóm biên tập, đã đối chiếu với mã ở các dòng được dẫn.', c_proof: 'Mở dòng mã chứng minh',
  c_expert: 'Chi tiết kỹ thuật', c_expertHelp: 'Chuyển sang Chuyên gia: tên hàm, điều kiện, danh sách lời gọi.',
  c_none: '{name} giao việc cho {n} bước khác', c_noneBody: 'Workspace này chưa có lời giải thích đã đối chiếu cho việc các bước đó cùng làm ra gì. Chế độ Chuyên gia liệt kê chúng theo dòng mã.',
});

/** Says a plain sentence (see journey-plain) in the reader's language; its key is one of PLAIN_MSG's. */
export const say = <K extends string>(pm: (key: K, params?: Record<string, string | number>) => string, s: Said | undefined) => s ? pm(s.key as K, s.params) : '';
