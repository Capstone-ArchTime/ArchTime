// Which version of the dependency extractor mining runs (decision Q-28, 16/12/2026).
//
// v1 is the extractor frozen for the research evaluation (ARCHTIME_METHOD=v1, tag eval-frozen-v1, docs/rq1-protocol.md):
// every published result was mined with it. The research repositories are JavaScript/TypeScript with ES imports
// (docs/repo-selection.md, criterion C1), so fixes to the other languages do not change those results; they are still
// kept behind this switch so that v1 can be run exactly.
//
// "current" (the default) is v1 plus:
//   - Go imports resolved through go.mod module paths (v1 matched them against package names and found almost none).
//
// ARCHTIME_EXTRACTOR=v1 runs the frozen extractor; without it ARCHTIME_METHOD=v1 does the same. Any other value, or none,
// runs "current". A project mined with one version should be mined again, not continued, with the other.

export type ExtractorVersion = "v1" | "current";

const isV1 = (value: string | undefined) => (value ?? "").trim().toLowerCase() === "v1";

export function extractorVersion(env: NodeJS.ProcessEnv = process.env): ExtractorVersion {
  const own = (env.ARCHTIME_EXTRACTOR ?? "").trim();
  if (own) return isV1(own) ? "v1" : "current";
  return isV1(env.ARCHTIME_METHOD) ? "v1" : "current";
}
