import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Check, Copy, Mail, ShieldAlert, Users } from 'lucide-react';
import { useAuth } from '@/auth/auth-context';
import InfoPage from '@/components/InfoPage';
import { supportEmail } from '@/features/info-pages';
import { buildReport, mailtoLink, REPORT_TOPICS, type ReportTopic } from '@/features/support-report';
import { useLanguage, useT, type Language } from '@/i18n';

const TEXT: Record<Language, {
  intro: string; faqTitle: string; faqBody: string; faqLink: string; teamTitle: string; teamBody: string; mailTitle: string; mailBody: string;
  noMail: string; reportTitle: string; reportIntro: string; topic: string; topics: Record<ReportTopic, string>; where: string; wherePh: string;
  what: string; whatPh: string; whatNeeded: string; prepare: string; preview: string; openMail: string; copy: string; copied: string; copyFailed: string;
  secretsTitle: string; secrets: string; privacyTitle: string; privacy: string;
}> = {
  en: {
    intro: 'Most questions have a short answer in the FAQ. For a problem in a workspace, the people who run it can usually help fastest; for anything else, prepare a report below.',
    faqTitle: 'Common questions', faqBody: 'Mining, private repositories, AI credit, plans, passwords and more.', faqLink: 'Open the FAQ',
    teamTitle: 'Your project manager or administrator', teamBody: 'They can run the analysis again, change your role, invite people and see the AI usage of the workspace. The Start here tab of a workspace says who to ask.',
    mailTitle: 'Write to the ArchTime team', mailBody: 'For errors, payments that did not activate a plan, and requests about your data.',
    noMail: 'This installation has no support address. Prepare the report below and send it to your administrator.',
    reportTitle: 'Report a problem', reportIntro: 'The report is put together here, in your browser; nothing is sent until you send it yourself.',
    topic: 'Topic', topics: { bug: 'Something does not work', mining: 'Collecting data or analysis', ai: 'AI features or credit', billing: 'Payment or plan', account: 'Account or sign-in', data: 'My data (copy or deletion)', other: 'Something else' },
    where: 'Where it happened (optional)', wherePh: 'The page address or the workspace name',
    what: 'What happened', whatPh: 'What you did, what you expected, and what you saw instead. Add an order code for a payment.', whatNeeded: 'Describe what happened.',
    prepare: 'Prepare report', preview: 'Your report', openMail: 'Open in e-mail', copy: 'Copy report', copied: 'Copied', copyFailed: 'Could not copy; select the text and copy it.',
    secretsTitle: 'Never send passwords or tokens', secrets: 'Nobody from ArchTime will ask for your password, a verification code, an access token or an API key. Leave them out of reports and screenshots.',
    privacyTitle: 'Requests about your data', privacy: 'To get a copy of your data or to have your account removed, choose “My data” as the topic. See the Privacy policy for what is kept.',
  },
  vi: {
    intro: 'Phần lớn câu hỏi đã có câu trả lời ngắn trong FAQ. Với sự cố trong một không gian làm việc, người quản lý không gian đó thường giúp được nhanh nhất; với các vấn đề khác, hãy soạn báo cáo ở dưới.',
    faqTitle: 'Câu hỏi thường gặp', faqBody: 'Khai thác dữ liệu, repository riêng tư, AI credit, gói dịch vụ, mật khẩu và nhiều nội dung khác.', faqLink: 'Mở FAQ',
    teamTitle: 'Quản lý dự án hoặc quản trị viên của bạn', teamBody: 'Họ có thể chạy lại phân tích, đổi vai trò của bạn, mời thành viên và xem mức dùng AI của không gian làm việc. Tab Bắt đầu của không gian làm việc cho biết nên hỏi ai.',
    mailTitle: 'Viết cho nhóm ArchTime', mailBody: 'Dành cho lỗi hệ thống, thanh toán chưa kích hoạt gói, và các yêu cầu về dữ liệu của bạn.',
    noMail: 'Bản cài đặt này chưa có địa chỉ hỗ trợ. Hãy soạn báo cáo ở dưới và gửi cho quản trị viên của bạn.',
    reportTitle: 'Báo cáo sự cố', reportIntro: 'Báo cáo được soạn ngay trong trình duyệt của bạn; không có gì được gửi đi cho đến khi bạn tự gửi.',
    topic: 'Chủ đề', topics: { bug: 'Có chức năng không hoạt động', mining: 'Thu thập dữ liệu hoặc phân tích', ai: 'Tính năng AI hoặc credit', billing: 'Thanh toán hoặc gói dịch vụ', account: 'Tài khoản hoặc đăng nhập', data: 'Dữ liệu của tôi (bản sao hoặc xoá)', other: 'Vấn đề khác' },
    where: 'Xảy ra ở đâu (không bắt buộc)', wherePh: 'Địa chỉ trang hoặc tên không gian làm việc',
    what: 'Chuyện gì đã xảy ra', whatPh: 'Bạn đã làm gì, mong đợi điều gì và thực tế thấy gì. Với thanh toán, hãy thêm mã đơn hàng.', whatNeeded: 'Hãy mô tả chuyện đã xảy ra.',
    prepare: 'Soạn báo cáo', preview: 'Báo cáo của bạn', openMail: 'Mở bằng e-mail', copy: 'Sao chép báo cáo', copied: 'Đã sao chép', copyFailed: 'Không sao chép được; hãy chọn đoạn văn bản và sao chép.',
    secretsTitle: 'Không bao giờ gửi mật khẩu hay token', secrets: 'Không ai từ ArchTime sẽ hỏi mật khẩu, mã xác minh, access token hay API key của bạn. Đừng đưa chúng vào báo cáo hay ảnh chụp màn hình.',
    privacyTitle: 'Yêu cầu về dữ liệu của bạn', privacy: 'Để nhận bản sao dữ liệu hoặc xoá tài khoản, hãy chọn chủ đề “Dữ liệu của tôi”. Xem Chính sách bảo mật để biết dữ liệu nào được lưu.',
  },
};

const field = 'w-full rounded border border-[var(--at-line)] bg-[var(--at-page)] px-3 py-2 text-sm text-[var(--at-text)] placeholder:text-[var(--at-muted)] focus:border-[var(--at-accent)] focus:outline-none';
const button = 'inline-flex h-10 items-center gap-2 rounded px-4 text-sm font-semibold transition-colors';

/** Where to get help: the FAQ, the people who run the workspace, the team's address, and a report put together in the browser. */
export default function Support() {
  const t = useT(), language = useLanguage(), text = TEXT[language], { user } = useAuth(), email = supportEmail();
  const [topic, setTopic] = useState<ReportTopic>('bug');
  const [where, setWhere] = useState('');
  const [what, setWhat] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState('');
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');

  const prepare = (e: FormEvent) => {
    e.preventDefault();
    if (!what.trim()) { setError(text.whatNeeded); setReport(''); return; }
    setError(''); setCopy('idle');
    setReport(buildReport({ topic: text.topics[topic], where, what, language, account: user ? { email: user.email, role: user.role } : undefined, browser: navigator.userAgent }));
  };
  const copyReport = async () => {
    try { await navigator.clipboard.writeText(report); setCopy('done'); } catch { setCopy('failed'); }
  };

  return (
    <InfoPage title={t('info.support')} intro={<p>{text.intro}</p>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card icon={<BookOpen size={18} aria-hidden="true" />} title={text.faqTitle} body={text.faqBody}>
          <Link to="/faq" className="font-medium text-[var(--at-link)] hover:underline">{text.faqLink}</Link>
        </Card>
        <Card icon={<Users size={18} aria-hidden="true" />} title={text.teamTitle} body={text.teamBody} />
        <Card icon={<Mail size={18} aria-hidden="true" />} title={text.mailTitle} body={text.mailBody} wide>
          {email ? <a href={`mailto:${email}`} className="font-medium text-[var(--at-link)] hover:underline">{email}</a> : <span className="text-[var(--at-muted)]">{text.noMail}</span>}
        </Card>
      </div>

      <section aria-labelledby="report-title" className="rounded border border-[var(--at-line)] bg-[var(--at-panel)] p-6">
        <h2 id="report-title" className="text-xl font-semibold text-[var(--at-text-strong)]">{text.reportTitle}</h2>
        <p className="mt-1 text-sm text-[var(--at-muted)]">{text.reportIntro}</p>
        <form onSubmit={prepare} noValidate className="mt-5 space-y-4">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{text.topic}</span>
            <select value={topic} onChange={e => setTopic(e.target.value as ReportTopic)} className={field}>
              {REPORT_TOPICS.map(k => <option key={k} value={k}>{text.topics[k]}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{text.where}</span>
            <input value={where} onChange={e => setWhere(e.target.value)} placeholder={text.wherePh} maxLength={300} className={field} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{text.what}</span>
            <textarea value={what} onChange={e => { setWhat(e.target.value); if (error) setError(''); }} placeholder={text.whatPh} rows={5} maxLength={4000}
              aria-invalid={!!error} aria-describedby={error ? 'report-error' : undefined} className={field} />
            {error && <span id="report-error" role="alert" className="block text-sm text-[var(--at-danger-text)]">{error}</span>}
          </label>
          <button type="submit" className={`${button} bg-[var(--at-fill)] text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]`}>{text.prepare}</button>
        </form>

        {report && (
          <div className="mt-6 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--at-text-strong)]">{text.preview}</h3>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-[var(--at-line)] bg-[var(--at-page)] p-4 text-xs leading-relaxed">{report}</pre>
            <div className="flex flex-wrap items-center gap-3">
              {email && <a href={mailtoLink(email, `[ArchTime] ${text.topics[topic]}`, report)} className={`${button} bg-[var(--at-fill)] text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]`}><Mail size={16} aria-hidden="true" />{text.openMail}</a>}
              <button type="button" onClick={copyReport} className={`${button} border border-[var(--at-line)] text-[var(--at-text-strong)] hover:bg-[var(--at-panel-2)]`}>
                {copy === 'done' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copy === 'done' ? text.copied : text.copy}
              </button>
              <span role="status" className="text-sm text-[var(--at-danger-text)]">{copy === 'failed' ? text.copyFailed : ''}</span>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card icon={<ShieldAlert size={18} aria-hidden="true" />} title={text.secretsTitle} body={text.secrets} />
        <Card icon={<ShieldAlert size={18} aria-hidden="true" />} title={text.privacyTitle} body={text.privacy}>
          <Link to="/privacy" className="font-medium text-[var(--at-link)] hover:underline">{t('info.privacy')}</Link>
        </Card>
      </div>
    </InfoPage>
  );
}

function Card({ icon, title, body, wide, children }: { icon: ReactNode; title: string; body: string; wide?: boolean; children?: ReactNode }) {
  return (
    <section className={`rounded border border-[var(--at-line)] bg-[var(--at-panel)] p-5 ${wide ? 'sm:col-span-2' : ''}`}>
      <h2 className="flex items-center gap-2 font-semibold text-[var(--at-text-strong)]"><span className="text-[var(--at-link)]">{icon}</span>{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--at-muted)]">{body}</p>
      {children && <div className="mt-3 text-sm">{children}</div>}
    </section>
  );
}
