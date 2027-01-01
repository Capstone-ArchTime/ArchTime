// A server process of its own for ai-run-limits.test.mjs: takes as many places as it can at once and says how many it got.
import mongoose from "mongoose";
import { AiCreditService } from "../../src/infrastructure/services/AiCreditService.ts";

const [uri, dbName, projectId, tries] = process.argv.slice(2);
await mongoose.connect(uri, { dbName });
process.send("ready");
process.on("message", async message => {
  if (message === "go") {
    const asked = await Promise.allSettled(Array.from({ length: +tries }, () => AiCreditService.holdRun(projectId, { pricing: null, client: { info: { external: true } } })));
    process.send({ got: asked.filter(a => a.status === "fulfilled").length, refused: asked.filter(a => a.reason?.code === "AI_UNPRICED_LIMIT").length, other: asked.flatMap(a => (a.reason && a.reason.code !== "AI_UNPRICED_LIMIT" ? [String(a.reason)] : [])) });
  } else process.exit(0);
});
