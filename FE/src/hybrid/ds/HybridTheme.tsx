import { useCallback, useRef } from 'react';
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import { antdThemeFor } from '@/theme/antd';
import { useThemeDefinition } from '@/features/ui-theme';
import { extraVarsOver, HYBRID, hybridVars } from './theme';
import '../assets/fonts/fonts.css';
import '../hybrid.css';

const VARS = { dark: hybridVars('dark') as CSSProperties, light: hybridVars('light') as CSSProperties };
// Not merged with the theme the app wears around it: a dark dialog colour of that one would show in a light page.
const ANTD = { dark: { ...antdThemeFor(HYBRID.dark), inherit: false }, light: { ...antdThemeFor(HYBRID.light), inherit: false } };

/** Everything inside wears the Hybrid look: the app's own --at-* variables, and antd with the same values. */
export default function HybridTheme({ tone, children, className = '', ...rest }: { tone: 'dark' | 'light'; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const root = useRef<HTMLDivElement>(null);
  // Drawers, menus and modals open inside the look, not on the body, where the variables are the page's own theme.
  const inside = useCallback(() => root.current ?? document.body, []);
  return <ConfigProvider theme={ANTD[tone]} getPopupContainer={inside}><div ref={root} data-tone={tone} {...rest} className={`hy ${className}`} style={VARS[tone]}>{children}</div></ConfigProvider>;
}

const OVER = { dark: extraVarsOver('dark') as CSSProperties, light: extraVarsOver('light') as CSSProperties };
/** The two looks Hybrid was drawn from: it takes their place. */
const TONE: Partial<Record<string, 'dark' | 'light'>> = { ember: 'dark', 'ember-light': 'light' };

/**
 * The Hybrid look inside a page that keeps its own theme. Whoever wears Ember gets the Hybrid tones; any other choice
 * (white, frost, ink) keeps its colours, corners and font, and only the layout is Hybrid's.
 */
export function HybridRegion({ children, className = '', ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const worn = useThemeDefinition(), tone = TONE[worn.id];
  if (tone) return <HybridTheme tone={tone} className={className} {...rest}>{children}</HybridTheme>;
  return <div data-tone={worn.id} {...rest} className={`hy ${className}`} style={OVER[worn.tokens['color-scheme']]}>{children}</div>;
}
