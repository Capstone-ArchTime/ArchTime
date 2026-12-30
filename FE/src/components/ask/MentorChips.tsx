import { Boxes, FileCode2, GitCommitHorizontal, GraduationCap, ListTodo, ShieldAlert, Waypoints, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { focusLabel } from '@/features/ask-ai';
import { useMentorSession } from '@/features/ask-ai-context';
import { mentorStore } from '@/features/mentor-store';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  clearFocus: 'Do not ask about {name}', clearSnapshot: 'Do not tie the question to this snapshot', snapshot: 'Snapshot {label}', thisSnapshot: 'Snapshot on the page',
}, {
  clearFocus: 'Không hỏi về {name} nữa', clearSnapshot: 'Không gắn câu hỏi với phiên bản này', snapshot: 'Phiên bản {label}', thisSnapshot: 'Phiên bản đang xem',
});

const KIND_ICON = { component: Boxes, file: FileCode2, dependency: Waypoints, learning: GraduationCap, jira: ListTodo, finding: ShieldAlert } as const;

function Chip({ icon, text, title, remove, onRemove, strong }: { icon: ReactNode; text: string; title?: string; remove: string; onRemove: () => void; strong?: boolean }) {
  return <span className={`flex min-w-0 max-w-full items-center gap-1 rounded-full border py-0.5 pl-2 pr-1 ${strong ? 'border-[var(--at-accent)]/50 bg-[var(--at-accent)]/10 text-[var(--at-text)]' : 'border-[var(--at-line)] text-[var(--at-muted)]'}`}>
    {icon}<span className="truncate" title={title ?? text}>{text}</span>
    <button type="button" onClick={onRemove} aria-label={remove} title={remove} className="shrink-0 rounded-full p-0.5 text-[var(--at-muted)] hover:text-[var(--at-text)]"><X size={11} aria-hidden="true" /></button>
  </span>;
}

/** What goes with the next question besides its words. Each can be taken out. */
export default function MentorChips({ projectId }: { projectId: string }) {
  const m = useMessages(MSG);
  const { focus, snapshot } = useMentorSession(projectId);
  const Icon = focus ? KIND_ICON[focus.value.kind] : null;
  return <>
    {snapshot && !snapshot.off && <Chip icon={<GitCommitHorizontal size={12} className="shrink-0" aria-hidden="true" />}
      text={snapshot.label ? m('snapshot', { label: snapshot.label }) : m('thisSnapshot')} remove={m('clearSnapshot')} onRemove={() => mentorStore.dropSnapshot(projectId)} />}
    {focus && Icon && <Chip strong icon={<Icon size={12} className="shrink-0 text-[var(--at-link)]" aria-hidden="true" />}
      text={focusLabel(focus.value)} title={focus.value.kind === 'file' ? focus.value.id : focus.value.kind === 'jira' ? `${focus.value.id} · ${focus.value.name}` : undefined}
      remove={m('clearFocus', { name: focusLabel(focus.value) })} onRemove={() => mentorStore.setFocus(projectId, focus.page, null)} />}
  </>;
}
