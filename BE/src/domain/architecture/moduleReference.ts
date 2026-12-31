// How one file names another, beyond a plain `import ... from` (infrastructure/services/moduleReferences.ts reads it).

/** `import-type` is `import("./x").T` inside a type. */
export const REFERENCE_KINDS = ['reexport', 'require', 'dynamic', 'import-type'] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

/** Kept on an edge and on the import behind a finding. Both absent: a plain import, or a graph read before this was kept. */
export interface ReferenceNote {
  /** Every import behind it takes types only: it is gone after compiling. It is a dependency all the same. */
  typeOnly?: boolean;
  /** The ways it is written besides a plain import. */
  via?: ReferenceKind[];
}

/** Only what is set, so an edge of a graph read before this was kept looks as it always did. */
export const referenceNote = (from: ReferenceNote): ReferenceNote =>
  ({ ...(from.typeOnly ? { typeOnly: true } : {}), ...(from.via?.length ? { via: [...from.via] } : {}) });

/** Two ways a file names the same module are one edge: used while running if either is, and written in both ways. */
export function mergeReference(into: ReferenceNote, other: ReferenceNote): void {
  if (into.typeOnly && !other.typeOnly) delete into.typeOnly;
  if (other.via?.length) into.via = [...new Set([...(into.via ?? []), ...other.via])];
}
