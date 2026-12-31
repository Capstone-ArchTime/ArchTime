import type { ExtractorLabel } from "../domain/mining/extractorLabel.js";
import { ALGORITHM_VERSION } from "../domain/architecture/buildView.js";
import type { ClusterAlgorithm } from "../domain/architecture/cluster.js";

// Which version of the dependency extractor mining runs (decision Q-28, 16/12/2026).
//
// v1 is the extractor frozen for the research evaluation (ARCHTIME_METHOD=v1, tag eval-frozen-v1, docs/rq1-protocol.md):
// every published result was mined with it. The research repositories are JavaScript/TypeScript with ES imports
// (docs/repo-selection.md, criterion C1), so fixes to the other languages do not change those results; the reading of
// package and alias imports below does. All are kept behind this switch so that v1 can be run exactly.
//
// "current" (the default) is v1 plus:
//   - Go imports resolved through go.mod module paths (v1 matched them against package names and found almost none);
//   - Java imports linked to the file declaring the imported type, plus the types of the same package the code mentions
//     (v1 linked an import to every file of the package and of its parent packages). Added after the Go change, so
//     snapshots already mined as "current" hold the old Java reading: see extractorLabel;
//   - Kotlin files, read like Java ones (v1 does not read them);
//   - JavaScript/TypeScript imports that name a file of the repository through a tsconfig alias or the name of a workspace
//     package (v1 follows relative imports, and `@/x` and `~/x` under src). See extractorLabel for snapshots mined before;
//   - re-exports, `require`, `import()` with a written path and .mjs/.cjs/.mts/.cts files (v1 reads top-level `import ... from`
//     in .ts/.tsx/.js/.jsx). Imports of types only are marked; they still count as dependencies. See extractorLabel.
//
// ARCHTIME_EXTRACTOR=v1 runs the frozen extractor; without it ARCHTIME_METHOD=v1 does the same. Any other value, or none,
// runs "current". A project mined with one version should be mined again, not continued, with the other. For research results
// under v1 use a new workspace: mining again empties the clone the current version used (MiningService prepareClone), but a
// commit v1 cannot read (on Windows a path over 260 characters) keeps the snapshot of the current version, and the changed
// files recorded for a commit keep the names that version gave them.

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
 * Kotlin files were not read. A graph with JavaScript/TypeScript files says whether an import was linked through an alias or a
 * workspace package: "package-links" when one was, so it does not compare with a snapshot mined before that; and
 * "no-package-links" when none was, so it reads the same as before and does. Both read Java and Kotlin by type. Snapshots
 * mined since re-exports, `require` and `import()` are read say so instead: "static-links" when one was found (or a file or a
 * path the versions before did not see), so it does not compare with those; "no-static-links" and "no-static-package-links"
 * when none was, the second when an import was linked through an alias or a workspace package. Graphs
 * without any of these languages are read as they always were, keep "current" and stay comparable with those mined earlier.
 */
export type { ExtractorLabel };

export function extractorLabel(version: ExtractorVersion, nodes: readonly { id: string }[], packageLinks = 0, staticLinks?: number): ExtractorLabel {
  if (version === "v1") return version;
  const javascript = nodes.some(n => /\.([jt]sx?|[cm][jt]s)$/.test(n.id));
  if (javascript && staticLinks !== undefined) return staticLinks > 0 ? "static-links" : packageLinks > 0 ? "no-static-package-links" : "no-static-links";
  if (javascript) return packageLinks > 0 ? "package-links" : "no-package-links";
  return nodes.some(n => /\.(java|kt)$/.test(n.id)) ? "java-types" : version;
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
