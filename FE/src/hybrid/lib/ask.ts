import { featureDoes, question, type QuestionInput, type QUESTION_MSG } from '@/components/c4/journey-words';
import type { StageScreen } from '@/components/c4/JourneyStage';
import type { PlainConclusion } from '@/features/c4/journey-notes';
import { resourceOf, verbOf, type Feature } from '@/features/c4/story';
import type { useMessages } from '@/i18n/define';
import type { HY } from '../words';

type Words = ReturnType<typeof useMessages<typeof QUESTION_MSG.en>>;
export const askedOfFeature = (f: Feature): QuestionInput => ({ trigger: f.trigger, screen: f.screen?.name, label: f.action?.name, labelSource: f.action?.labelSource, method: f.entry.method, path: f.entry.path });
/** The same, from a journey already open: what starts it and the request it follows. */
export const askedOfStage = (screen: Pick<StageScreen, 'name' | 'kind' | 'actionName' | 'labelSource'> | undefined, entry: { method: string; path: string }): QuestionInput => ({
  trigger: !screen ? 'request' : screen.kind === 'effect' ? 'open' : screen.kind, screen: screen?.name, label: screen?.actionName, labelSource: screen?.labelSource, method: entry.method, path: entry.path,
});

/** The question as a person asks it: the same words on Start here and above every step of the journey that answers it. */
export function ask(m: ReturnType<typeof useMessages<typeof HY.en>>, w: Words, q: QuestionInput, plain: PlainConclusion | undefined, expert: boolean): string {
  if (plain) return plain.question[w.language === 'vi' ? 'vi' : 'en'];
  return `${!expert && q.trigger === 'request' ? m('plainAsk', { does: featureDoes(w, verbOf(q.method), resourceOf(q.path)) }) : question(w, q)}?`;
}
