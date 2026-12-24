import { Link } from 'react-router-dom';
import InfoPage, { InfoSections, type InfoSection } from '@/components/InfoPage';
import { LEGAL_UPDATED } from '@/features/info-pages';
import { useLanguage, useT, type Language } from '@/i18n';
import { formatDate } from '@/i18n/format';

// The text of each language is written out whole here, beside the page, so a section reads as one piece in both.
const SECTIONS: Record<Language, readonly InfoSection[]> = {
  en: [
    { id: 'service', title: 'The service', body: [
      'ArchTime reconstructs how the architecture of a software project changed over time from its Git history and source code. It shows components, dependencies and their evolution, compares revisions, checks architecture rules and helps newcomers learn a codebase.',
      'ArchTime is a capstone project. It is offered as it is, for learning, research and evaluation, without a promise of availability or of support hours.',
    ] },
    { id: 'accounts', title: 'Your account', body: [
      'You need an account to use ArchTime. You can register with an e-mail address and a password, or sign in with GitHub.',
      { list: [
        'Give a real name and an e-mail address you can read: activation, password resets and invitations are sent there.',
        'Keep your password and any token ArchTime gives you (for example a coding-agent token) to yourself. You are responsible for what is done with them.',
        'One account is for one person. Do not share it, and do not make accounts for others without their consent.',
        'What you may do in a workspace or an organization depends on the role you were given there (member, project manager, organization administrator).',
      ] },
    ] },
    { id: 'repositories', title: 'Repositories and your content', body: [
      'Only connect a repository you are allowed to analyze: one you own, or one whose owner or license lets you. For a private repository you give ArchTime an access token, or your organization gives a shared credential.',
      'You keep every right to your code and to what you write in ArchTime (notes, decisions, rules, learning paths). You allow ArchTime to clone, store and process them only to provide the service to you and to the members of your workspace.',
      'Deleting a workspace removes its clone and everything mined from it. See the Privacy policy for what is kept and for how long.',
    ] },
    { id: 'ai', title: 'AI features', body: [
      'Some features ask an AI model: naming and grouping components, answering questions about a workspace, explaining a diagram, drafting learning-path questions. The model is the one your administrator or organization chose; the page says where a request goes before anything is sent.',
      'AI answers can be wrong. ArchTime marks what it shows as FACT (read from the repository), INFERENCE (concluded from facts) or UNKNOWN. Check an inference before you act on it, and do not treat it as professional advice.',
    ] },
    { id: 'plans', title: 'Plans, AI credit and payment', body: [
      { list: [
        'A personal space is Free or Pro; an organization is Free or Team. Each plan has a monthly AI credit; a plan’s limits are shown on the Plans & billing page before you pay.',
        'Everything is prepaid through a payment gateway (MoMo or PayOS). Nothing is charged automatically and nothing renews by itself.',
        'When a paid plan ends, the space returns to Free. Its data is kept; only the limits of Free apply again.',
        'If you were charged by mistake or a payment did not activate your plan, contact support with the order code shown on the Plans & billing page.',
      ] },
    ] },
    { id: 'use', title: 'Acceptable use', body: [
      'Do not use ArchTime to:',
      { list: [
        'attack, overload or probe the service or its users, or try to get around a role, a plan limit or the AI credit;',
        'reach data of a workspace or an organization you were not invited to;',
        'connect a repository you have no right to analyze, or store content that is unlawful or harmful;',
        'collect data from ArchTime automatically, except through the access it offers for it (coding-agent tokens, the API) and within their limits.',
      ] },
      'An administrator may suspend an account that breaks these terms, and remove what it added.',
    ] },
    { id: 'liability', title: 'Limits of responsibility', body: [
      'ArchTime is provided “as is”. The team does its best to keep it working and your data safe, but cannot guarantee that it is always available, free of errors, or that its analysis is complete. To the extent the law allows, the team is not liable for losses from using it or from decisions based on its output.',
    ] },
    { id: 'changes', title: 'Changes to these terms', body: [
      'These terms may change as ArchTime does. The date at the top says when they last changed. Using ArchTime after a change means you accept the new terms; if you do not, stop using it and ask for your account to be removed.',
    ] },
  ],
  vi: [
    { id: 'service', title: 'Về dịch vụ', body: [
      'ArchTime tái hiện quá trình thay đổi kiến trúc của một dự án phần mềm từ lịch sử Git và mã nguồn. Hệ thống cho thấy các thành phần, phụ thuộc và cách chúng tiến hoá, so sánh các phiên bản, kiểm tra quy tắc kiến trúc và giúp người mới làm quen với codebase.',
      'ArchTime là một đồ án tốt nghiệp. Dịch vụ được cung cấp nguyên trạng, phục vụ học tập, nghiên cứu và đánh giá, không cam kết thời gian hoạt động hay giờ hỗ trợ.',
    ] },
    { id: 'accounts', title: 'Tài khoản của bạn', body: [
      'Bạn cần một tài khoản để dùng ArchTime. Bạn có thể đăng ký bằng e-mail và mật khẩu, hoặc đăng nhập bằng GitHub.',
      { list: [
        'Hãy dùng tên thật và một địa chỉ e-mail bạn đọc được: thư kích hoạt, đặt lại mật khẩu và lời mời đều gửi về đó.',
        'Giữ kín mật khẩu và mọi token ArchTime cấp cho bạn (ví dụ token cho coding agent). Bạn chịu trách nhiệm về những gì được làm bằng chúng.',
        'Mỗi tài khoản dành cho một người. Không chia sẻ tài khoản, và không tạo tài khoản cho người khác khi chưa được họ đồng ý.',
        'Những gì bạn được làm trong một không gian làm việc hay tổ chức phụ thuộc vào vai trò được giao ở đó (thành viên, quản lý dự án, quản trị tổ chức).',
      ] },
    ] },
    { id: 'repositories', title: 'Repository và nội dung của bạn', body: [
      'Chỉ kết nối repository mà bạn được phép phân tích: repository của bạn, hoặc repository mà chủ sở hữu hay giấy phép cho phép. Với repository riêng tư, bạn cung cấp access token, hoặc tổ chức của bạn cung cấp một thông tin xác thực dùng chung.',
      'Bạn giữ mọi quyền đối với mã nguồn và những gì bạn viết trong ArchTime (ghi chú, quyết định, quy tắc, lộ trình học). Bạn cho phép ArchTime clone, lưu trữ và xử lý chúng chỉ để cung cấp dịch vụ cho bạn và các thành viên trong không gian làm việc.',
      'Xoá một không gian làm việc sẽ xoá bản clone và mọi dữ liệu đã khai thác từ nó. Xem Chính sách bảo mật để biết dữ liệu nào được giữ lại và trong bao lâu.',
    ] },
    { id: 'ai', title: 'Các tính năng AI', body: [
      'Một số tính năng gửi yêu cầu tới mô hình AI: đặt tên và nhóm thành phần, trả lời câu hỏi về không gian làm việc, giải thích sơ đồ, soạn câu hỏi cho lộ trình học. Mô hình được dùng là mô hình do quản trị viên hoặc tổ chức của bạn chọn; trang sẽ cho biết yêu cầu được gửi đi đâu trước khi gửi.',
      'Câu trả lời của AI có thể sai. ArchTime đánh dấu những gì hiển thị là FACT (đọc từ repository), INFERENCE (suy ra từ dữ kiện) hoặc UNKNOWN. Hãy kiểm tra một suy luận trước khi hành động theo nó, và đừng coi đó là tư vấn chuyên môn.',
    ] },
    { id: 'plans', title: 'Gói dịch vụ, AI credit và thanh toán', body: [
      { list: [
        'Không gian cá nhân có gói Free hoặc Pro; tổ chức có gói Free hoặc Team. Mỗi gói có AI credit hằng tháng; giới hạn của từng gói được hiển thị ở trang Gói & thanh toán trước khi bạn trả tiền.',
        'Mọi khoản đều trả trước qua cổng thanh toán (MoMo hoặc PayOS). Không có khoản nào bị trừ tự động và không gói nào tự gia hạn.',
        'Khi gói trả phí hết hạn, không gian quay về gói Free. Dữ liệu vẫn được giữ; chỉ áp dụng lại giới hạn của gói Free.',
        'Nếu bạn bị trừ tiền nhầm hoặc đã thanh toán mà gói chưa được kích hoạt, hãy liên hệ hỗ trợ kèm mã đơn hàng ở trang Gói & thanh toán.',
      ] },
    ] },
    { id: 'use', title: 'Quy định sử dụng', body: [
      'Không dùng ArchTime để:',
      { list: [
        'tấn công, làm quá tải hay dò quét dịch vụ hoặc người dùng, hay tìm cách vượt qua vai trò, giới hạn gói hoặc AI credit;',
        'truy cập dữ liệu của không gian làm việc hay tổ chức mà bạn không được mời vào;',
        'kết nối repository mà bạn không có quyền phân tích, hoặc lưu trữ nội dung trái pháp luật hay gây hại;',
        'tự động thu thập dữ liệu từ ArchTime, trừ khi qua các kênh hệ thống cung cấp sẵn (token cho coding agent, API) và trong giới hạn của chúng.',
      ] },
      'Quản trị viên có thể tạm khoá tài khoản vi phạm các điều khoản này và gỡ những gì tài khoản đó đã thêm.',
    ] },
    { id: 'liability', title: 'Giới hạn trách nhiệm', body: [
      'ArchTime được cung cấp “nguyên trạng”. Nhóm phát triển cố gắng giữ hệ thống hoạt động và dữ liệu của bạn an toàn, nhưng không thể đảm bảo hệ thống luôn sẵn sàng, không có lỗi, hay kết quả phân tích luôn đầy đủ. Trong phạm vi pháp luật cho phép, nhóm không chịu trách nhiệm về thiệt hại phát sinh từ việc sử dụng hệ thống hoặc từ các quyết định dựa trên kết quả của nó.',
    ] },
    { id: 'changes', title: 'Thay đổi điều khoản', body: [
      'Các điều khoản này có thể thay đổi khi ArchTime thay đổi. Ngày ở đầu trang cho biết lần cập nhật gần nhất. Tiếp tục dùng ArchTime sau khi có thay đổi nghĩa là bạn chấp nhận điều khoản mới; nếu không đồng ý, hãy ngừng sử dụng và yêu cầu xoá tài khoản.',
    ] },
  ],
};

const INTRO: Record<Language, [string, string, string, string]> = {
  en: ['These terms apply when you use ArchTime. By creating an account or signing in you agree to them and to the ', 'Privacy policy', '. Questions are welcome on the ', 'Support page.'],
  vi: ['Các điều khoản này áp dụng khi bạn sử dụng ArchTime. Khi tạo tài khoản hoặc đăng nhập, bạn đồng ý với các điều khoản này và ', 'Chính sách bảo mật', '. Nếu có thắc mắc, hãy xem ', 'trang Hỗ trợ.'],
};

/** The terms of use: what someone agrees to when they register or sign in. */
export default function Terms() {
  const t = useT(), language = useLanguage(), sections = SECTIONS[language], [a, privacy, b, support] = INTRO[language];
  return (
    <InfoPage title={t('info.terms')} updated={formatDate(LEGAL_UPDATED, { dateStyle: 'long' }, language)} toc={sections}
      intro={<p>{a}<Link to="/privacy" className="text-[var(--at-link)] hover:underline">{privacy}</Link>{b}<Link to="/support" className="text-[var(--at-link)] hover:underline">{support}</Link></p>}>
      <InfoSections sections={sections} />
    </InfoPage>
  );
}
