// Which version of the ArchTime method the server runs (2026-12-03).
//
// v1 is the method frozen for the C11 evaluation in the paper (docs/rq1-protocol.md): extractor 'es-import' without alias
// resolution, Louvain clustering with folder affinity (cluster.ts), plain FACT/citation checks for the mentor. It stays the
// default so that every published result can be reproduced.
//
// v2 (docs/v2-protocol-draft.md) is opt-in until it has been tuned on the v2 development set and evaluated once on a new
// test set:
//   extractor  all module syntax + alias resolution (tsconfig paths, package.json imports/exports, workspace packages)
//   grouping   package-first hierarchical clustering with co-change edges and folder-hierarchy folding (clusterV2.ts)
//   changes    minimum component size and one-step flicker suppression for added/removed components (changeFilter.ts)
//   mentor     a FACT must share a term with the commit it cites (mentor/claimSupport.ts)
//
// ARCHTIME_METHOD=v2 switches all four; ARCHTIME_EXTRACTOR, ARCHTIME_GROUPING, ARCHTIME_CHANGES and ARCHTIME_MENTOR_CHECK
// (v1|v2) override one part. A project mined with one extractor should be re-mined, not continued, with the other.

export type MethodVersion = "v1" | "v2";
export type MethodPart = "extractor" | "grouping" | "changes" | "mentor";

const VARIABLE: Record<MethodPart, string> = {
  extractor: "ARCHTIME_EXTRACTOR", grouping: "ARCHTIME_GROUPING", changes: "ARCHTIME_CHANGES", mentor: "ARCHTIME_MENTOR_CHECK",
};

const parse = (value: string | undefined): MethodVersion | null => {
  const v = (value ?? "").trim().toLowerCase();
  return v === "v1" || v === "v2" ? v : null;
};

export function methodVersion(part: MethodPart, env: NodeJS.ProcessEnv = process.env): MethodVersion {
  return parse(env[VARIABLE[part]]) ?? parse(env.ARCHTIME_METHOD) ?? "v1";
}
