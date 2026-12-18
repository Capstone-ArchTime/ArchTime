import { parentPort } from "node:worker_threads";
import { buildFlowProgram, traceRoute, type FlowConfig, type TraceInput } from "./flowTrace.js";
import { responsibilitySignals } from "./responsibilitySignals.js";
import { discoverScreens } from "./screenDiscovery.js";
import type { BrowserEvidence, ScreenView } from "../../domain/c4/screens.js";

export type AnalysisJob =
  | { kind: "responsibilities" }
  | { kind: "screens"; browser: BrowserEvidence; scope: Pick<ScreenView, "containerId" | "snapshotId" | "fullHash"> }
  | { kind: "trace"; input: Omit<TraceInput, "componentOf"> };
export interface AnalysisRequest {
  key: string;
  init?: { texts: Map<string, string>; config?: FlowConfig };
  job: AnalysisJob;
}

// The compiler and its cyclic AST never leave this thread. Only git blob text,
// C2 evidence and plain result objects are transferred, never executable code.
let active: { key: string; fp: ReturnType<typeof buildFlowProgram> } | undefined;
parentPort?.on("message", ({ key, init, job }: AnalysisRequest) => {
  const started = Date.now();
  if (init) active = { key, fp: buildFlowProgram(init.texts, init.config) };
  if (!active || key !== active.key) throw Error("Program key mismatch");
  const programMs = init ? Math.max(1, Date.now() - started) : 0;
  const result = job.kind === "responsibilities" ? responsibilitySignals(active.fp) : job.kind === "screens" ? discoverScreens(active.fp, job.browser, job.scope) : traceRoute(active.fp, job.input);
  parentPort!.postMessage({ result, files: active.fp.files, programMs });
});
