import { Button, Dropdown, Tag } from 'antd';
import type { MenuProps } from 'antd';
import { ChevronDown, X } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import type { Component } from '../workspace-store';
import { panel } from '../workspace-store';
import { SETUP } from './messages';

/** The selected box in one line: its folders, and the same menu a right-click opens, for the keyboard and for touch. */
export function SelectedComponent({ component, menu, onDropFolder, onClose }: {
  component: Component;
  menu: MenuProps['items'];
  onDropFolder: (path: string) => void;
  onClose: () => void;
}) {
  const m = useMessages(SETUP);
  return <section className={`${panel} space-y-3`} aria-label={m('selected')}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold break-words min-w-0">{component.name} <Tag>{component.kind}</Tag></h3>
      <div className="flex gap-2"><Dropdown trigger={['click']} menu={{ items: menu }}><Button size="small">{m('actions')} <ChevronDown size={14} /></Button></Dropdown><Button size="small" type="text" aria-label={m('close')} icon={<X size={16} />} onClick={onClose} /></div>
    </div>
    {component.pathPrefixes.length
      ? <ul className="flex flex-wrap gap-y-2" aria-label={m('folders')}>{component.pathPrefixes.map(path => <li key={path} className="max-w-full"><Tag closable={{ 'aria-label': `${m('dropFolder')}: ${path}` }} onClose={e => { e.preventDefault(); onDropFolder(path); }} className="font-mono max-w-full whitespace-normal break-all">{path}</Tag></li>)}</ul>
      : <p className="text-xs text-[var(--at-warn)]">{m('noFolder')}</p>}
  </section>;
}
