import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Tag } from 'antd';
import { FolderTree, LayoutTemplate, PencilRuler, Upload } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import type { TemplateKey } from '@/features/component-diagram';
import { isClose, type Code, type TemplateMatch } from '@/features/diagram-setup';
import { projectHref } from '@/features/project-routes';
import { panel } from '../workspace-store';
import { SETUP, percent } from './messages';

/** The shape of each template: boxes as [column, row] and arrows between them, drawn small beside its name. */
const SHAPES: Record<TemplateKey, { boxes: [number, number][]; arrows: [number, number][] }> = {
  layered: { boxes: [[1, 0], [1, 1], [1, 2]], arrows: [[0, 1], [1, 2]] },
  clean: { boxes: [[0, 0], [1, 1], [2, 0], [1, 2]], arrows: [[0, 1], [2, 1], [1, 3]] },
  hexagonal: { boxes: [[0, 1], [1, 1], [2, 1]], arrows: [[0, 1], [2, 1]] },
  mvc: { boxes: [[1, 0], [0, 2], [2, 2]], arrows: [[0, 1], [0, 2], [1, 2]] },
  'modular-monolith': { boxes: [[0, 0], [1, 0], [2, 0], [1, 2]], arrows: [[0, 3], [1, 3], [2, 3]] },
};
function Shape({ name }: { name: TemplateKey }) {
  const { boxes, arrows } = SHAPES[name];
  const at = ([c, r]: [number, number]) => ({ x: 4 + c * 22, y: 4 + r * 14 });
  return <svg viewBox="0 0 68 42" className="w-[68px] h-[42px] shrink-0" aria-hidden="true">
    {arrows.map(([a, b]) => { const p = at(boxes[a]), q = at(boxes[b]); return <line key={`${a}-${b}`} x1={p.x + 8} y1={p.y + 4} x2={q.x + 8} y2={q.y + 4} className="stroke-[var(--at-muted)]" strokeWidth="1" />; })}
    {boxes.map((b, i) => <rect key={i} {...at(b)} width="16" height="8" rx="2" className="fill-[var(--at-panel)] stroke-[var(--at-accent)]" strokeWidth="1.2" />)}
  </svg>;
}

function Card({ icon, title, tag, body, children }: { icon: ReactNode; title: string; tag?: string; body: string; children: ReactNode }) {
  return <section className={`${panel} flex flex-col gap-3`} aria-label={title}>
    <div className="flex items-center gap-2"><span className="text-[var(--at-link)]">{icon}</span><h4 className="font-semibold">{title}</h4>{tag && <Tag color="green">{tag}</Tag>}</div>
    <p className="text-sm text-[var(--at-muted)]">{body}</p>
    <div className="mt-auto space-y-2">{children}</div>
  </section>;
}

/** The three ways to start a diagram, instead of an empty page with a form behind it. */
export function StartCards({ project, code, boxes, codeState, templates, templateName, onRetry, onCode, onTemplate, onDraw, onImport, onCancel }: {
  project: string;
  code: Code | null;
  /** The names of the boxes the code would give. */
  boxes: string[];
  codeState: 'loading' | 'ready' | 'failed';
  templates: TemplateMatch[];
  templateName: (key: TemplateKey) => string;
  onRetry: () => void;
  onCode: () => void;
  onTemplate: (match: TemplateMatch) => void;
  onDraw: () => void;
  onImport: () => void;
  /** Set when there is a diagram to go back to. */
  onCancel?: () => void;
}) {
  const m = useMessages(SETUP);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-lg font-semibold">{m('startTitle')}</h3><p className="text-xs text-[var(--at-muted)] mt-1">{m('startHint')}</p></div>
      {onCancel && <Button size="small" onClick={onCancel}>{m('cancelStart')}</Button>}
    </div>
    <div className="grid lg:grid-cols-3 gap-4">
      <Card icon={<FolderTree size={18} />} title={m('fromCode')} tag={m('recommended')} body={m('fromCodeBody')}>
        {codeState === 'failed' && <Alert type="warning" showIcon title={m('codeFailed')} action={<Button size="small" onClick={onRetry}>{m('retry')}</Button>} />}
        {codeState === 'ready' && !code?.files.length && <p className="text-sm text-[var(--at-warn)]">{m('notMined')} <Link to={projectHref(project)}>{m('goMine')}</Link></p>}
        {boxes.length > 0 && <div className="space-y-2 pb-2"><p className="text-xs text-[var(--at-muted)]">{m('fromCodePreview', { n: boxes.length })}</p><ul className="flex flex-wrap gap-1.5">{boxes.map(name => <li key={name} className="text-xs border border-[var(--at-line)] bg-[var(--at-page)] rounded px-2 py-0.5 break-all">{name}</li>)}</ul></div>}
        {!!code?.files.length && <p className="text-xs text-[var(--at-muted)]">{m('filesIn', { files: code.files.length, imports: code.imports.length, hash: code.hash.slice(0, 7) })}</p>}
        <Button type="primary" block loading={codeState === 'loading'} disabled={!code?.files.length} onClick={onCode}>{m('fromCodeButton')}</Button>
      </Card>
      <Card icon={<LayoutTemplate size={18} />} title={m('fromTemplate')} body={m('fromTemplateBody')}>
        <ul className="divide-y divide-[var(--at-line)] border border-[var(--at-line)]">{templates.map((t, i) => <li key={t.key}>
          <button type="button" onClick={() => onTemplate(t)} className="w-full flex items-center gap-3 px-3 py-2 text-left cursor-pointer hover:bg-[var(--at-page)] focus-visible:outline-2 focus-visible:outline-[var(--at-accent)]">
            <Shape name={t.key} />
            <span className="min-w-0"><span className="text-sm flex flex-wrap items-center gap-x-2">{templateName(t.key)}{i === 0 && isClose(t) && <Tag color="blue">{m('closest')}</Tag>}</span>
              {t.total > 0 && <span className="block text-xs text-[var(--at-muted)]">{t.found ? m('found', { found: t.found, layers: t.layers, percent: percent(t.mapped, t.total) }) : m('noneFound')}</span>}</span>
          </button>
        </li>)}</ul>
      </Card>
      <Card icon={<PencilRuler size={18} />} title={m('yourself')} body={m('yourselfBody')}>
        <Button block onClick={onDraw}>{m('draw')}</Button>
        <Button block icon={<Upload size={14} />} onClick={onImport}>{m('importJson')}</Button>
      </Card>
    </div>
  </div>;
}
