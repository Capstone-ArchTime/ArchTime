import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ExportSvg } from './C4Diagram';
import { EXPORT_FOOT as FOOT, EXPORT_HEAD as HEAD } from '@/features/c4/palette';
import type { ContentPropsForExport, ExportFrame } from './C4Diagram';

/** The export as a standalone SVG document (rendered detached, as the Architecture Map's export does). */
export function exportSvg(props: ContentPropsForExport & { frame: ExportFrame }): { svg: string; width: number; height: number } {
  const legendWidth = props.frame.legend.reduce((w, i) => w + 30 + i.text.length * 6.3 + 14, 48);
  const width = Math.ceil(Math.max(props.layout.width, legendWidth, props.frame.facts.join('  ·  ').length * 6.4 + 48 + (props.frame.demo ? props.frame.demo.note.length * 5.6 + 40 : 0)));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden';
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(ExportSvg, { ...props, width, idPrefix: 'c4x' })));
    const svg = host.querySelector('svg');
    if (!svg) throw new Error('The diagram could not be rendered.');
    return { svg: `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}\n`, width, height: HEAD + props.layout.height + FOOT };
  } finally {
    root.unmount();
    host.remove();
  }
}
