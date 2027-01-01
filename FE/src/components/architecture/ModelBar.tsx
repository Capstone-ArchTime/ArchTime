import ModelPicker from './ModelPicker';
import type { UserModels } from '@/features/llm-api';

/** Where the top bar of the architecture page has room for the model list. Narrower, the list would push the buttons after it out of the page. */
export const PICKER_IN_HEADER = 'hidden xl:inline-flex';

/**
 * The model list on a row of its own, for screens where the top bar has no room for it. Phones and tablets only get it
 * when a model must be chosen (`hint` says why) or was, so that the choice can be seen and changed; otherwise the default is used there.
 */
export default function ModelBar({ models, value, onChange, disabled, mustChoose, hint }: { models: UserModels | null; value: string | undefined; onChange: (id: string | undefined) => void; disabled?: boolean; mustChoose: boolean; hint: string }) {
  if (!models?.allowUserModelChoice || models.models.length < 2 && !mustChoose) return null;
  return <div data-model-bar className={`${mustChoose || value !== undefined ? 'flex' : 'hidden lg:flex'} shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--at-line)] bg-[var(--at-panel-2)] px-3 py-2 text-xs xl:hidden`}>
    <ModelPicker models={models} value={value} onChange={onChange} disabled={disabled} mustChoose={mustChoose} />
    {mustChoose && <p role="status" className="min-w-0 flex-1 basis-64 text-[var(--at-text)]">{hint}</p>}
  </div>;
}
