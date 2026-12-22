// How a feature is named, the same way on Start here, in search and above the journey. The main line says what is done
// (a plain-words name checked by the team, else the verb and subject read from the request) and when (the trigger); the
// second line the page; the third the request itself. Two requests of one page that would read the same get the method
// and the end of their path. Every word comes from the evidence or from a checked note (journey-notes).
import { featureSuffixes, humanize, type Feature, type FeatureVerb } from '@/features/c4/story';
import { noteFor, type JourneyNote } from '@/features/c4/journey-notes';
import { TO_DATA } from '@/features/c4/journey';
import { defineMessages } from '@/i18n/define';

export const QUESTION_MSG = defineMessages({
  q_open: 'What happens when you open {screen}', q_action: 'What happens when you press “{label}” on {screen}',
  q_symbol: 'What happens when {label} runs on {screen}', q_event: 'What happens on a {event} in {screen}', q_navigation: 'What happens when {screen} navigates',
  q_request: 'How the server handles {method} {path}',
  v_load: 'Loads {what}', v_send: 'Sends {what}', v_update: 'Updates {what}', v_delete: 'Deletes {what}', v_call: 'Calls {what}',
  w_open: '{does} when the page opens', w_action: '{does} when you press “{label}”', w_event: '{does} on a {event}', w_symbol: '{does} when {label} runs',
  w_navigation: '{does} when the page navigates', w_request: '{does}: {method} {path}', page: '{screen} page',
}, {
  q_open: 'Điều gì xảy ra khi bạn mở {screen}', q_action: 'Điều gì xảy ra khi bạn bấm “{label}” ở {screen}',
  q_symbol: 'Điều gì xảy ra khi {label} chạy ở {screen}', q_event: 'Điều gì xảy ra khi {event} ở {screen}', q_navigation: 'Điều gì xảy ra khi {screen} chuyển trang',
  q_request: 'Server xử lý {method} {path} thế nào',
  v_load: 'Tải {what}', v_send: 'Gửi {what}', v_update: 'Cập nhật {what}', v_delete: 'Xoá {what}', v_call: 'Gọi {what}',
  w_open: '{does} khi mở trang', w_action: '{does} khi bấm “{label}”', w_event: '{does} khi {event}', w_symbol: '{does} khi {label} chạy',
  w_navigation: '{does} khi chuyển trang', w_request: '{does}: {method} {path}', page: 'Trang {screen}',
});

type Words = (key: keyof typeof QUESTION_MSG.en, values?: Record<string, string | number>) => string;

export interface QuestionInput {
  trigger: Feature['trigger'];
  screen?: string;
  label?: string;
  labelSource?: 'text' | 'key' | 'symbol';
  method: string;
  path: string;
}

/** The question, from what starts the journey. */
export function question(w: Words, q: QuestionInput): string {
  const screen = q.screen ? humanize(q.screen) : '';
  if (q.trigger === 'open') return w('q_open', { screen });
  if (q.trigger === 'navigation') return w('q_navigation', { screen });
  if (q.trigger === 'action') {
    if (q.labelSource === 'text') return w('q_action', { label: q.label ?? '', screen });
    // Only the handler's event is known (an inline onClick): say the event, not a made-up label.
    const event = /^on[A-Z]/.test(q.label ?? '') ? humanize((q.label ?? '').slice(2)).toLowerCase() : undefined;
    return event ? w('q_event', { event, screen }) : w('q_symbol', { label: humanize(q.label ?? ''), screen });
  }
  return w('q_request', { method: q.method, path: q.path });
}

export const featureQuestion = (w: Words, f: Feature) => question(w, {
  trigger: f.trigger, screen: f.screen?.name, label: f.action?.name, labelSource: f.action?.labelSource, method: f.entry.method, path: f.entry.path,
});

/** What the request does, in words: "Loads onboarding guide". */
export const featureDoes = (w: Words, verb: FeatureVerb, what: string) => w(`v_${verb}`, { what });

/** The trigger and the action label that make a feature's "when" (what sets two features of one page apart besides the request). */
const whenKey = (f: Feature) => `${f.trigger}|${f.action?.labelSource === 'text' ? f.action.name : f.action?.event ?? ''}`;
/** What makes a feature's main line, without the words: features with the same key read the same. */
export const titleKey = (f: Feature, notes: readonly JourneyNote[] = []) => {
  const note = noteFor(f.entry.method, f.entry.path, notes);
  return `${note ? `note:${note.label.en}` : `${f.verb}|${f.resource}`}|${whenKey(f)}`;
};

/** The words that set features of one page apart (see featureSuffixes), for a set shown together or one page's own. */
export const titleSuffixes = (features: readonly Feature[], notes: readonly JourneyNote[] = []) => featureSuffixes(features, f => titleKey(f, notes));

export interface FeatureTitle { main: string; page?: string; request: string; checked: boolean }

/** A feature's three lines: what is done and when, the page, the request. */
export function featureTitle(w: Words & { language?: string }, f: Feature, suffix?: string, notes: readonly JourneyNote[] = []): FeatureTitle {
  const note = noteFor(f.entry.method, f.entry.path, notes);
  const does = note ? note.label[w.language === 'vi' ? 'vi' : 'en'] : featureDoes(w, f.verb, f.resource);
  const label = f.action?.name ?? '';
  let main: string;
  if (f.trigger === 'open') main = w('w_open', { does });
  else if (f.trigger === 'navigation') main = w('w_navigation', { does });
  else if (f.trigger === 'action') {
    const event = /^on[A-Z]/.test(label) ? humanize(label.slice(2)).toLowerCase() : undefined;
    main = f.action?.labelSource === 'text' ? w('w_action', { does, label }) : event ? w('w_event', { does, event }) : w('w_symbol', { does, label: humanize(label) });
  } else main = note ? does : w('q_request', { method: f.entry.method, path: f.entry.path });
  return {
    main: suffix ? `${main} (${suffix})` : main,
    page: f.screen ? `${w('page', { screen: humanize(f.screen.name) })} · ${f.screen.path}` : f.entry.component,
    request: `${f.entry.method} ${f.entry.path}`,
    checked: !!note,
  };
}

/** A place in Feature Flow, as Start here and the picker open it. */
export interface FlowLink { mode?: 'screens'; container?: string; screen?: string; action?: string; entry?: string; journey?: string }

/** Where a feature starts its journey: on its screen when one sends it, else at the endpoint. */
export const featureLink = (f: Feature): FlowLink => f.from === 'screen' && f.screen && f.action && f.call
  ? { mode: 'screens', container: f.screen.container, screen: f.screen.id, action: f.action.id, entry: f.call.id, journey: TO_DATA }
  : { mode: undefined, container: f.entry.container, entry: f.entry.id, journey: TO_DATA };
