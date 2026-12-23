// The Hybrid look on every page of the app, for whoever has the new look and wears Ember: the same variables the pages
// already read, with Hybrid's values. No page changes; taking `data-look` off <html> gives Ember back.
import { antdThemeFor } from '../theme/antd';
import { themeSelector } from '../theme/css';
import { HYBRID, hybridVars } from './ds/theme';
import './assets/fonts/fonts.css';

/** The two looks Hybrid was drawn from. Any other one a person picked stays as it is. */
const OVER = { ember: 'dark', 'ember-light': 'light' } as const;
const root = (id: string) => `html[data-look="new"]${themeSelector(id).slice(4)}`;

const css = [
  ...Object.entries(OVER).map(([id, tone]) => `${root(id)} {\n${Object.entries(hybridVars(tone)).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n  --at-label-tracking: 0;\n  --at-label-weight: 500;\n}`),
  // Labels are said in sentence case, as everywhere in Hybrid: capitals are slower to read, more so with Vietnamese marks.
  `html[data-look="new"][data-theme^="ember"] :is(.uppercase, .at-label) { text-transform: none; }`,
].join('\n');

export function install() {
  if (document.getElementById('hy-skin')) return;
  const style = document.createElement('style');
  style.id = 'hy-skin';
  style.textContent = css;
  document.head.append(style);
}
export const antdOver: Record<string, ReturnType<typeof antdThemeFor> | undefined> = { ember: antdThemeFor(HYBRID.dark), 'ember-light': antdThemeFor(HYBRID.light) };
