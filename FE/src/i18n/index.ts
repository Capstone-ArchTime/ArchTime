import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { en, type MessageKey } from './messages/en.ts';

// The page language. English ships with the app; Vietnamese is a separate chunk loaded the first time it is chosen, so
// English readers download nothing extra. (A library such as i18next would cost ~50 KB on every page and break the
// bundle budgets in scripts/check-bundle.mjs; this covers what the app needs: lookups, {placeholders}, English plurals.)

export type Language = 'en' | 'vi';
export const LANGUAGES: readonly { code: Language; name: string; short: string }[] = [
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'vi', name: 'Tiếng Việt', short: 'VI' },
];
export const LANGUAGE_KEY = 'archtime.language';

// English has every key; other languages skip the English-only `_one` plural forms.
type Dictionary = Partial<Record<MessageKey, string>>;
type Params = Record<string, string | number>;

const dictionaries: Partial<Record<Language, Dictionary>> = { en };
let current: Language = 'en';
const listeners = new Set<() => void>();

export const isLanguage = (value: unknown): value is Language => value === 'en' || value === 'vi';

/** The saved choice, else the browser's language (Vietnamese browsers start in Vietnamese), else English. */
export function preferredLanguage(stored: string | null, browser: readonly string[]): Language {
  if (isLanguage(stored)) return stored;
  return browser.some(tag => tag.toLowerCase().startsWith('vi')) ? 'vi' : 'en';
}

/** The language saved in this browser (by the EN/VI switch, Settings or an earlier sign-in), or null when there is none. */
export function storedLanguage(): Language | null {
  try {
    const stored = localStorage.getItem(LANGUAGE_KEY);
    return isLanguage(stored) ? stored : null;
  } catch { return null; }
}

/**
 * The language when someone signs in. A language saved in this browser stays, so the app speaks the language the
 * sign-in page did. If the account has a different one, `save` is that language, to save to the account for its
 * e-mails, reports and other devices. A browser with no saved language takes the account's. An account without a
 * language (older servers leave it out) is not saved to.
 */
export function languageAtSignIn(browser: Language | null, account: unknown): { show: Language | null; save: Language | null } {
  if (browser) return { show: browser, save: isLanguage(account) && account !== browser ? browser : null };
  return { show: isLanguage(account) ? account : null, save: null };
}

/** Other things to fetch before a language shows (antd's own texts, see antd-locale.ts); run with every switch. */
const extraLoaders: ((language: Language) => Promise<unknown>)[] = [];
export function addLanguageLoader(loader: (language: Language) => Promise<unknown>) { extraLoaders.push(loader); }

/** The server's fixed error sentences in Vietnamese (server-messages.vi.ts), loaded with the Vietnamese dictionary. */
let serverMessagesVi: Record<string, string> | undefined;
let serverPatternsVi: [RegExp, string][] = [];

async function load(language: Language): Promise<Dictionary> {
  const [dictionary] = await Promise.all([
    dictionaries[language] ?? import('./messages/vi.ts').then(({ vi }) => (dictionaries.vi = vi)),
    language === 'vi' && !serverMessagesVi ? import('./server-messages.vi.ts').then(m => { serverMessagesVi = m.serverMessagesVi; serverPatternsVi = m.serverPatternsVi; }) : undefined,
    ...extraLoaders.map(loader => loader(language)),
  ]);
  return dictionary;
}

/** Server error codes whose meaning is the whole message, so the code alone gives the sentence. */
const ERROR_CODE_KEYS: Partial<Record<string, MessageKey>> = {
  INVALID_CREDENTIALS: 'err.invalidCredentials',
  TOKEN_EXPIRED: 'err.sessionExpired',
  TOKEN_INVALID: 'err.sessionExpired',
  SESSION_REVOKED: 'err.sessionRevoked',
  EMAIL_NOT_VERIFIED: 'err.emailNotVerified',
  EMAIL_ALREADY_VERIFIED: 'err.emailAlreadyVerified',
  OTP_INVALID: 'err.otpInvalid',
  OTP_EXPIRED: 'err.otpExpired',
  OTP_LOCKED: 'err.otpLocked',
  RESET_TOKEN_INVALID: 'err.resetInvalid',
  RESET_TOKEN_EXPIRED: 'err.resetInvalid',
  DIAGRAM_LOCKED: 'err.diagramLocked',
  USERNAME_LOCKED: 'err.usernameLocked',
  PAYLOAD_TOO_LARGE: 'err.tooLarge',
  INTERNAL_ERROR: 'err.internal',
  SERVICE_UNAVAILABLE: 'err.unavailable',
};

/**
 * Sentences about the server's own set-up, which name its settings or tell a person nothing they can act on, and what is
 * said instead in either language. A newer server sends the code; the wording is for one that does not.
 */
const SETUP_PROBLEMS: readonly [code: string | null, wording: RegExp, key: MessageKey][] = [
  ['AI_UNAVAILABLE', /^The model ".*" is misconfigured:|\b(?:LLM|ANTHROPIC|GEMINI)_[A-Z_]*[A-Z]\b.*(?:is not set|are required)|^Unknown LLM_PROVIDER/s, 'err.aiUnavailable'],
  [null, /could not be decrypted|\b(?:LLM_SECRET_KEY|JWT_SECRET)\b/, 'err.storedKey'],
  [null, /^Tài liệu học chỉ dùng với mô hình cục bộ|^Vision requires an approved local endpoint/, 'err.documentLocal'],
  // Sent in Vietnamese whatever the language of the page.
  [null, /^Không đọc được nội dung\. Kiểm tra tệp/, 'err.documentUnreadable'],
  [null, /^Đang nhận dạng bản scan dài/, 'err.documentScanning'],
  [null, /^Máy chủ đang đọc nhiều tài liệu/, 'err.documentQueue'],
  [null, /^Câu hỏi này cần mô hình thị giác cục bộ/, 'err.documentVision'],
  [null, /^This server lets the mentor use a model on this computer only/, 'err.mentorLocal'],
];
/** What a newer server says the problem is (error.reason), where that alone decides what to say. */
const SETUP_REASONS: Record<string, MessageKey> = { local_model_required: 'err.documentLocal', model_unavailable: 'err.aiUnavailable', model_not_configured: 'err.aiUnavailable', document_reader_failed: 'err.documentReader', document_unreadable: 'err.documentUnreadable' };
const setupProblem = (text: string, code?: string, reason?: string): MessageKey | undefined => (reason && Object.hasOwn(SETUP_REASONS, reason) ? SETUP_REASONS[reason] : undefined) ??
  SETUP_PROBLEMS.find(([known, wording]) => (!!code && known === code) || wording.test(text))?.[2];

/** Whether an error says the AI itself is not set up, so that asking again cannot help. */
export const isAiUnavailable = (error: { code?: string; raw?: string; reason?: string }): boolean => setupProblem(error.raw ?? '', error.code, error.reason) === 'err.aiUnavailable';

/**
 * A message the server sent, in the page language. English pages show it unchanged, except what is about the server's set-up. Vietnamese pages use the
 * translation of that exact sentence, else the meaning of its code when the code says it all, else the sentence as sent
 * (sentences built at run time, with a name or number in them, have no translation).
 */
export function localizeServerMessage(text: string, code?: string, language: Language = current, reason?: string): string {
  if (!text) return text;
  const trimmed = text.trim();
  const inJob = /^Failed:\s*(.+)$/s.exec(trimmed), setup = setupProblem(inJob ? inJob[1] : trimmed, code, reason);
  if (setup) return `${inJob ? translate('job.failedPrefix', undefined, language) : ''}${translate(setup, undefined, language)}`;
  if (language === 'en') return text;
  const exact = serverMessagesVi?.[trimmed];
  if (exact) return exact;
  // A job that failed reports "Failed: <the error>": the error is translated on its own.
  if (inJob) return `${translate('job.failedPrefix', undefined, language)}${localizeServerMessage(inJob[1], undefined, language)}`;
  for (const [pattern, replacement] of serverPatternsVi) if (pattern.test(trimmed)) return trimmed.replace(pattern, replacement);
  const key = code ? ERROR_CODE_KEYS[code] : undefined;
  return key ? translate(key, undefined, language) : text;
}

/** The stage a background job reports, in the page language (the server words it in English). */
export const localizeStage = (stage: string, language: Language = current): string => localizeServerMessage(stage, undefined, language);

function apply(language: Language) {
  current = language;
  if (typeof document !== 'undefined') document.documentElement.lang = language;
  listeners.forEach(listener => listener());
}

/** Picks the starting language before the first render, so a Vietnamese reader never sees the English page flash. */
export async function initLanguage(): Promise<void> {
  let stored: string | null = null;
  try { stored = localStorage.getItem(LANGUAGE_KEY); } catch { /* storage blocked: fall back to the browser language */ }
  const language = preferredLanguage(stored, typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]);
  try { await load(language); apply(language); } catch { apply('en'); }
}

/** Switches the language (loading Vietnamese if needed) and remembers it in this browser. */
export async function setLanguage(language: Language): Promise<void> {
  await load(language);
  try { localStorage.setItem(LANGUAGE_KEY, language); } catch { /* the choice lasts for this page only */ }
  apply(language);
}

export const getLanguage = (): Language => current;

export type { Params };

/** Replaces {name} with params.name; a placeholder without a value stays visible. */
export function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

/**
 * The text for `key` in the current language. The key itself holds the plural form; with `count` 1 in English,
 * `key_one` is used when it exists ("1 commit" / "2 commits"). Vietnamese has one form, so it never needs `_one`.
 */
export function translate(key: MessageKey, params?: Params, language: Language = current): string {
  const dictionary = dictionaries[language] ?? en;
  if (params?.count === 1 && language === 'en') {
    const one = (en as Record<string, string>)[`${key}_one`];
    if (one !== undefined) return fill(one, params);
  }
  return fill(dictionary[key] ?? en[key] ?? key, params);
}

/** For keys built at run time (a navigation path, say): the translation if there is one, else `fallback`. */
export function translateOr(key: string, fallback: string, params?: Params): string {
  const dictionary = dictionaries[current] ?? en;
  const text = (dictionary as Record<string, string>)[key] ?? (en as Record<string, string>)[key];
  return fill(text ?? fallback, params);
}

/** BCP 47 tag for dates and numbers. */
export const localeTag = (language: Language = current) => (language === 'vi' ? 'vi-VN' : 'en-US');

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** The current language; the component re-renders when it changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, () => current, () => 'en');
}

/**
 * The text for `key` with some {placeholders} replaced by elements (a bold name, a link), so a sentence keeps its word
 * order in every language: `rich('delete.typeName', { name: <strong>…</strong> })`.
 */
export function translateRich(key: MessageKey, nodes: Record<string, ReactNode>, language: Language = current): ReactNode[] {
  return fillRich(translate(key, undefined, language), nodes);
}

/** `text` split around its {placeholders}, each replaced by its element (or left as written when there is none). */
export function fillRich(text: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).map(part => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return name && name in nodes ? nodes[name] : part;
  });
}

/** `t(key, params)` bound to the current language; components using it re-render when the language changes. */
export function useT() {
  const language = useLanguage();
  return Object.assign((key: MessageKey, params?: Params) => translate(key, params, language), {
    or: translateOr,
    rich: (key: MessageKey, nodes: Record<string, ReactNode>) => translateRich(key, nodes, language),
  });
}

export type { MessageKey };
