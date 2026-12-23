// The Hybrid look, said in the design system the app already has: two ThemeDefinitions (src/theme/types.ts) with the
// same tokens every theme gives, plus a short list of tokens the architecture drawings need and no theme has yet (EXTRA).
// They are not in src/theme/registry.ts: only the preview wears them, so no page in use changes. Going live means adding
// the two to THEMES and moving EXTRA into ThemeTokens; nothing written with the variables has to change.
import { emberTheme } from '../../theme/themes/ember.ts';
import { emberLightTheme } from '../../theme/themes/ember-light.ts';
import type { ThemeDefinition, ThemeTokens } from '../../theme/types.ts';

const SANS = '"Be Vietnam Pro", "Inter", ui-sans-serif, system-ui, "Segoe UI", sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, Consolas, monospace';
const TYPE = { 'font-sans': SANS, 'font-display': SANS, 'font-label': SANS, 'font-script': SANS, 'font-mono': MONO, 'body-size': '14px', 'radius-card': '14px', 'radius-action': '8px', 'radius-chip': '6px' };

/** What the drawings need beyond ThemeTokens. Every one is a colour. */
export interface ExtraTokens {
  /** Text a reader rarely needs: dates under a chart, units. At least 4.5:1 on every surface. */
  faint: string;
  /** Behind code and other sunken things. */
  well: string;
  /** Tints behind words of the same meaning. */
  'accent-soft': string; 'success-soft': string; 'danger-soft': string; 'warn-soft': string;
  /** Marks of a part's place: a screen, a system outside. */
  front: string; external: string;
  /** Lines between parts. */
  edge: string;
  /** Bars of the timeline that are not chosen, and the hatching of what was not analysed. */
  bar: string; hatch: string;
}

const dark: ThemeTokens = {
  ...emberTheme.tokens, ...TYPE,
  sidebar: '#101216', chrome: '#0d0f13', panel: '#15171c', 'panel-2': '#1c1f26', solid: '#1c1f26', grid: '#262a33',
  line: '#2a2e37', 'line-strong': '#646c7b', 'panel-edge': '#2a2e37', 'overlay-edge': '#3b414d',
  text: '#f5f5f7', muted: '#b0b7c3', link: '#ff8d77', 'link-hover': '#ffb3a3',
  accent: '#ff755c', fill: '#ff755c', 'fill-hover': '#ff8a74', 'on-fill': '#1d0d09', glow: '#ff755c',
  success: '#56d6a5', danger: '#f87171', 'danger-text': '#fca5a5', warn: '#eab85c',
  'shadow-card': '0 1px 0 rgb(255 255 255 / 0.04) inset, 0 12px 28px -18px rgb(0 0 0 / 0.9)',
  'floor-color': '#0d0f13', 'floor-image': 'none',
};
const light: ThemeTokens = {
  ...emberLightTheme.tokens, ...TYPE,
  sidebar: '#fbfaf6', chrome: '#f6f4ef', panel: '#fffefb', 'panel-2': '#ffffff', solid: '#ffffff', grid: '#ddd8cd',
  line: '#dedad1', 'line-strong': '#8d8779', 'panel-edge': '#dedad1', 'overlay-edge': '#cbc5b9',
  text: '#1d1f24', muted: '#4a4f59', link: '#a8351e', 'link-hover': '#862815',
  // White on the old coral (#d94f35) was 4.10:1, and 3.48:1 on hover, where it went lighter. Both are darker now.
  accent: '#d1452b', fill: '#c2412a', 'fill-hover': '#a93520', 'on-fill': '#ffffff', glow: '#d1452b',
  success: '#0d6f4d', danger: '#b92828', 'danger-text': '#8f1f1f', warn: '#7d5200',
  'shadow-card': '0 1px 2px rgb(74 58 40 / 0.05), 0 12px 24px -18px rgb(74 58 40 / 0.4)',
  'floor-color': '#f6f4ef', 'floor-image': 'none',
};

export const EXTRA: Record<'dark' | 'light', ExtraTokens> = {
  dark: {
    faint: '#949ba9', well: '#0f1115', 'accent-soft': 'rgb(255 117 92 / 0.14)', 'success-soft': 'rgb(86 214 165 / 0.11)', 'danger-soft': 'rgb(248 113 113 / 0.11)', 'warn-soft': 'rgb(234 184 92 / 0.12)',
    front: '#60a5fa', external: '#a78bfa', edge: '#7d8593', bar: '#666e7e', hatch: 'rgb(165 172 184 / 0.16)',
  },
  light: {
    faint: '#5f646e', well: '#f1eee7', 'accent-soft': 'rgb(217 79 53 / 0.1)', 'success-soft': 'rgb(15 122 85 / 0.08)', 'danger-soft': 'rgb(192 44 44 / 0.07)', 'warn-soft': 'rgb(138 90 0 / 0.08)',
    front: '#1f65c1', external: '#6d4fd0', edge: '#71757d', bar: '#918b7e', hatch: 'rgb(85 90 100 / 0.16)',
  },
};

export const HYBRID: Record<'dark' | 'light', ThemeDefinition> = {
  dark: {
    ...emberTheme, id: 'hybrid', label: { en: 'Hybrid', vi: 'Hybrid' }, hint: { en: 'Graphite with coral and mint', vi: 'Nền graphite, san hô và bạc hà' }, tokens: dark, fonts: undefined, css: undefined, scopes: undefined,
    antd: { ...emberTheme.antd, base: '#0d0f13', container: '#15171c', elevated: '#1c1f26', border: '#646c7b', borderSecondary: '#2a2e37', textSecondary: '#b0b7c3', textTertiary: '#949ba9', fontFamily: SANS, fillActive: '#f0664d', defaultBg: '#15171c', defaultBorder: '#3b414d', defaultHoverBorder: '#646c7b', defaultHoverBg: '#1c1f26', tabSelected: '#ff8d77', tabHover: '#ffb3a3', tabInk: '#ff755c', primaryShadow: 'none',
      extra: { token: { colorTextPlaceholder: '#949ba9' }, components: { /* On the blue of a tooltip: the dark ink of the coral buttons read 2:1 there. */ Tooltip: { colorTextLightSolid: '#ffffff' }, Modal: { contentBg: '#1c1f26', headerBg: '#1c1f26', footerBg: '#1c1f26' }, Segmented: { itemSelectedBg: '#3a231f', itemSelectedColor: '#ffa896', trackBg: '#15171c' }, Table: { headerBg: '#1c1f26', rowHoverBg: '#1c1f26' }, Progress: { defaultColor: '#ff755c' } } } },
  },
  light: {
    ...emberLightTheme, id: 'hybrid-light', label: { en: 'Hybrid light', vi: 'Hybrid sáng' }, hint: { en: 'Paper with coral and mint', vi: 'Nền giấy, san hô và bạc hà' }, tokens: light, fonts: undefined, css: undefined, scopes: undefined,
    antd: { ...emberLightTheme.antd, base: '#ffffff', container: '#fffefb', elevated: '#ffffff', border: '#8d8779', borderSecondary: '#dedad1', textSecondary: '#4a4f59', textTertiary: '#5f646e', fontFamily: SANS, fillActive: '#8f2b19', defaultBg: '#fffefb', defaultBorder: '#cbc5b9', defaultHoverBorder: '#8d8779', defaultHoverBg: '#ffffff', tabSelected: '#a8351e', tabHover: '#862815', tabInk: '#d1452b', primaryShadow: 'none',
      extra: { token: { colorTextPlaceholder: '#5f646e', colorWarningBg: '#fbf3e0', colorWarningBorder: '#e3c78f', colorInfoBg: '#eef4fc', colorInfoBorder: '#b9d0ee' }, components: { Segmented: { itemSelectedBg: '#f8e2db', itemSelectedColor: '#8f2c18', trackBg: '#f1eee7' }, Table: { headerBg: '#f1eee7', rowHoverBg: '#f6f4ef' }, Progress: { defaultColor: '#d1452b' } } } },
  },
};

/** The variables of one tone, to put on the root of what wears the look: --at-* as everywhere else, --hy-* for EXTRA. */
export function hybridVars(tone: 'dark' | 'light'): Record<`--${string}`, string> {
  return Object.fromEntries([
    ...Object.entries(HYBRID[tone].tokens).map(([k, v]) => [`--at-${k}`, v]),
    ...Object.entries(EXTRA[tone]).map(([k, v]) => [`--hy-${k}`, v]),
  ]);
}

const mix = (color: string, share: number, under = 'transparent') => `color-mix(in srgb, var(--at-${color}) ${share}%, ${under})`;
/**
 * EXTRA for a theme that is not one of the two above, said with that theme's own variables: on a workspace page the
 * Hybrid layout is worn over whatever look the person picked, and their colours stay.
 */
export function extraVarsOver(scheme: 'dark' | 'light'): Record<`--hy-${string}`, string> {
  const soft = scheme === 'dark' ? 14 : 9;
  return {
    '--hy-faint': 'var(--at-muted)', '--hy-well': 'var(--at-panel-2)',
    '--hy-accent-soft': mix('accent', soft), '--hy-success-soft': mix('success', soft), '--hy-danger-soft': mix('danger', soft), '--hy-warn-soft': mix('warn', soft),
    '--hy-front': EXTRA[scheme].front, '--hy-external': EXTRA[scheme].external,
    '--hy-edge': mix('muted', 70, 'var(--at-solid)'), '--hy-bar': mix('muted', 60, 'var(--at-solid)'), '--hy-hatch': mix('muted', 18),
  };
}
