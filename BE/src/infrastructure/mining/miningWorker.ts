// The process of one mining job, started by miningProcess.ts: node miningWorker.js <job id>. It reads the job from the
// database, runs it with the same code as ever and ends. What the rest of the system does after a batch or a new history
// (task links, conformance check, e-mail) stays with the server, which is told about it.
import fs from "node:fs";
import mongoose from "mongoose";
import type { FromMining, SavedCommit, ToMining } from "./miningProcess.js";

const jobId = process.argv[2];
const waiting = new Map<number, () => void>();
const told: Promise<void>[] = [];
let stopped = false, stop = () => { stopped = true; };

const tell = (message: FromMining) => new Promise<void>((resolve, reject) => process.send!(message, undefined, undefined, error => (error ? reject(error) : resolve())));
process.on("message", (message: ToMining) => {
  if (message?.type === "stop") stop();
  else if (message?.type === "batch-done") { waiting.get(message.id)?.(); waiting.delete(message.id); }
});
// Without its server nobody could stop the job or be told about it; the next start of the server marks it interrupted.
const orphaned = () => process.exit(1);
process.on("disconnect", orphaned);
// When the machine runs out of memory, Linux ends the process with the highest score: this one, not the server.
try { fs.writeFileSync("/proc/self/oom_score_adj", "900"); } catch { /* not Linux */ }

// The server has made the collections and indexes.
mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);
const { connectDb } = await import("../../config/db.js");
const { MiningService } = await import("../services/MiningService.js");

let batches = 0;
MiningService.onBatchSaved = async (projectId: string, commits: SavedCommit[]) => {
  const id = ++batches, done = new Promise<void>(resolve => waiting.set(id, resolve));
  await tell({ type: "batch-saved", id, projectId, commits });
  await done;
};
MiningService.onHistoryChanged = projectId => { const sent = tell({ type: "history-changed", projectId }); told.push(sent); return sent; };
stop = () => MiningService.requestStop(jobId);
if (stopped) stop();

try {
  await connectDb();
  await MiningService.runHere(jobId);
  await Promise.allSettled(told);
  await mongoose.disconnect();
  process.off("disconnect", orphaned);
  process.exit(0);
} catch (error) {
  console.error(`[mining] job ${jobId}:`, error);
  process.exit(1);
}
