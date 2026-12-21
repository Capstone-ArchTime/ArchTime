// The question a feature answers, said the same way on Start here, on the feature picker and above the journey. Every
// word comes from the evidence: the screen's component name, the action's label (or its code name, said as such), the
// request's method and path.
import { humanize, type Feature, type FeatureVerb } from '@/features/c4/story';
import { TO_DATA } from '@/features/c4/journey';
import { defineMessages } from '@/i18n/define';

export const QUESTION_MSG = defineMessages({
  q_open: 'What happens when you open {screen}', q_action: 'What happens when you press “{label}” on {screen}',
  q_symbol: 'What happens when {label} runs on {screen}', q_event: 'What happens on a {event} in {screen}', q_navigation: 'What happens when {screen} navigates',
  q_request: 'How the server handles {method} {path}',
  v_load: 'Loads {what}', v_send: 'Sends {what}', v_update: 'Updates {what}', v_delete: 'Deletes {what}', v_call: 'Calls {what}',
}, {
  q_open: 'Điều gì xảy ra khi bạn mở {screen}', q_action: 'Điều gì xảy ra khi bạn bấm “{label}” ở {screen}',
  q_symbol: 'Điều gì xảy ra khi {label} chạy ở {screen}', q_event: 'Điều gì xảy ra khi {event} ở {screen}', q_navigation: 'Điều gì xảy ra khi {screen} chuyển trang',
  q_request: 'Server xử lý {method} {path} thế nào',
  v_load: 'Tải {what}', v_send: 'Gửi {what}', v_update: 'Cập nhật {what}', v_delete: 'Xoá {what}', v_call: 'Gọi {what}',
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

/** A place in Feature Flow, as Start here and the picker open it. */
export interface FlowLink { mode?: 'screens'; container?: string; screen?: string; action?: string; entry?: string; journey?: string }

/** Where a feature starts its journey: on its screen when one sends it, else at the endpoint. */
export const featureLink = (f: Feature): FlowLink => f.from === 'screen' && f.screen && f.action && f.call
  ? { mode: 'screens', container: f.screen.container, screen: f.screen.id, action: f.action.id, entry: f.call.id, journey: TO_DATA }
  : { mode: undefined, container: f.entry.container, entry: f.entry.id, journey: TO_DATA };
