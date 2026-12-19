// Why a C4 view has nothing to draw, worded for who reads it. The plain reasons tell the person to scan or mine, which
// only owners and project managers of the workspace may do; someone who only reads it is told who can, and what to open
// meanwhile, instead of being sent to a button they do not have.

/** The reasons whose remedy is a maintainer's action (a scan, mining, or saving a grouping). */
export const MAINTAINER_REMEDIES = ['no-snapshot', 'source-not-available', 'too-many-files'] as const;
export type MaintainerRemedy = typeof MAINTAINER_REMEDIES[number];

/** The reader's wording of `reason`, or null when the plain one already fits everyone. */
export function readerReason(reason: string, readOnly: boolean): MaintainerRemedy | null {
  return readOnly && (MAINTAINER_REMEDIES as readonly string[]).includes(reason) ? reason as MaintainerRemedy : null;
}
