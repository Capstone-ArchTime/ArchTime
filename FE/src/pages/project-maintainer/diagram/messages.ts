import { defineMessages, type useMessages } from '@/i18n/define';

export const SETUP = defineMessages({
  // Start
  startTitle: 'How do you want to start?', startHint: 'Nothing is saved until you save or confirm, and you can start over at any time.',
  fromCode: 'From your code', recommended: 'Recommended',
  fromCodeBody: 'Boxes come from the folders of the newest mined commit, arrows from the imports between them. You then adjust instead of drawing.',
  fromCodeButton: 'Use the code', fromCodePreview: 'You start with these {n} boxes:', filesIn: '{files} files, {imports} imports in commit {hash}',
  notMined: 'Nothing is mined yet, so there is no code to start from.', goMine: 'Mine the repository', codeFailed: 'Could not read the files of the newest commit.', retry: 'Retry',
  fromTemplate: 'From a template', fromTemplateBody: 'Folders are matched to the layers by their names. Check them before confirming.',
  closest: 'Closest match', found: '{found} of {layers} layers found · {percent}% of the files', noneFound: 'No matching folder: you map the folders yourself',
  yourself: 'By yourself', yourselfBody: 'Draw the boxes one by one, or load a diagram exported from ArchTime.', draw: 'Draw', importJson: 'Import JSON',
  startOver: 'Start over', cancelStart: 'Back to the diagram', detail: 'Boxes', few: 'Fewer', medium: 'Medium', many: 'More', other: 'other',
  // Selected box
  selectHint: 'Right-click a box, an arrow or the empty canvas for everything you can do there. Pull the dot on the right side of a box to another box to allow a dependency.',
  viewHint: 'Drag a box to move it, drag the canvas to move around, Ctrl and scroll to zoom.',
  selected: 'Selected box', folders: 'Folders', merge: 'Merge into', mergedInto: 'Merged {from} into {into}.', details: 'All details…', close: 'Close', nameLabel: 'Name', typeLabel: 'Type', actions: 'Actions',
  boxLabel: 'Select {name}', pullDot: 'Pull to another box to allow a dependency', rename: 'Rename', addFolder: 'Add a folder', dropFolder: 'Take out', writePath: 'Write a path…', linkTo: 'Allow it to use', removeBox: 'Remove box',
  noFolder: 'No folder yet, so no file of this box is checked.', newBoxName: 'New box', addHere: 'Add a box here', arrange: 'Arrange the boxes',
  reverse: 'Turn round', editLabel: 'Change the label', labelLabel: 'Label', labelNeeded: 'The label cannot be empty.', undecide: 'Leave undecided', removeArrow: 'Remove arrow', lockedArrow: 'Unlock the diagram to change its arrows',
  zoomTools: 'Zoom', zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomFit: 'Show the whole diagram',
  // Taking back
  undo: 'Undo', redo: 'Redo', didAllow: '{source} may use {target}.', didForbid: '{source} must not use {target}.', didRemoveBox: 'Removed {name}.', didClear: 'Removed the arrow {source} → {target}.', didReverse: 'Now {source} → {target}.', alreadyThere: 'This arrow is already there.',
  // Folders without a box
  covered: '{mapped} of {total} files belong to a box ({percent}%)', trayTitle: 'Folders without a box', trayHint: 'Drag a folder onto a box, or choose one from its list. Files left here are not checked.',
  putIn: 'Put in…', newBox: 'New box', rootFiles: 'Files at the root', filesCount: '{count} files', filesCount_one: '1 file', moreFolders: 'Show {n} more folders',
  // Arrows
  reviewTitle: 'Which arrows are allowed?', reviewHint: 'These dependencies are in your code now. Don’t allow makes a rule by itself: the check then reports the dependency as an error. An undecided one is reported as a warning.',
  noArrows: 'The code has no dependency between these boxes.', allowed: 'Allow', notAllowed: 'Don’t allow', undecided: '{count} undecided', allDecided: 'All decided', allowRest: 'Allow the {count} undecided', allowRest_one: 'Allow the undecided one',
  importsCount: '{count} imports', importsCount_one: '1 import', circle: 'Closes a circle', circleHint: 'Other arrows already lead the opposite way, and this one has the fewest imports among them. It may be a dependency that slipped in.',
  showAllowed: '{count} allowed', showAllowed_one: '1 allowed', decide: 'Decide {source} to {target}', ruleName: '{source} must not depend on {target}', ruleWhy: 'Marked as not allowed while reviewing the arrows of the component diagram.',
  // Confirm
  protects: 'What this diagram protects', checkedFrom: 'Commits mined after this one are checked.',
  protectsNothing: 'No file belongs to a box, so no commit can ever break this diagram. Give the boxes their folders first.',
  emptyBoxes: 'No folder yet: {list}. Files of these boxes are not checked.', willWarn: '{count} arrows are undecided and will be reported as warnings.', willWarn_one: '1 arrow is undecided and will be reported as a warning.',
  willError: '{count} arrows are not allowed but already in the code. The next commit check will report them as errors.', willError_one: '1 arrow is not allowed but already in the code. The next commit check will report it as an error.',
  nothingWrong: 'The code follows this diagram today.', noCode: 'Nothing is mined yet, so what the diagram covers cannot be shown.', confirmAnyway: 'Confirm without protection',
}, {
  startTitle: 'Bạn muốn bắt đầu từ đâu?', startHint: 'Chưa có gì được lưu cho tới khi bạn lưu hoặc xác nhận, và bạn có thể làm lại từ đầu bất cứ lúc nào.',
  fromCode: 'Từ mã nguồn của bạn', recommended: 'Khuyên dùng',
  fromCodeBody: 'Các ô lấy từ thư mục của commit mới nhất đã mining, mũi tên lấy từ import giữa chúng. Bạn chỉ cần chỉnh, không phải vẽ.',
  fromCodeButton: 'Lấy từ mã', fromCodePreview: 'Bạn bắt đầu với {n} ô này:', filesIn: '{files} tệp, {imports} import trong commit {hash}',
  notMined: 'Chưa mining gì nên chưa có mã để bắt đầu.', goMine: 'Mining repository', codeFailed: 'Không đọc được các tệp của commit mới nhất.', retry: 'Thử lại',
  fromTemplate: 'Từ một mẫu', fromTemplateBody: 'Thư mục được gắn vào các tầng theo tên. Hãy xem lại trước khi xác nhận.',
  closest: 'Khớp nhất', found: 'Tìm thấy {found}/{layers} tầng · {percent}% số tệp', noneFound: 'Không thư mục nào khớp: bạn tự gắn thư mục',
  yourself: 'Tự làm', yourselfBody: 'Vẽ từng ô, hoặc nạp sơ đồ đã xuất từ ArchTime.', draw: 'Vẽ', importJson: 'Nhập JSON',
  startOver: 'Làm lại từ đầu', cancelStart: 'Quay lại sơ đồ', detail: 'Số ô', few: 'Ít', medium: 'Vừa', many: 'Nhiều', other: 'còn lại',
  selectHint: 'Bấm chuột phải vào ô, mũi tên hoặc vùng trống để chỉnh. Kéo chấm tròn bên phải ô sang ô khác để cho phép phụ thuộc.',
  viewHint: 'Kéo ô để di chuyển, kéo vùng trống để dời sơ đồ, giữ Ctrl và cuộn để phóng to.',
  selected: 'Ô đang chọn', folders: 'Thư mục', merge: 'Gộp vào', mergedInto: 'Đã gộp {from} vào {into}.', details: 'Tất cả chi tiết…', close: 'Đóng', nameLabel: 'Tên', typeLabel: 'Loại', actions: 'Thao tác',
  boxLabel: 'Chọn {name}', pullDot: 'Kéo sang ô khác để cho phép phụ thuộc', rename: 'Đổi tên', addFolder: 'Thêm thư mục', dropFolder: 'Bỏ khỏi ô', writePath: 'Tự ghi đường dẫn…', linkTo: 'Cho phép dùng', removeBox: 'Xoá ô',
  noFolder: 'Chưa có thư mục nên chưa tệp nào của ô này được kiểm tra.', newBoxName: 'Ô mới', addHere: 'Thêm ô ở đây', arrange: 'Sắp xếp lại các ô',
  reverse: 'Đảo chiều', editLabel: 'Đổi nhãn', labelLabel: 'Nhãn', labelNeeded: 'Nhãn không được để trống.', undecide: 'Để chưa quyết', removeArrow: 'Xoá mũi tên', lockedArrow: 'Mở khoá sơ đồ để sửa mũi tên',
  zoomTools: 'Thu phóng', zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', zoomFit: 'Xem toàn bộ sơ đồ',
  undo: 'Hoàn tác', redo: 'Làm lại', didAllow: '{source} được phép dùng {target}.', didForbid: '{source} không được dùng {target}.', didRemoveBox: 'Đã xoá {name}.', didClear: 'Đã bỏ mũi tên {source} → {target}.', didReverse: 'Giờ là {source} → {target}.', alreadyThere: 'Mũi tên này đã có sẵn.',
  covered: '{mapped}/{total} tệp thuộc một ô ({percent}%)', trayTitle: 'Thư mục chưa thuộc ô nào', trayHint: 'Kéo thư mục vào một ô, hoặc chọn ô trong danh sách. Tệp còn ở đây sẽ không được kiểm tra.',
  putIn: 'Đưa vào…', newBox: 'Ô mới', rootFiles: 'Tệp ở thư mục gốc', filesCount: '{count} tệp', moreFolders: 'Xem thêm {n} thư mục',
  reviewTitle: 'Mũi tên nào được phép?', reviewHint: 'Đây là các phụ thuộc đang có trong mã. Chọn Không cho phép thì hệ thống tự tạo quy tắc, và lần kiểm tra sau sẽ báo lỗi. Mũi tên chưa quyết sẽ được báo là cảnh báo.',
  noArrows: 'Mã không có phụ thuộc nào giữa các ô này.', allowed: 'Cho phép', notAllowed: 'Không cho phép', undecided: '{count} chưa quyết', allDecided: 'Đã quyết hết', allowRest: 'Cho phép {count} mũi tên chưa quyết',
  importsCount: '{count} import', circle: 'Tạo vòng lặp', circleHint: 'Đã có mũi tên khác đi theo chiều ngược lại, và mũi tên này có ít import nhất trong số đó. Có thể đây là phụ thuộc lọt vào ngoài ý muốn.',
  showAllowed: '{count} được phép', decide: 'Quyết định {source} tới {target}', ruleName: '{source} không được phụ thuộc vào {target}', ruleWhy: 'Đánh dấu không cho phép khi duyệt các mũi tên của sơ đồ thành phần.',
  protects: 'Sơ đồ này bảo vệ được gì', checkedFrom: 'Các commit được mining sau commit này sẽ được kiểm tra.',
  protectsNothing: 'Chưa có tệp nào thuộc ô nào, nên không commit nào có thể vi phạm sơ đồ này. Hãy gắn thư mục cho các ô trước.',
  emptyBoxes: 'Chưa có thư mục: {list}. Tệp của các ô này không được kiểm tra.', willWarn: '{count} mũi tên chưa quyết và sẽ được báo là cảnh báo.',
  willError: '{count} mũi tên không được phép nhưng đang có trong mã. Lần kiểm tra commit tới sẽ báo là lỗi.',
  nothingWrong: 'Mã hiện tại đúng theo sơ đồ này.', noCode: 'Chưa mining gì nên chưa cho thấy được sơ đồ bao phủ những gì.', confirmAnyway: 'Vẫn xác nhận dù không bảo vệ gì',
});
export type SetupText = ReturnType<typeof useMessages<(typeof SETUP)['en']>>;
/** The last folders say which one it is; the whole path belongs in a tooltip. */
export const shortPath = (path: string) => (path.split('/').length > 4 ? `…/${path.split('/').slice(-3).join('/')}` : path);
export const percent = (part: number, whole: number) => (whole ? Math.floor((part * 100) / whole) : 0);
