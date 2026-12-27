import { Alert } from 'antd';
import { useMessages } from '@/i18n/define';
import { coverage, needsCode, type Code, type ReviewedArrow } from '@/features/diagram-setup';
import type { Component } from '../workspace-store';
import { SETUP, percent } from './messages';

/** Before a confirmation: which files the diagram covers and what the check will say about the code as it is now. */
export function ConfirmSummary({ code, failed, components, arrows }: { code: Code | null; /** The files could not be read, which is not the same as having none. */ failed: boolean; components: Component[]; arrows: ReviewedArrow[] }) {
  const m = useMessages(SETUP);
  if (failed) return <Alert type="warning" showIcon title={m('codeFailed')} />;
  if (!code?.files.length) return <p className="text-sm">{m('noCode')}</p>;
  const { mapped, total } = coverage(code.files, components);
  if (!mapped) return <Alert type="error" showIcon title={m('protectsNothing')} />;
  const empty = components.filter(c => needsCode(c) && !c.pathPrefixes.length).map(c => c.name);
  const undecided = arrows.filter(a => a.state === 'undecided').length, forbidden = arrows.filter(a => a.state === 'forbidden').length;
  return <div className="space-y-2 text-sm">
    <p className="font-semibold">{m('protects')}</p>
    <ul className="list-disc pl-5 space-y-1">
      <li>{m('covered', { mapped, total, percent: percent(mapped, total) })}</li>
      {empty.length > 0 && <li>{m('emptyBoxes', { list: empty.join(', ') })}</li>}
      {forbidden > 0 && <li>{m('willError', { count: forbidden })}</li>}
      {undecided > 0 && <li>{m('willWarn', { count: undecided })}</li>}
      {!forbidden && !undecided && <li>{m('nothingWrong')}</li>}
      <li>{m('checkedFrom')}</li>
    </ul>
  </div>;
}
