// Colours of the C4 drawing, from the diagram palette (hex values, so exports render the same as the screen).
import type { DiagramTheme } from '../architecture/theme.ts';
import { mix } from './layout.ts';
import type { C4Label } from './types.ts';
import type { PlacedNode } from './layout.ts';

/** Heights of the export's header (title, facts, DEMO pill) and footer (legend). */
export const EXPORT_HEAD = 70, EXPORT_FOOT = 40;

export type C4LevelKind = 'containers' | 'components' | 'files' | 'flows';
export interface NodeMeta { health?: {text:string;tone:'error'|'warning'|'neutral';heat?:'hot'|'active'}; change?: 'added' | 'removed' | 'modified' | 'same'; basis?: C4Label; drillable?: boolean; member?: boolean }

export const tagColor = (theme: DiagramTheme, basis: C4Label) => ({
  FACT: theme.tag.FACT, INFERENCE: theme.tag.INFERENCE, UNKNOWN: theme.tag.UNKNOWN, USER_CONFIRMED: theme.tag.FACT, AMBIGUOUS: theme.cycle, DEMO: theme.role.service,
})[basis];

export type Swatch = 'person' | 'app' | 'component' | 'datastore' | 'external' | 'file' | 'otherFile';
/**
 * One colour family per kind of box, the C4 way: applications strong blue, components a lighter blue, data stores teal,
 * external systems and files of other components neutral grey.
 */
export function swatch(theme: DiagramTheme, kind: Swatch) {
  const blue = theme.role.util;
  const light = mix(blue, theme.text, 0.35);
  return {
    person: { accent: blue, fill: mix(theme.card, blue, 0.36) },
    app: { accent: blue, fill: mix(theme.card, blue, 0.4) },
    component: { accent: light, fill: mix(theme.card, light, 0.1) },
    datastore: { accent: theme.role.repository, fill: mix(theme.card, theme.role.repository, 0.24) },
    external: { accent: theme.muted, fill: mix(theme.card, theme.muted, 0.08) },
    file: { accent: light, fill: mix(theme.card, light, 0.12) },
    otherFile: { accent: theme.muted, fill: mix(theme.card, theme.muted, 0.08) },
  }[kind];
}
export const swatchOf = (node: PlacedNode, meta?: NodeMeta): Swatch => node.kind === 'person' ? 'person' : node.kind === 'datastore' ? 'datastore'
  : node.kind === 'external' ? 'external' : node.kind === 'component' ? 'component' : node.kind === 'file' ? (meta?.member ? 'file' : 'otherFile') : 'app';
export const boundaryStroke = (theme: DiagramTheme) => mix(theme.cardStroke, theme.role.util, 0.45);

/** The legend of each level: only what that level draws. */
export type LegendKey = Swatch | 'boundary' | 'solid' | 'dashed';
export function legendFor(level: C4LevelKind): LegendKey[] {
  if (level === 'containers') return ['person', 'app', 'datastore', 'external', 'boundary', 'solid', 'dashed'];
  if (level === 'components') return ['component', 'app', 'datastore', 'external', 'boundary', 'solid', 'dashed'];
  if (level === 'flows') return ['app', 'component', 'datastore', 'external', 'solid', 'dashed'];
  return ['file', 'otherFile', 'boundary', 'solid', 'dashed'];
}
