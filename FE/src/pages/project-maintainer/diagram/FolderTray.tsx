import { useState } from 'react';
import { Button, Progress, Select } from 'antd';
import { Folder } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import type { LooseFolder } from '@/features/diagram-setup';
import type { Component } from '../workspace-store';
import { panel } from '../workspace-store';
import { SETUP, percent, shortPath } from './messages';

export const FOLDER_DRAG = 'application/x-archtime-folder';
const SHOWN = 8;
const NEW_BOX = '+new';

/** How much of the repository the diagram covers, and the folders it leaves out: dragged onto a box, or given by list. */
export function FolderTray({ total, mapped, loose, components, locked, onPut, onDragging }: {
  total: number;
  mapped: number;
  loose: LooseFolder[];
  components: Component[];
  locked: boolean;
  /** `into` null: a new box for this folder. */
  onPut: (folder: LooseFolder, into: string | null) => void;
  onDragging: (folder: LooseFolder | null) => void;
}) {
  const m = useMessages(SETUP);
  const [all, setAll] = useState(false);
  const share = percent(mapped, total);
  const options = [...(locked ? [] : [{ value: NEW_BOX, label: `+ ${m('newBox')}` }]), ...components.map(c => ({ value: c.id, label: c.name }))];
  return <section className={panel} aria-label={m('trayTitle')}>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><p className="text-sm">{m('covered', { mapped, total, percent: share })}</p><Progress percent={share} showInfo={false} size="small" className="max-w-xs flex-1 min-w-32" aria-label={m('covered', { mapped, total, percent: share })} /></div>
    {loose.length > 0 && <>
      <h3 className="font-semibold mt-3">{m('trayTitle')}</h3>
      <p className="text-xs text-[var(--at-muted)] mt-1">{m('trayHint')}</p>
      <ul className="flex flex-wrap gap-2 mt-3">{(all ? loose : loose.slice(0, SHOWN)).map(folder => { const label = folder.path || m('rootFiles'); return <li key={folder.path} draggable
        onDragStart={e => { e.dataTransfer.setData(FOLDER_DRAG, folder.path); e.dataTransfer.effectAllowed = 'move'; onDragging(folder); }} onDragEnd={() => onDragging(null)}
        className="flex items-center gap-2 border border-dashed border-[var(--at-line)] bg-[var(--at-page)] pl-2 pr-1 py-1 cursor-grab">
        <Folder size={14} className="text-[var(--at-link)] shrink-0" aria-hidden="true" /><span className="text-xs font-mono break-all" title={label}>{shortPath(label)}</span><span className="text-xs text-[var(--at-muted)] whitespace-nowrap">{m('filesCount', { count: folder.files })}</span>
        <Select size="small" variant="borderless" className="w-28" popupMatchSelectWidth={false} value={null} placeholder={m('putIn')} aria-label={`${label}: ${m('putIn')}`} options={options} onChange={(into: string | null) => { if (into) onPut(folder, into === NEW_BOX ? null : into); }} />
      </li>; })}{!all && loose.length > SHOWN && <li><Button size="small" type="link" onClick={() => setAll(true)}>{m('moreFolders', { n: loose.length - SHOWN })}</Button></li>}</ul>
    </>}
  </section>;
}
