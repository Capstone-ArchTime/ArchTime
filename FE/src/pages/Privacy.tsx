import { Link } from 'react-router-dom';
import InfoPage, { InfoSections, type InfoSection } from '@/components/InfoPage';
import { LEGAL_UPDATED } from '@/features/info-pages';
import { useLanguage, useT, type Language } from '@/i18n';
import { formatDate } from '@/i18n/format';

// What is written here follows what the back end does: passwords are bcrypt hashes; repository tokens, organization
// credentials, Jira tokens and model API keys are AES-256-GCM; GitHub sign-in asks for read:user and user:email only;
// deleting a workspace removes its clone and mined data (MiningService); payments go through MoMo or PayOS.
const SECTIONS: Record<Language, readonly InfoSection[]> = {
  en: [
    { id: 'collect', title: 'What ArchTime keeps', body: [
      { list: [
        'Your account: name, e-mail address, role, preferred language and look. Your password is never stored, only a one-way hash of it (bcrypt).',
        'GitHub sign-in: ArchTime asks GitHub only for your public profile and e-mail address (read:user, user:email). It does not get access to your repositories that way.',
        'Workspaces: the repository address, a clone of the repository on the ArchTime server, and what is mined from it — commits with their authors’ names and e-mail addresses as Git records them, snapshots, files, dependencies, components and evidence.',
        'What you write: notes, design decisions, architecture rules, proposals, learning paths and questions you ask the AI.',
        'Records the service needs: AI usage and credit, plan orders and payment status, notifications, and an audit log of administrative actions and refused requests.',
      ] },
    ] },
    { id: 'secrets', title: 'Tokens and keys', body: [
      'Access tokens of private repositories, organization credentials, Jira API tokens and the API keys of AI models are stored encrypted (AES-256-GCM) and are never sent back to the browser. A coding-agent token is checked against a hash of it.',
      'Your sign-in session is kept in this browser: in local storage when you choose to stay signed in, otherwise in session storage, which is cleared when the browser closes. Signing out removes it.',
    ] },
    { id: 'use', title: 'How it is used', body: [
      { list: [
        'to mine repositories and show their architecture, history and comparisons to the members of the workspace;',
        'to send the e-mails the service needs: activation, password reset, invitations and notifications;',
        'to count AI usage against the plan’s credit and to activate the plans you pay for;',
        'to keep the service safe: to find abuse and to understand errors.',
      ] },
      'ArchTime does not sell your data, show advertising, or use third-party analytics or tracking cookies.',
    ] },
    { id: 'shared', title: 'Who else receives it', body: [
      { list: [
        'Members of a workspace or an organization see what belongs to it, according to their role.',
        'AI providers: when you use an AI feature, the text it needs — such as file paths, component names, code excerpts or your question — is sent to the model your administrator or organization configured (Anthropic, Google Gemini, or a service with an OpenAI-compatible interface, which may run inside your own network). The page says where a request goes before sending file paths.',
        'Payment gateways (MoMo, PayOS) receive the amount and the order code. ArchTime never sees or stores card or wallet details.',
        'Jira, when a project manager connects it, receives and returns the issues of that project.',
        'The e-mail service that delivers ArchTime’s messages receives your address and the message.',
      ] },
    ] },
    { id: 'retention', title: 'How long it is kept', body: [
      { list: [
        'A workspace’s clone and mined data stay until the workspace is deleted; deleting it removes the clone, snapshots, evidence, mining jobs and commit records.',
        'When a paid plan ends, nothing is deleted; the space returns to the Free plan.',
        'Your account stays until it is removed. An account can be deactivated by an administrator; to have yours removed, ask on the Support page.',
      ] },
    ] },
    { id: 'rights', title: 'Your choices', body: [
      { list: [
        'See and correct your name, language and look on your Profile and Settings pages.',
        'Delete a workspace you manage, which removes its data as described above; to leave one you were invited to, ask its project manager.',
        'Ask for a copy of your data or for your account to be removed through the Support page.',
      ] },
    ] },
    { id: 'changes', title: 'Changes to this policy', body: [
      'This policy changes when ArchTime handles data differently. The date at the top says when it last changed.',
    ] },
  ],
  vi: [
    { id: 'collect', title: 'ArchTime lưu những gì', body: [
      { list: [
        'Tài khoản: tên, địa chỉ e-mail, vai trò, ngôn ngữ và giao diện bạn chọn. Mật khẩu không bao giờ được lưu, chỉ lưu bản băm một chiều của nó (bcrypt).',
        'Đăng nhập bằng GitHub: ArchTime chỉ xin GitHub hồ sơ công khai và địa chỉ e-mail của bạn (read:user, user:email), không có quyền truy cập repository của bạn qua đường này.',
        'Không gian làm việc: địa chỉ repository, một bản clone của repository trên máy chủ ArchTime, và dữ liệu khai thác từ đó: commit kèm tên và e-mail tác giả như Git ghi lại, snapshot, tệp, phụ thuộc, thành phần và bằng chứng.',
        'Nội dung bạn viết: ghi chú, quyết định thiết kế, quy tắc kiến trúc, đề xuất, lộ trình học và câu hỏi bạn gửi cho AI.',
        'Bản ghi cần cho dịch vụ: mức dùng AI và credit, đơn hàng gói dịch vụ và trạng thái thanh toán, thông báo, và nhật ký kiểm toán các thao tác quản trị cùng các yêu cầu bị từ chối.',
      ] },
    ] },
    { id: 'secrets', title: 'Token và khoá', body: [
      'Access token của repository riêng tư, thông tin xác thực của tổ chức, API token của Jira và API key của các mô hình AI được lưu mã hoá (AES-256-GCM) và không bao giờ được gửi ngược về trình duyệt. Token của coding agent được kiểm tra bằng bản băm của nó.',
      'Phiên đăng nhập được giữ trong trình duyệt này: trong local storage khi bạn chọn duy trì đăng nhập, nếu không thì trong session storage, bị xoá khi đóng trình duyệt. Đăng xuất sẽ xoá phiên.',
    ] },
    { id: 'use', title: 'Dữ liệu được dùng để làm gì', body: [
      { list: [
        'khai thác repository và hiển thị kiến trúc, lịch sử và các so sánh cho thành viên của không gian làm việc;',
        'gửi các e-mail cần thiết: kích hoạt, đặt lại mật khẩu, lời mời và thông báo;',
        'tính mức dùng AI vào credit của gói và kích hoạt các gói bạn đã thanh toán;',
        'giữ an toàn cho dịch vụ: phát hiện lạm dụng và tìm hiểu lỗi.',
      ] },
      'ArchTime không bán dữ liệu của bạn, không hiển thị quảng cáo, không dùng công cụ phân tích của bên thứ ba hay cookie theo dõi.',
    ] },
    { id: 'shared', title: 'Ai khác nhận được dữ liệu', body: [
      { list: [
        'Thành viên của không gian làm việc hoặc tổ chức thấy những gì thuộc về nơi đó, theo vai trò của họ.',
        'Nhà cung cấp AI: khi bạn dùng tính năng AI, phần nội dung cần thiết như đường dẫn tệp, tên thành phần, đoạn mã hoặc câu hỏi của bạn được gửi tới mô hình do quản trị viên hoặc tổ chức cấu hình (Anthropic, Google Gemini, hoặc dịch vụ có giao diện tương thích OpenAI, có thể chạy ngay trong mạng nội bộ của bạn). Trang sẽ cho biết yêu cầu đi đâu trước khi gửi đường dẫn tệp.',
        'Cổng thanh toán (MoMo, PayOS) nhận số tiền và mã đơn hàng. ArchTime không bao giờ thấy hay lưu thông tin thẻ hoặc ví.',
        'Jira, khi quản lý dự án kết nối, nhận và trả về các issue của dự án đó.',
        'Dịch vụ gửi e-mail của ArchTime nhận địa chỉ của bạn và nội dung thư.',
      ] },
    ] },
    { id: 'retention', title: 'Dữ liệu được giữ trong bao lâu', body: [
      { list: [
        'Bản clone và dữ liệu khai thác của một không gian làm việc được giữ đến khi không gian đó bị xoá; xoá không gian sẽ xoá bản clone, snapshot, bằng chứng, tác vụ khai thác và bản ghi commit.',
        'Khi gói trả phí hết hạn, không có gì bị xoá; không gian quay về gói Free.',
        'Tài khoản được giữ đến khi bị xoá. Quản trị viên có thể vô hiệu hoá tài khoản; để yêu cầu xoá tài khoản của bạn, hãy gửi yêu cầu qua trang Hỗ trợ.',
      ] },
    ] },
    { id: 'rights', title: 'Quyền lựa chọn của bạn', body: [
      { list: [
        'Xem và sửa tên, ngôn ngữ và giao diện ở trang Hồ sơ và Cài đặt.',
        'Xoá không gian làm việc bạn quản lý, dữ liệu sẽ bị xoá như mô tả ở trên; muốn rời một không gian bạn được mời vào, hãy nhờ quản lý dự án của nó.',
        'Yêu cầu bản sao dữ liệu hoặc xoá tài khoản qua trang Hỗ trợ.',
      ] },
    ] },
    { id: 'changes', title: 'Thay đổi chính sách', body: [
      'Chính sách này thay đổi khi ArchTime xử lý dữ liệu theo cách khác. Ngày ở đầu trang cho biết lần cập nhật gần nhất.',
    ] },
  ],
};

const INTRO: Record<Language, [string, string, string]> = {
  en: ['This policy says what ArchTime keeps about you and your repositories, why, who else receives it, and for how long. It is part of the ', 'Terms of use', '.'],
  vi: ['Chính sách này cho biết ArchTime lưu gì về bạn và repository của bạn, để làm gì, ai khác nhận được và giữ trong bao lâu. Chính sách là một phần của ', 'Điều khoản sử dụng', '.'],
};

/** The privacy policy: what is kept, how it is protected and used, who receives it, how long, and what can be asked for. */
export default function Privacy() {
  const t = useT(), language = useLanguage(), sections = SECTIONS[language], [a, terms, b] = INTRO[language];
  return (
    <InfoPage title={t('info.privacy')} updated={formatDate(LEGAL_UPDATED, { dateStyle: 'long' }, language)} toc={sections}
      intro={<p>{a}<Link to="/terms" className="text-[var(--at-link)] hover:underline">{terms}</Link>{b}</p>}>
      <InfoSections sections={sections} />
    </InfoPage>
  );
}
