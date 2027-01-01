import { defineMessages, message } from '../i18n/define.ts';
import type { Params } from '../i18n/index.ts';

/**
 * Small texts of several feature helpers (AI runs, chat history, unread findings, mining progress). English is the
 * wording the tests expect.
 */
export const HELPER_TEXT = defineMessages({
  // llm-api / llm-run-view
  accepted: 'Accepted', fallback: 'Fell back', failed: 'Failed', cancelled: 'Cancelled', answered: 'Answered', chatRun: 'AI Insights chat', identifyRun: 'AI reading of the architecture', pathDraftRun: 'AI-written learning path draft', namesOnly: 'names only',
  noPrice: 'no price set', unpricedRuns: '{count} runs have no price', unpricedRuns_one: '1 run has no price',
  // chat-history
  downgraded: '{count} claims were marked FACT without citing a mined commit, so they now read INFERENCE',
  downgraded_one: '1 claim was marked FACT without citing a mined commit, so it now reads INFERENCE',
  removed: "{count} cited commits are not in this workspace's mined history and were removed ({list})",
  removed_one: "1 cited commit is not in this workspace's mined history and was removed ({list})",
  mismatched: '{count} claims marked FACT do not agree with the commit they cite, or cannot be checked against it, so they now read INFERENCE', mismatched_one: '1 claim marked FACT does not agree with the commit it cites, or cannot be checked against it, so it now reads INFERENCE',
  general: '{count} claims are about the whole history, which the cited commits alone cannot prove, so none of them is FACT', general_one: '1 claim is about the whole history, which the cited commits alone cannot prove, so it is not FACT',
  reasons: '{count} claims marked FACT gave a reason the commits do not state, so they now read INFERENCE', reasons_one: '1 claim marked FACT gave a reason the commits do not state, so it now reads INFERENCE',
  verified: 'ArchTime, not the model, added FACT to {count} points after comparing only numbers and dates with the commit; what else they say was not checked', verified_one: 'ArchTime, not the model, added FACT to 1 point after comparing only its numbers and date with the commit; what else it says was not checked',
  inherited: '{count} claims keep FACT because the line above their list cites the commit', inherited_one: '1 claim keeps FACT because the line above its list cites the commit',
  unlabelled: '{count} points have no label, so treat them as unchecked', unlabelled_one: '1 point has no label, so treat it as unchecked',
  checked: 'Checked by ArchTime: {parts}.', today: 'Today {time}',
  // unread-findings
  inOne: ' in {name}', inMany: ' in {n} workspaces', unread: 'You have {count} new conformance findings{where} to review.', unread_one: 'You have 1 new conformance finding{where} to review.',
  // mining-coverage
  preparing: 'Preparing', batch: 'Batch {index}/{count} · {processed}/{total} commits',
  monthSpan: '{from} to {to}', missingItem: '{span} ({n})', andMore: '{list} and {n} more',
  // agent-access
  active: 'Active', expired: 'Expired', revoked: 'Revoked',
  // organizations-api
  other: 'Other', nameLength: 'Use {min} to {max} characters.', atMost: 'Use at most {max} characters.', validEmail: 'Enter a valid email address.',
  lastOwner: 'An organization needs at least one owner. Make someone else an owner first.', personal: 'Personal space', and: ' and ',
  suspendedOne: '{list} is suspended by a System Administrator. Its workspaces are hidden and cannot be opened until it is reactivated; nothing was deleted.',
  suspendedMany: '{list} are suspended by a System Administrator. Its workspaces are hidden and cannot be opened until it is reactivated; nothing was deleted.',
  nameAndUrl: 'Workspace name and repository URL are required.', chooseCredential: "Choose one of the organization's credentials, or use a personal token.",
  tokenRequired: 'A personal access token is required for a private repository.',
  chooseOwner: 'Choose an owner of the organization to own this workspace.',
  chooseManager: 'Choose who manages this workspace: you, someone else, or nobody for now.',
  // tasks
  noTasks: 'No tasks', done: '{done} / {total} done ({pct} %)', created: '{n} new', updated: '{n} updated', unchanged: '{n} unchanged', markedRemoved: '{n} marked removed', restored: '{n} restored',
  imported: 'Imported: {parts}. {count} new commit links.', imported_one: 'Imported: {parts}. 1 new commit link.', unknownKeys: ' Commits also name {keys}, which are not tasks here.',
  noCommit: 'No commit names this task yet.', depsLine: '{added} dependencies added, {removed} removed', depsLine_one: '1 dependency added, {removed} removed',
  noDiagram: '{count} commits: {deps}. Map path prefixes in the Component Diagram to see the components.', noDiagram_one: '1 commit: {deps}. Map path prefixes in the Component Diagram to see the components.',
  cumulativeNote: '{count} of them count changes over commits that were not mined, so these totals include work that may not be this task\'s.', cumulativeNote_one: 'One of them counts changes over commits that were not mined, so these totals include work that may not be this task\'s.',
  inList: ' in {list}', taskSummary: '{count} commits, {arch} changing dependencies between components{where}; {deps}.', taskSummary_one: '1 commit, {arch} changing dependencies between components{where}; {deps}.',
  // project-transfer
  duplicate: '{org} already has a workspace for this repository ("{name}"). Use that workspace, or delete one of them first.',
  losing: '{count} members of this workspace are not in {org} and will lose access: {names}. Invite them to the organization to keep them.',
  losing_one: '1 member of this workspace is not in {org} and will lose access: {names}. Invite them to the organization to keep them.',
  // path-prefixes
  maxPrefixes: 'A component can have at most {max} path prefixes.', badPrefix: '"{value}" is not a path inside the repository. Use a folder or file path such as BE/src/billing.',
  prefixTaken: 'Path prefix "{prefix}" is already mapped to component "{other}"; it cannot also be mapped to "{name}". Each path prefix belongs to one component.',
  // onboarding-context
  srcCommit: 'Commit', srcSnapshot: 'Snapshot', srcEvidence: 'Evidence', srcApproval: 'Approved request',
  askComponent: 'What does the {name} component do in this workspace? What does it depend on, what depends on it, and how has it changed over the commit history?',
  theDecision: 'the design decision "{title}"', askDecision: 'Why was {what} decided? Which commits and components does it concern, and what are its consequences?',
  askCommitTitle: 'What changed in the architecture in the commit "{title}", and why?', askCommit: 'What changed in the architecture in commit {hash}{title}, and why?',
  askMaterial: 'I am about to read the document "{name}". Which components, design decisions and recent changes of this workspace should I know first?',
  askQuestion: 'Help me understand what this question is about, without telling me the answer: {prompt}',
  stepUnavailable: 'The workspace of that learning step is not available to you here, so its question was not filled in.', workspaceUnavailable: 'That workspace is not available to you here.',
  // managed-access
  notMaintainer: 'You do not manage this workspace (any more). Reload the page to see the workspaces you manage now.',
}, {
  accepted: 'Được chấp nhận', fallback: 'Dùng phương án dự phòng', failed: 'Thất bại', cancelled: 'Đã huỷ', answered: 'Đã trả lời', chatRun: 'Trò chuyện Phân tích AI', identifyRun: 'AI nhận diện kiến trúc', pathDraftRun: 'AI viết bản nháp lộ trình học', namesOnly: 'chỉ đặt tên',
  noPrice: 'chưa nhập giá', unpricedRuns: '{count} lần chạy chưa có giá',
  downgraded: '{count} khẳng định được gắn FACT mà không dẫn commit đã mining, nên giờ được ghi là INFERENCE',
  removed: '{count} commit được dẫn không có trong lịch sử đã mining của không gian làm việc này và đã bị bỏ ({list})',
  mismatched: '{count} khẳng định gắn FACT trái với commit được dẫn, hoặc không đối chiếu được với commit đó, nên giờ được ghi là INFERENCE',
  general: '{count} khẳng định nói về toàn bộ lịch sử, riêng các commit được dẫn không chứng minh được, nên không được ghi là FACT',
  reasons: '{count} khẳng định gắn FACT nêu lý do mà commit không ghi, nên giờ được ghi là INFERENCE',
  verified: 'ArchTime, không phải mô hình, đã thêm FACT cho {count} ý sau khi chỉ so số và ngày với commit; phần còn lại của các ý này chưa được kiểm tra',
  inherited: '{count} khẳng định giữ nhãn FACT vì câu dẫn phía trên danh sách có nêu commit',
  unlabelled: '{count} ý không có nhãn, hãy coi như chưa được kiểm tra',
  checked: 'ArchTime đã kiểm tra: {parts}.', today: 'Hôm nay {time}',
  inOne: ' trong {name}', inMany: ' trong {n} không gian làm việc', unread: 'Bạn có {count} phát hiện tuân thủ mới{where} cần xem.',
  preparing: 'Đang chuẩn bị', batch: 'Đợt {index}/{count} · {processed}/{total} commit',
  monthSpan: '{from} đến {to}', missingItem: '{span} ({n})', andMore: '{list} và {n} khoảng khác',
  active: 'Đang dùng', expired: 'Hết hạn', revoked: 'Đã thu hồi',
  other: 'Khác', nameLength: 'Dùng từ {min} đến {max} ký tự.', atMost: 'Dùng tối đa {max} ký tự.', validEmail: 'Hãy nhập địa chỉ email hợp lệ.',
  lastOwner: 'Tổ chức cần ít nhất một chủ sở hữu. Hãy cho người khác làm chủ sở hữu trước.', personal: 'Không gian cá nhân', and: ' và ',
  suspendedOne: '{list} đang bị quản trị viên hệ thống tạm ngưng. Các không gian làm việc của tổ chức bị ẩn và không mở được cho tới khi được kích hoạt lại; không có gì bị xoá.',
  suspendedMany: '{list} đang bị quản trị viên hệ thống tạm ngưng. Các không gian làm việc của các tổ chức này bị ẩn và không mở được cho tới khi được kích hoạt lại; không có gì bị xoá.',
  nameAndUrl: 'Cần có tên không gian làm việc và URL repository.', chooseCredential: 'Hãy chọn một thông tin xác thực của tổ chức, hoặc dùng token cá nhân.',
  tokenRequired: 'Repository riêng tư cần token truy cập cá nhân.',
  chooseOwner: 'Hãy chọn một chủ sở hữu của tổ chức làm chủ không gian làm việc này.',
  chooseManager: 'Hãy chọn người quản lý không gian làm việc này: bạn, người khác, hoặc tạm thời chưa có ai.',
  noTasks: 'Không có task', done: '{done} / {total} xong ({pct} %)', created: '{n} mới', updated: '{n} cập nhật', unchanged: '{n} không đổi', markedRemoved: '{n} đánh dấu đã xoá', restored: '{n} khôi phục',
  imported: 'Đã nhập: {parts}. {count} liên kết commit mới.', unknownKeys: ' Các commit còn nhắc tới {keys}, nhưng đó không phải task ở đây.',
  noCommit: 'Chưa có commit nào nhắc tới task này.', depsLine: '{added} phụ thuộc được thêm, {removed} bị xoá',
  noDiagram: '{count} commit: {deps}. Hãy ánh xạ tiền tố đường dẫn trong Sơ đồ thành phần để thấy các thành phần.',
  cumulativeNote: '{count} commit trong đó tính cả thay đổi của các commit chưa mining, nên tổng này có thể gồm công việc không thuộc task này.',
  inList: ' trong {list}', taskSummary: '{count} commit, {arch} commit thay đổi phụ thuộc giữa các thành phần{where}; {deps}.',
  duplicate: '{org} đã có một không gian làm việc cho repository này ("{name}"). Hãy dùng không gian đó, hoặc xoá một trong hai trước.',
  losing: '{count} thành viên của không gian làm việc này không thuộc {org} và sẽ mất quyền truy cập: {names}. Hãy mời họ vào tổ chức để giữ lại.',
  maxPrefixes: 'Một thành phần có tối đa {max} tiền tố đường dẫn.', badPrefix: '"{value}" không phải đường dẫn bên trong repository. Hãy dùng đường dẫn thư mục hoặc tệp, ví dụ BE/src/billing.',
  prefixTaken: 'Tiền tố đường dẫn "{prefix}" đã được gán cho thành phần "{other}"; không thể gán thêm cho "{name}". Mỗi tiền tố chỉ thuộc một thành phần.',
  srcCommit: 'Commit', srcSnapshot: 'Ảnh chụp', srcEvidence: 'Bằng chứng', srcApproval: 'Yêu cầu đã duyệt',
  askComponent: 'Thành phần {name} làm gì trong không gian làm việc này? Nó phụ thuộc vào gì, cái gì phụ thuộc vào nó, và nó đã thay đổi thế nào qua lịch sử commit?',
  theDecision: 'quyết định thiết kế "{title}"', askDecision: 'Vì sao {what} được đưa ra? Nó liên quan tới những commit và thành phần nào, và hệ quả của nó là gì?',
  askCommitTitle: 'Commit "{title}" đã thay đổi gì trong kiến trúc, và vì sao?', askCommit: 'Commit {hash}{title} đã thay đổi gì trong kiến trúc, và vì sao?',
  askMaterial: 'Tôi sắp đọc tài liệu "{name}". Tôi nên biết trước những thành phần, quyết định thiết kế và thay đổi gần đây nào của không gian làm việc này?',
  askQuestion: 'Giúp tôi hiểu câu hỏi này nói về điều gì, nhưng đừng cho tôi biết đáp án: {prompt}',
  stepUnavailable: 'Bạn không truy cập được không gian làm việc của bước học đó ở đây, nên câu hỏi chưa được điền sẵn.', workspaceUnavailable: 'Bạn không truy cập được không gian làm việc đó ở đây.',
  notMaintainer: 'Bạn không (còn) quản lý không gian làm việc này. Hãy tải lại trang để thấy các không gian làm việc bạn đang quản lý.',
});

export const hx = (key: Parameters<typeof message<typeof HELPER_TEXT.en>>[1], params?: Params): string => message(HELPER_TEXT, key, params);
