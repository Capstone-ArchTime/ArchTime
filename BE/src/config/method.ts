import { ALGORITHM_VERSION } from "../domain/architecture/buildView.js";
import type { ClusterAlgorithm } from "../domain/architecture/cluster.js";

// Which version of the dependency extractor mining runs (decision Q-28, 16/12/2026).
//
// v1 is the extractor frozen for the research evaluation (ARCHTIME_METHOD=v1, tag eval-frozen-v1, docs/rq1-protocol.md):
// every published result was mined with it. The research repositories are JavaScript/TypeScript with ES imports
// (docs/repo-selection.md, criterion C1), so fixes to the other languages do not change those results; they are still
// kept behind this switch so that v1 can be run exactly.
//
// "current" (the default) is v1 plus:
//   - Go imports resolved through go.mod module paths (v1 matched them against package names and found almost none);
//   - Java imports linked to the file declaring the imported type, plus the types of the same package the code mentions
//     (v1 linked an import to every file of the package and of its parent packages). Added after the Go change, so
//     snapshots already mined as "current" hold the old Java reading: see extractorLabel;
//   - Kotlin files, read like Java ones (v1 does not read them).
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

/**
 * What a snapshot keeps about how it was read. "java-types" is "current" for a graph with Java or Kotlin files, read by type; a
 * graph labelled "current" that has Java files was mined before that and holds the old package-wide Java edges, and its
 * Kotlin files were not read. Graphs without either are read as they always were, so they keep "current" and stay comparable with those mined earlier.
 */
export type ExtractorLabel = ExtractorVersion | "java-types";

export function extractorLabel(version: ExtractorVersion, nodes: readonly { id: string }[]): ExtractorLabel {
  return version !== "v1" && nodes.some(n => /\.(java|kt)$/.test(n.id)) ? "java-types" : version;
}

// What makes a mined commit an evidence record (decision Q-29, 16/12/2026).
//
// "resolved" (the product default): a change in the resolved file-to-file dependencies, as the views and the bridge read
// them (domain/architecture/bridge.ts). An import written differently (`./b` to `./b.js`) is no change; an import that
// starts to resolve because its target file was added is one.
// "raw" (ARCHTIME_METHOD=v1): a change in the raw import edges stored on the snapshot, the rule every published result was
// mined with. depAdded, depRemoved and archChanges keep that raw meaning under both rules.
export type EvidenceBasis = "resolved" | "raw";

export function evidenceBasis(env: NodeJS.ProcessEnv = process.env): EvidenceBasis {
  return isV1(env.ARCHTIME_METHOD) ? "raw" : "resolved";
}

// Which grouping a snapshot's files get (domain/architecture/cluster.ts CLUSTER_ALGORITHMS, 26/12/2026).
//
// "cluster-louvain-2" (the product default) keeps the number of components in the asked range on code with many parts that
// import nothing from each other. "cluster-louvain-1" (ARCHTIME_METHOD=v1) is the grouping every published result was made
// with. A stored mapping names its version: one made with the other version is shown as old, not as a change of the code.
export function groupingAlgorithm(env: NodeJS.ProcessEnv = process.env): ClusterAlgorithm {
  return isV1(env.ARCHTIME_METHOD) ? "cluster-louvain-1" : ALGORITHM_VERSION;
}
