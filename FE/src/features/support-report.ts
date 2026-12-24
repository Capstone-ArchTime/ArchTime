// The problem report of the Support page: plain text put together in the browser, which the person sends themselves, by
// e-mail or by pasting it. Nothing here talks to the server.

export const REPORT_TOPICS = ['bug', 'mining', 'ai', 'billing', 'account', 'data', 'other'] as const;
export type ReportTopic = typeof REPORT_TOPICS[number];

const LABELS = {
  en: { topic: 'Topic', where: 'Where', what: 'What happened', account: 'Account', browser: 'Browser', language: 'Language', time: 'Time', none: '(not signed in)' },
  vi: { topic: 'Chủ đề', where: 'Ở đâu', what: 'Chuyện gì đã xảy ra', account: 'Tài khoản', browser: 'Trình duyệt', language: 'Ngôn ngữ', time: 'Thời điểm', none: '(chưa đăng nhập)' },
} as const;

/**
 * The report text: the topic, where, what happened, and what helps to find the cause (account, browser, language, time).
 * The account is only its e-mail and role, never a token; an empty "where" is left out.
 */
export function buildReport(input: {
  topic: string; where: string; what: string; language: 'en' | 'vi';
  account?: { email: string; role: string }; browser: string; now?: Date;
}): string {
  const l = LABELS[input.language], where = input.where.trim();
  return [
    `${l.topic}: ${input.topic}`,
    ...(where ? [`${l.where}: ${where}`] : []),
    '',
    `${l.what}:`,
    input.what.trim(),
    '',
    '---',
    `${l.account}: ${input.account ? `${input.account.email} (${input.account.role})` : l.none}`,
    `${l.browser}: ${input.browser}`,
    `${l.language}: ${input.language}`,
    `${l.time}: ${(input.now ?? new Date()).toISOString()}`,
  ].join('\n');
}

/** A mailto: address with the subject and body filled in; both are encoded, so line breaks and "&" survive. */
export function mailtoLink(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
