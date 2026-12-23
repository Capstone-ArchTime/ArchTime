import { parentPort } from "node:worker_threads";
import { buildFlowProgram, traceRoute, type FlowConfig, type TraceInput } from "./flowTrace.js";
import { traceJavaRoute } from "./javaFlow.js";
import { JvmTypes } from "./javaTypes.js";
import { responsibilitySignals } from "./responsibilitySignals.js";
import { discoverScreens } from "./screenDiscovery.js";
import type { BrowserEvidence, ScreenView } from "../../domain/c4/screens.js";

export type AnalysisJob =
  | { kind: "responsibilities" }
  | { kind: "screens"; browser: BrowserEvidence; scope: Pick<ScreenView, "containerId" | "snapshotId" | "fullHash"> }
  | { kind: "trace" | "jvm-trace"; input: Omit<TraceInput, "componentOf"> };
export interface AnalysisRequest {
  key: string;
  init?: { texts: Map<string, string>; config?: FlowConfig; /** Java and Kotlin files, for "jvm-trace" jobs only. */ jvm?: boolean };
  job: AnalysisJob;
}

// The compiler and its cyclic AST never leave this thread. Only git blob text,
// C2 evidence and plain result objects are transferred, never executable code.
let active: { key: string; fp: ReturnType<typeof buildFlowProgram> } | { key: string; types: JvmTypes } | undefined;
parentPort?.on("message", ({ key, init, job }: AnalysisRequest) => {
  const started = Date.now();
  if (init) active = init.jvm ? { key, types: new JvmTypes(init.texts) } : { key, fp: buildFlowProgram(init.texts, init.config) };
  if (!active || key !== active.key) throw Error("Program key mismatch");
  const programMs = init ? Math.max(1, Date.now() - started) : 0;
  if (job.kind === "jvm-trace" || !("fp" in active)) {
    if (job.kind !== "jvm-trace" || !("types" in active)) throw Error("Program kind mismatch");
    parentPort!.postMessage({ result: traceJavaRoute(active.types, job.input), files: active.types.files.size, programMs });
    return;
  }
  const result = job.kind === "responsibilities" ? responsibilitySignals(active.fp) : job.kind === "screens" ? discoverScreens(active.fp, job.browser, job.scope) : traceRoute(active.fp, job.input);
  parentPort!.postMessage({ result, files: active.fp.files, programMs });
});
