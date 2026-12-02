// Child process of n03-restart-mid-job.test.mjs (not a test file itself): the back end's mining worker on a real
// MongoDB database, which the parent kills with SIGKILL while a mining job is running, the way a crash or a redeploy of
// the server ends it. It mines one project and stops answering after its first batch is saved:
//   node --import tsx tests/n03-restart-child.mjs <mongo uri> <database> <project id> <user id>
// Prints "BATCH <n>" once the first batch (n snapshots) is written, then waits to be killed.
import mongoose from "mongoose";

const [uri, dbName, projectId, userId] = process.argv.slice(2);
await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 3000 });
const { SnapshotModel } = await import("../src/infrastructure/database/models/SnapshotModel.ts");
const { MiningService } = await import("../src/infrastructure/services/MiningService.ts");

const insertMany = SnapshotModel.insertMany.bind(SnapshotModel);
let batches = 0;
SnapshotModel.insertMany = async (docs, options) => {
  if (batches++ > 0) return new Promise(() => {}); // the second batch never finishes: the job is running when killed
  const saved = await insertMany(docs, options);
  console.log(`BATCH ${docs.length}`);
  return saved;
};

await MiningService.startMiningJob(projectId, userId);
setInterval(() => {}, 1 << 30); // stay alive until the parent kills this process
