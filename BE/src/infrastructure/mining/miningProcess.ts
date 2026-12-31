import { fork } from "node:child_process";

/** The facts of a saved commit the task links need (F-13). */
export type SavedCommit = { hash: string; fullHash: string; title: string; trailers: string[]; author: string; date: Date };

/** From the process of a job to the server. */
export type FromMining =
  | { type: "batch-saved"; id: number; projectId: string; commits: SavedCommit[] }
  | { type: "history-changed"; projectId: string };
/** From the server to the process of a job. */
export type ToMining = { type: "stop" } | { type: "batch-done"; id: number };

export interface MiningProcessEnd { code: number | null; signal: NodeJS.Signals | null; error?: Error }
export interface MiningProcess {
  /** Asks it to stop after the commit it is on. */
  stop(): void;
  /** Ends it at once: for a process that no longer answers. What it saved stays. */
  kill?(): void;
  /** Settles when the process is gone, however it ended; never rejects. */
  ended: Promise<MiningProcessEnd>;
}
export interface MiningListener {
  /** The process waits for this one, so the links follow the batch; it must not reject. */
  batchSaved(projectId: string, commits: SavedCommit[]): Promise<void>;
  historyChanged(projectId: string): void;
}
export type LaunchMining = (jobId: string, listener: MiningListener) => MiningProcess;

/** Options of the server's own Node process that its mining processes must not share: the debugger's port, and the heap size when mining has its own. */
export function childArguments(execArgv: readonly string[], memoryMb: number): string[] {
  const kept = execArgv.filter(a => !/^--inspect/.test(a) && !(memoryMb && /^--max[-_]old[-_]space[-_]size/.test(a)));
  return memoryMb ? [...kept, `--max-old-space-size=${memoryMb}`] : kept;
}

/** MINING_MEMORY_MB: the heap one job may use; by default what Node gives any process on the machine. */
const memoryLimit = () => Math.max(0, Math.floor(Number(process.env.MINING_MEMORY_MB)) || 0);

/**
 * Runs one repository job in a Node process of its own (miningWorker.ts). Reading a large repository can use up the
 * memory of the process it runs in; this way that ends the job, and the server goes on answering.
 */
export const forkMining: LaunchMining = (jobId, listener) => {
  const file = import.meta.url.endsWith(".ts") ? "./miningWorker.ts" : "./miningWorker.js";
  // "advanced" keeps dates as dates.
  const child = fork(new URL(file, import.meta.url), [jobId], { execArgv: childArguments(process.execArgv, memoryLimit()), serialization: "advanced" });
  const send = (message: ToMining) => { if (child.connected) child.send(message, () => { /* gone meanwhile: "exit" tells */ }); };
  child.on("message", (message: FromMining) => {
    if (message?.type === "batch-saved") void listener.batchSaved(message.projectId, message.commits).finally(() => send({ type: "batch-done", id: message.id }));
    else if (message?.type === "history-changed") listener.historyChanged(message.projectId);
  });
  const ended = new Promise<MiningProcessEnd>(resolve => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    // Without a process id it never started, and there is no "exit" to wait for.
    child.on("error", error => { if (child.pid === undefined) resolve({ code: null, signal: null, error }); else console.error("[mining] process of job", jobId, error); });
  });
  return { stop: () => send({ type: "stop" }), kill: () => { child.kill("SIGKILL"); }, ended };
};

/** Whether it ended for want of memory: Node aborts when its heap is full (134 where there are no signals), Linux kills when the machine's memory is. */
export const outOfMemory = ({ code, signal }: MiningProcessEnd) => code === 134 || code === 137 || signal === "SIGABRT" || signal === "SIGKILL";
