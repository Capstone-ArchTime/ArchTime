import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Search } from 'lucide-react';
import InfoPage from '@/components/InfoPage';
import { filterFaq, type FaqGroup as Group } from '@/features/faq-search';
import { useLanguage, useT, type Language } from '@/i18n';


// Answers follow what the app does today: the supported languages come from DependencyExtractor (BE), repository
// addresses from domain/mining/repoUrl.ts (public HTTPS remotes), plans from domain/billing/billing.ts.
const GROUPS: Record<Language, readonly Group[]> = {
  en: [
    { id: 'start', title: 'Getting started', items: [
      { id: 'what', q: 'What does ArchTime do?', a: 'It reads a repository’s Git history and source code and rebuilds how its architecture changed: which components there were, how they depended on each other, and what changed between two revisions, with the evidence for each claim.' },
      { id: 'languages', q: 'Which languages can it analyze?', a: 'JavaScript and TypeScript in the most depth. Java, Kotlin, C#, Python, Go and Ruby are read through their imports and packages. Other files are counted but do not add dependencies.' },
      { id: 'add', q: 'How do I analyze a repository?', a: 'Open Workspaces, create a workspace with the HTTPS address of the repository, then choose Collect data. ArchTime clones the repository, walks its history and draws the architecture when it is done. Only one collection runs per workspace at a time.' },
      { id: 'private', q: 'Can I use a private repository?', a: 'Yes. Give a personal access token that can read the repository when you create the workspace, or use a credential your organization has saved. Tokens are stored encrypted and are never shown again.' },
      { id: 'long', q: 'How long does collecting data take?', a: 'It depends on the number of commits and the size of the code: from a minute for a small project to much longer for a large one. The progress is shown on the workspace, and you can leave the page while it runs.' },
      { id: 'readonly', q: 'Why can’t I see the Collect data or Group with AI buttons?', a: 'They are for the project managers of the workspace. If you were invited as a member you can read everything but not change the analysis; ask a project manager if you need it run again.' },
    ] },
    { id: 'reading', title: 'Reading the results', items: [
      { id: 'labels', q: 'What do FACT, INFERENCE and UNKNOWN mean?', a: 'FACT is read directly from the repository (a file, an import, a commit). INFERENCE is concluded from facts, for example that a group of files forms one component. UNKNOWN means the evidence is not enough to say. Check an inference before relying on it.' },
      { id: 'compare', q: 'How do I see what changed between two versions?', a: 'Open Compare in the workspace and choose a Before and an After snapshot. After is always the newer one. Components that were added, removed, split or merged are marked, with the files behind each change.' },
      { id: 'canonical', q: 'Why is the computed architecture different from our diagram?', a: 'The computed map is grouped from file dependencies. The canonical map is the component diagram a project manager confirms. Conformance findings show where the code no longer follows the confirmed diagram and its rules.' },
    ] },
    { id: 'ai', title: 'AI and privacy', items: [
      { id: 'code', q: 'Does the AI see my code?', a: 'Only when you use an AI feature, and only what that feature needs: file paths, component names, short code excerpts or your question. The page tells you which model and host a request goes to before sending file paths. Your organization can choose a model that runs inside its own network.' },
      { id: 'credit', q: 'What is AI credit?', a: 'Each AI request uses credit from the plan of the space it belongs to. Credit renews every month with the plan and can be topped up on the Plans & billing page. When it runs out, AI features wait for the next month or a top-up; everything else keeps working.' },
      { id: 'delete', q: 'What happens to my data when I delete a workspace?', a: 'Its clone, snapshots, evidence, mining jobs and commit records are deleted. See the Privacy policy for the rest.' },
    ] },
    { id: 'team', title: 'Teams and newcomers', items: [
      { id: 'invite', q: 'How do I invite my team?', a: 'A project manager invites people from the Team page of a workspace; an organization administrator can invite people to the organization and to several of its workspaces in one invitation. The invitation is sent by e-mail.' },
      { id: 'newcomer', q: 'I am new to a project. Where do I start?', a: 'Open the workspace: the Start here tab shows where to begin, who to ask and the learning paths assigned to you. Learning paths walk through the architecture step by step, with short questions along the way.' },
      { id: 'agents', q: 'Can a coding agent use ArchTime?', a: 'Yes. Anyone in a workspace can create their own token on its Agent Access page and connect a coding agent over MCP, so the agent can read the architecture and its rules. Project managers see every token and can revoke any of them.' },
    ] },
    { id: 'account', title: 'Account and plans', items: [
      { id: 'password', q: 'I forgot my password.', a: 'Choose “Forgot password?” on the sign-in page and follow the link sent to your e-mail. If you signed up with GitHub, sign in with GitHub instead.' },
      { id: 'activate', q: 'I did not receive the verification code.', a: 'ArchTime sends a six-digit code, not a link. Check the spam folder, then open “Activate your account” on the sign-in page and choose Resend verification code. A code expires after a few minutes, so use the newest one.' },
      { id: 'language', q: 'How do I change the language or the look?', a: 'Use the language and theme switches at the top of the page. Signed in, the choice is saved to your account.' },
      { id: 'plans', q: 'Which plans are there, and do they renew automatically?', a: 'A personal space is Free or Pro, an organization Free or Team; current prices and limits are on the Plans & billing page. Everything is prepaid and nothing renews by itself. When a plan ends the space returns to Free and keeps its data.' },
    ] },
  ],
  vi: [
    { id: 'start', title: 'Bắt đầu', items: [
      { id: 'what', q: 'ArchTime làm gì?', a: 'ArchTime đọc lịch sử Git và mã nguồn của repository để dựng lại quá trình kiến trúc thay đổi: có những thành phần nào, chúng phụ thuộc nhau ra sao, và điều gì thay đổi giữa hai phiên bản, kèm bằng chứng cho từng nhận định.' },
      { id: 'languages', q: 'Hệ thống phân tích được những ngôn ngữ nào?', a: 'JavaScript và TypeScript được phân tích sâu nhất. Java, Kotlin, C#, Python, Go và Ruby được đọc qua import và package. Các tệp khác vẫn được đếm nhưng không tạo phụ thuộc.' },
      { id: 'add', q: 'Làm sao để phân tích một repository?', a: 'Mở Không gian làm việc, tạo không gian mới với địa chỉ HTTPS của repository, rồi chọn Thu thập dữ liệu. ArchTime sẽ clone repository, đi qua lịch sử và vẽ kiến trúc khi xong. Mỗi không gian chỉ chạy một lượt thu thập tại một thời điểm.' },
      { id: 'private', q: 'Có dùng được repository riêng tư không?', a: 'Có. Khi tạo không gian, hãy nhập personal access token có quyền đọc repository, hoặc dùng thông tin xác thực tổ chức của bạn đã lưu. Token được lưu mã hoá và không bao giờ hiển thị lại.' },
      { id: 'long', q: 'Thu thập dữ liệu mất bao lâu?', a: 'Tuỳ số commit và kích thước mã nguồn: khoảng một phút với dự án nhỏ, lâu hơn nhiều với dự án lớn. Tiến độ hiển thị ngay trên không gian làm việc, và bạn có thể rời trang trong lúc chờ.' },
      { id: 'readonly', q: 'Sao tôi không thấy nút Thu thập dữ liệu hay Nhóm bằng AI?', a: 'Các nút này dành cho quản lý dự án của không gian làm việc. Nếu được mời với vai trò thành viên, bạn xem được mọi thứ nhưng không thay đổi được kết quả phân tích; hãy nhờ quản lý dự án chạy lại khi cần.' },
    ] },
    { id: 'reading', title: 'Đọc kết quả', items: [
      { id: 'labels', q: 'FACT, INFERENCE và UNKNOWN nghĩa là gì?', a: 'FACT là dữ kiện đọc trực tiếp từ repository (một tệp, một import, một commit). INFERENCE là điều suy ra từ dữ kiện, ví dụ một nhóm tệp tạo thành một thành phần. UNKNOWN nghĩa là chưa đủ bằng chứng để kết luận. Hãy kiểm tra suy luận trước khi dựa vào nó.' },
      { id: 'compare', q: 'Làm sao xem điều gì thay đổi giữa hai phiên bản?', a: 'Mở So sánh trong không gian làm việc và chọn snapshot Trước và Sau. Sau luôn là bản mới hơn. Các thành phần được thêm, bị xoá, tách hay gộp đều được đánh dấu, kèm các tệp đứng sau từng thay đổi.' },
      { id: 'canonical', q: 'Sao kiến trúc tính tự động khác với sơ đồ của nhóm?', a: 'Bản đồ tính tự động được nhóm từ phụ thuộc giữa các tệp. Bản đồ chính thức là sơ đồ thành phần do quản lý dự án xác nhận. Kết quả kiểm tra tuân thủ cho thấy chỗ nào mã nguồn không còn theo sơ đồ đã xác nhận và các quy tắc của nó.' },
    ] },
    { id: 'ai', title: 'AI và quyền riêng tư', items: [
      { id: 'code', q: 'AI có thấy mã nguồn của tôi không?', a: 'Chỉ khi bạn dùng một tính năng AI, và chỉ phần tính năng đó cần: đường dẫn tệp, tên thành phần, đoạn mã ngắn hoặc câu hỏi của bạn. Trang sẽ cho biết yêu cầu được gửi tới mô hình và máy chủ nào trước khi gửi đường dẫn tệp. Tổ chức của bạn có thể chọn mô hình chạy ngay trong mạng nội bộ.' },
      { id: 'credit', q: 'AI credit là gì?', a: 'Mỗi yêu cầu AI dùng credit từ gói của không gian chứa nó. Credit được làm mới hằng tháng theo gói và có thể nạp thêm ở trang Gói & thanh toán. Khi hết credit, các tính năng AI chờ sang tháng mới hoặc đến khi nạp thêm; mọi tính năng khác vẫn chạy bình thường.' },
      { id: 'delete', q: 'Dữ liệu của tôi ra sao khi xoá không gian làm việc?', a: 'Bản clone, snapshot, bằng chứng, tác vụ khai thác và bản ghi commit của nó đều bị xoá. Xem Chính sách bảo mật để biết thêm.' },
    ] },
    { id: 'team', title: 'Nhóm và người mới', items: [
      { id: 'invite', q: 'Làm sao mời nhóm của tôi?', a: 'Quản lý dự án mời thành viên từ trang Nhóm của không gian làm việc; quản trị tổ chức có thể mời người vào tổ chức và vào nhiều không gian làm việc của tổ chức trong một lời mời. Lời mời được gửi qua e-mail.' },
      { id: 'newcomer', q: 'Tôi mới vào dự án. Nên bắt đầu từ đâu?', a: 'Mở không gian làm việc: tab Bắt đầu cho biết nên xem gì trước, nên hỏi ai và các lộ trình học được giao cho bạn. Lộ trình học dẫn bạn qua kiến trúc từng bước, kèm vài câu hỏi ngắn trên đường đi.' },
      { id: 'agents', q: 'Coding agent có dùng được ArchTime không?', a: 'Có. Mỗi thành viên của không gian làm việc tự tạo token của mình ở trang Quyền truy cập của agent và kết nối coding agent qua MCP, để agent đọc được kiến trúc và các quy tắc của nó. Quản lý dự án thấy mọi token và có thể thu hồi bất kỳ token nào.' },
    ] },
    { id: 'account', title: 'Tài khoản và gói dịch vụ', items: [
      { id: 'password', q: 'Tôi quên mật khẩu.', a: 'Chọn “Quên mật khẩu?” ở trang đăng nhập và làm theo đường dẫn gửi tới e-mail của bạn. Nếu bạn đăng ký bằng GitHub, hãy đăng nhập bằng GitHub.' },
      { id: 'activate', q: 'Tôi không nhận được mã xác minh.', a: 'ArchTime gửi mã sáu chữ số, không phải đường dẫn. Hãy kiểm tra thư mục spam, rồi mở “Kích hoạt tài khoản” ở trang đăng nhập và chọn Gửi lại mã xác minh. Mã hết hạn sau vài phút, nên hãy dùng mã mới nhất.' },
      { id: 'language', q: 'Làm sao đổi ngôn ngữ hoặc giao diện?', a: 'Dùng nút chuyển ngôn ngữ và giao diện ở đầu trang. Khi đã đăng nhập, lựa chọn được lưu vào tài khoản của bạn.' },
      { id: 'plans', q: 'Có những gói nào, và gói có tự gia hạn không?', a: 'Không gian cá nhân có gói Free hoặc Pro, tổ chức có gói Free hoặc Team; giá và giới hạn hiện tại có ở trang Gói & thanh toán. Mọi khoản đều trả trước và không gói nào tự gia hạn. Khi gói hết hạn, không gian quay về Free và vẫn giữ dữ liệu.' },
    ] },
  ],
};

const TEXT: Record<Language, { intro: string; search: string; none: string; more: string; support: string }> = {
  en: { intro: 'Short answers to what people ask most. Each answer opens on its own; the search looks through questions and answers.', search: 'Search the questions', none: 'No question matches “{q}”.', more: 'Did not find your answer?', support: 'Ask on the Support page' },
  vi: { intro: 'Câu trả lời ngắn cho những điều mọi người hỏi nhiều nhất. Mỗi câu trả lời mở riêng; ô tìm kiếm tìm trong cả câu hỏi và câu trả lời.', search: 'Tìm trong các câu hỏi', none: 'Không có câu hỏi nào khớp với “{q}”.', more: 'Chưa tìm thấy câu trả lời?', support: 'Hỏi ở trang Hỗ trợ' },
};

/** Frequently asked questions, grouped, each opening on its own, with a search over questions and answers. */
export default function Faq() {
  const t = useT(), language = useLanguage(), text = TEXT[language];
  const [query, setQuery] = useState('');
  const groups = filterFaq(GROUPS[language], query);

  return (
    <InfoPage title={t('info.faq')} intro={<p>{text.intro}</p>} toc={query.trim() ? undefined : groups}>
      <label className="relative block">
        <span className="sr-only">{text.search}</span>
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--at-muted)]" />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={text.search}
          className="h-11 w-full rounded border border-[var(--at-line)] bg-[var(--at-panel)] pl-10 pr-3 text-sm text-[var(--at-text)] placeholder:text-[var(--at-muted)] focus:border-[var(--at-accent)] focus:outline-none" />
      </label>

      {groups.length === 0 && <p role="status" className="text-[var(--at-muted)]">{text.none.replace('{q}', query.trim())}</p>}

      {groups.map(g => (
        <section key={g.id} id={g.id} aria-labelledby={`${g.id}-title`} className="scroll-mt-32">
          <h2 id={`${g.id}-title`} className="mb-3 text-xl font-semibold text-[var(--at-text-strong)]">{g.title}</h2>
          <div className="divide-y divide-[var(--at-line)] rounded border border-[var(--at-line)] bg-[var(--at-panel)]">
            {g.items.map(item => (
              <details key={item.id} id={`${g.id}-${item.id}`} className="group" open={!!query.trim() || undefined}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 font-medium text-[var(--at-text-strong)] hover:bg-[var(--at-panel-2)] [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[var(--at-muted)] transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <p className="px-4 pb-4 leading-relaxed text-[var(--at-text)]">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      ))}

      <p className="border-t border-[var(--at-line)] pt-6 text-[var(--at-muted)]">
        {text.more} <Link to="/support" className="font-medium text-[var(--at-link)] hover:underline">{text.support}</Link>
      </p>
    </InfoPage>
  );
}
