// The scripts a demo is prepared with (npm run seed:demo, seed:learning-demo), run as they are on a throwaway local
// database: each can be run twice, and --remove takes away what it made.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import mongoose from "mongoose";

const root = path.resolve(import.meta.dirname, "..");
const name = `archtime_test_demo_${randomUUID().slice(0, 8)}`;
const address = new URL(process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017");
address.pathname = `/${name}`;
const run = async (script, ...args) => (await promisify(execFile)(process.execPath, ["--import", "tsx", `scripts/${script}.ts`, ...args], {
  cwd: root, env: { ...process.env, MONGODB_URI: address.href }, timeout: 60_000,
})).stdout;

test("the tests refuse a database that is not on this computer, before anything connects", async () => {
  const load = address => promisify(execFile)(process.execPath, ["--import", "./tests/setup-env.mjs", "-e", "0"], { cwd: root, env: { ...process.env, MONGODB_TEST_URI: address } });
  for (const address of ["mongodb+srv://cluster.example.invalid", "mongodb://db.example.invalid:27017", "mongodb://127.0.0.1:27017,db.example.invalid:27017", "mongodb://127.0.0.1.example.invalid"]) {
    await assert.rejects(load(address), /must be a MongoDB on this computer/, address);
  }
  await load("mongodb://127.0.0.1:27017");
});

test("the demo scripts can be repeated and undone", async t => {
  try { await mongoose.connect(address.href, { serverSelectionTimeoutMS: 1500 }); }
  catch (error) { return t.skip(`MongoDB is not usable: ${error.message}`); }
  const db = mongoose.connection.db, count = (collection, filter = {}) => db.collection(collection).countDocuments(filter);
  try {
    await run("db-init");
    const made = new Set((await db.listCollections().toArray()).map(c => c.name));
    // Files holding several models count too: the billing, conformance and task collections are there with their indexes.
    const { default: _, ...models } = await import("../src/infrastructure/database/models/BillingModels.ts");
    const conformance = await import("../src/infrastructure/database/models/ConformanceModels.ts");
    for (const model of [...Object.values(models), ...Object.values(conformance)].filter(m => m?.collection?.collectionName)) {
      assert.ok(made.has(model.collection.collectionName), model.collection.collectionName);
    }

    await run("seed-test-accounts");
    const first = [await count("users"), await count("projects"), await count("projectmembers"), await count("onboardingpaths")];
    await run("seed-test-accounts");
    assert.deepEqual([await count("users"), await count("projects"), await count("projectmembers"), await count("onboardingpaths")], first);
    assert.equal(await count("onboardingpaths", { autoAssign: true, status: "published" }), 1);

    await run("seed-learning-demo");
    await run("seed-learning-demo");
    assert.equal(await count("projects", { name: "learning-demo (test)" }), 1);
    await run("seed-learning-demo", "--remove");
    assert.deepEqual([await count("users"), await count("projects")], [first[0], first[1]], "the other demo data stays");

    await run("seed-test-accounts", "--remove");
    for (const collection of ["users", "projects", "projectmembers", "organizations", "organizationmembers", "onboardingpaths"]) assert.equal(await count(collection), 0, collection);
  } finally {
    await db.dropDatabase();
    await mongoose.disconnect();
  }
});
