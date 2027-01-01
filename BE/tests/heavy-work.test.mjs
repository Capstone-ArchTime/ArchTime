// On a server with less than 1 GB, mining and LibreOffice take turns: neither ends the other for want of memory, and neither waits for ever.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { HeavyWork, oneAtATime, smallMachine } from "../src/infrastructure/services/heavyWork.ts";
import { MaterialPreviews } from "../src/infrastructure/services/materialPreview.ts";

const MB = 1024 ** 2;

test("the size of the machine decides, and a setting decides before it", () => {
  assert.deepEqual([512 * MB, 1024 * MB, 0, 2 ** 60].map(m => smallMachine(m)), [true, false, false, false]);
  assert.deepEqual([oneAtATime({}, 512 * MB), oneAtATime({}, 2048 * MB), oneAtATime({ ARCHTIME_ONE_HEAVY_JOB: "off" }, 512 * MB), oneAtATime({ ARCHTIME_ONE_HEAVY_JOB: "on" }, 2048 * MB)], [true, false, false, true]);
});

test("one at a time: documents wait for mining, mining waits for documents, and it is its turn when it has waited", () => {
  const work = new HeavyWork(() => true); let free = 0; work.onFree = () => { free++; };
  const first = work.begin("conversion");
  assert.ok(work.mayConvert(), "documents do not wait for each other here");
  const second = work.begin("conversion");
  assert.equal(work.mayMine(), false); assert.equal(work.mayConvert(), false, "no further document goes before the job that waits");
  first(); first(); assert.equal(free, 0, "ending twice counts once"); second(); assert.equal(free, 1);
  assert.ok(work.mayMine()); const mined = work.begin("mining");
  assert.equal(work.mayConvert(), false); mined(); mined(); assert.ok(work.mayConvert()); assert.equal(free, 1);
});

test("with enough memory both work side by side", () => {
  const work = new HeavyWork(() => false); work.begin("mining"); work.begin("conversion");
  assert.ok(work.mayConvert() && work.mayMine());
});

test("while mining has the memory a preview says to come back, readiness is not called broken, and the place is given back after a failure", async () => {
  const work = new HeavyWork(() => true), options = { dir: path.join(os.tmpdir(), `heavy-${process.pid}`), converter: () => path.join(os.tmpdir(), "no-such-program"), timeoutMs: 2_000, maxBytes: 1e6, maxAgeMs: 1e6, heavy: work };
  const previews = new MaterialPreviews(options), mined = work.begin("mining");
  await assert.rejects(previews.open("docx", Buffer.from("x")), { statusCode: 503, reason: "busy", message: /reading a repository/ });
  assert.equal(await previews.check(), "checking");
  mined();
  await assert.rejects(previews.open("docx", Buffer.from("x")), e => e.reason !== "busy");
  assert.ok(work.mayMine(), "the failed conversion gave its place back");
  const trying = previews.check();
  assert.equal(work.mayMine(), false, "the try has its place at once, before it waits for anything");
  assert.equal(await trying, "failed"); assert.ok(work.mayMine());
});
