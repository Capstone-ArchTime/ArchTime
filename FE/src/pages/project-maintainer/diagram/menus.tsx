import type { MenuProps } from 'antd';
import { Ban, Boxes, Check, CircleHelp, FileText, Folder, FolderMinus, Merge, MoveRight, PenLine, Plus, Redo2, Repeat2, Rows3, Settings2, Trash2, Undo2 } from 'lucide-react';
import { COMPONENT_KINDS } from '@/features/component-diagram';
import type { ArrowState, LooseFolder } from '@/features/diagram-setup';
import type { Component } from '../workspace-store';
import { shortPath, type SetupText } from './messages';

type Items = NonNullable<MenuProps['items']>;
const LONG = 'max-h-[50vh] overflow-y-auto';
const icon = (Icon: typeof Check) => <Icon size={14} aria-hidden="true" />;
const blank = <span className="inline-block w-3.5" />;

/** Everything that can be done to a box, without a form. A locked diagram only lets its folders change. */
export function boxMenu({ m, box, others, linked, loose, locked, act }: {
  m: SetupText;
  box: Component;
  others: Component[];
  /** Boxes this one is already allowed to use. */
  linked: ReadonlySet<string>;
  loose: LooseFolder[];
  locked: boolean;
  act: {
    rename: () => void; kind: (kind: string) => void; link: (to: string) => void; merge: (into: string) => void; remove: () => void; details: () => void;
    putFolder: (folder: LooseFolder) => void; dropFolder: (path: string) => void;
  };
}): Items {
  const free = others.filter(c => !linked.has(c.id));
  return [
    { key: 'rename', icon: icon(PenLine), label: m('rename'), extra: 'F2', disabled: locked, onClick: act.rename },
    { key: 'kind', icon: icon(Boxes), label: m('typeLabel'), disabled: locked, children: COMPONENT_KINDS.map(kind => ({ key: `kind:${kind}`, icon: kind === box.kind ? icon(Check) : blank, label: kind, onClick: () => act.kind(kind) })) },
    { key: 'folders', icon: icon(Folder), label: m('folders'), popupClassName: LONG, children: [
      ...(loose.length ? [{ key: 'add', type: 'group' as const, label: m('addFolder'), children: loose.map(f => ({ key: `add:${f.path}`, icon: icon(Plus), title: f.path, label: shortPath(f.path) || m('rootFiles'), extra: m('filesCount', { count: f.files }), onClick: () => act.putFolder(f) })) }] : []),
      ...(box.pathPrefixes.length ? [{ key: 'drop', type: 'group' as const, label: m('dropFolder'), children: box.pathPrefixes.map(path => ({ key: `drop:${path}`, icon: icon(FolderMinus), title: path, label: shortPath(path), onClick: () => act.dropFolder(path) })) }] : []),
      { key: 'write', icon: icon(FileText), label: m('writePath'), onClick: act.details },
    ] },
    { type: 'divider' },
    { key: 'link', icon: icon(MoveRight), label: m('linkTo'), disabled: locked || !free.length, popupClassName: LONG, children: free.map(c => ({ key: `link:${c.id}`, label: c.name, onClick: () => act.link(c.id) })) },
    { key: 'merge', icon: icon(Merge), label: m('merge'), disabled: locked || !others.length, popupClassName: LONG, children: others.map(c => ({ key: `merge:${c.id}`, label: c.name, onClick: () => act.merge(c.id) })) },
    { type: 'divider' },
    { key: 'details', icon: icon(Settings2), label: m('details'), onClick: act.details },
    { key: 'remove', icon: icon(Trash2), label: m('removeBox'), danger: true, disabled: locked, onClick: act.remove },
  ];
}

/** An arrow: decide it, turn it round, or take it away. */
export function arrowMenu({ m, title, state, inCode, locked, act }: {
  m: SetupText;
  title: string;
  state: ArrowState;
  /** The code has this dependency today, so taking the decision back leaves it undecided. */
  inCode: boolean;
  locked: boolean;
  act: { allow: () => void; forbid: () => void; clear: () => void; reverse: () => void; label: () => void };
}): Items {
  if (locked) return [{ key: 'title', type: 'group', label: title, children: [{ key: 'locked', label: m('lockedArrow'), disabled: true }] }];
  return [{ key: 'title', type: 'group', label: title, children: [
    ...(state === 'allowed' ? [] : [{ key: 'allow', icon: icon(Check), label: m('allowed'), onClick: act.allow }]),
    ...(state === 'forbidden' ? [] : [{ key: 'forbid', icon: icon(Ban), label: m('notAllowed'), onClick: act.forbid }]),
    // An arrow of the code cannot be turned round here: the code would still go the old way.
    ...(state === 'allowed' && !inCode ? [{ key: 'reverse', icon: icon(Repeat2), label: m('reverse'), onClick: act.reverse }] : []),
    ...(state === 'allowed' ? [{ key: 'label', icon: icon(PenLine), label: m('editLabel'), onClick: act.label }] : []),
    ...(state === 'undecided' ? [] : inCode
      ? [{ key: 'clear', icon: icon(CircleHelp), label: m('undecide'), onClick: act.clear }]
      : [{ key: 'clear', icon: icon(Trash2), label: m('removeArrow'), danger: true, onClick: act.clear }]),
  ] }];
}

/** The empty canvas. */
export function canvasMenu({ m, locked, canUndo, canRedo, act }: {
  m: SetupText;
  locked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  act: { add: () => void; undo: () => void; redo: () => void; arrange: () => void };
}): Items {
  return [
    { key: 'add', icon: icon(Plus), label: m('addHere'), disabled: locked, onClick: act.add },
    { key: 'arrange', icon: icon(Rows3), label: m('arrange'), onClick: act.arrange },
    { type: 'divider' },
    { key: 'undo', icon: icon(Undo2), label: m('undo'), extra: 'Ctrl+Z', disabled: !canUndo, onClick: act.undo },
    { key: 'redo', icon: icon(Redo2), label: m('redo'), extra: 'Ctrl+Y', disabled: !canRedo, onClick: act.redo },
  ];
}
