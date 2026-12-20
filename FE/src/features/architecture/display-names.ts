// Names on the map that tell components apart. The grouping names a cluster after its folder and, when several share
// it, adds a number ("Commons / Cli", "Commons / Cli 2", "Commons / Cli 3"): the number says nothing about what the
// cluster is. Such a cluster is shown with its central member instead ("Commons / Cli · Option"): the class or file
// the most other members of the snapshot depend on. The name the grouping gave stays in the hover text and the details.

import type { ArchitectureView } from './types.ts';

const NUMBERED = /^(.*\S)\s+(\d+)$/;
/** A member's short name: its last path segment, without the extension. */
const shortName = (name: string) => (name.split('/').pop() ?? name).replace(/\.[A-Za-z0-9]+$/, '');

/** The shown name of every component whose own name is a shared folder plus a number; the others keep theirs. */
export function displayNames(view: Pick<ArchitectureView, 'components' | 'classes' | 'classEdges'>): Map<string, string> {
  const baseOf = (name: string) => NUMBERED.exec(name)?.[1] ?? name;
  const groups = new Map<string, string[]>();
  for (const c of view.components) groups.set(baseOf(c.name), [...(groups.get(baseOf(c.name)) ?? []), c.id]);

  const used = new Map<string, number>();
  for (const e of view.classEdges) if (e.source !== e.target) used.set(e.target, (used.get(e.target) ?? 0) + 1);
  const classById = new Map(view.classes.map(c => [c.id, c]));

  const names = new Map<string, string>();
  for (const [base, ids] of groups) {
    if (ids.length < 2) continue;
    const hints = new Map<string, string>();
    for (const id of ids) {
      const component = view.components.find(c => c.id === id)!;
      if (!NUMBERED.test(component.name)) continue;
      const central = component.memberIds.map(m => classById.get(m)).filter(c => !!c)
        .sort((a, b) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.name.length - b.name.length || a.name.localeCompare(b.name))[0];
      if (central) hints.set(id, shortName(central.name));
    }
    // A hint two clusters share would not tell them apart: those keep their numbers.
    const counts = new Map<string, number>();
    for (const hint of hints.values()) counts.set(hint, (counts.get(hint) ?? 0) + 1);
    for (const [id, hint] of hints) if (counts.get(hint) === 1) names.set(id, `${base} · ${hint}`);
  }
  return names;
}
