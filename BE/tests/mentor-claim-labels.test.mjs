import test from "node:test";
import assert from "node:assert/strict";
import { citedHashes, enforceClaimLabels, minedCommitMatcher } from "../src/domain/mentor/claimLabels.ts";
import { ProjectChatUseCase } from "../src/application/use-cases/llm/ProjectChatUseCase.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";
import { EvidenceModel } from "../src/infrastructure/database/models/EvidenceModel.ts";
import { ArchitectureMappingModel } from "../src/infrastructure/database/models/ArchitectureMappingModel.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";
import { chatSources, minedCommits, viewerQuestions } from "../src/infrastructure/services/projectChatSources.ts";

const MINED = [
  { hash: "a1b2c3d", fullHash: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678" },
  { hash: "0f9e8d7", fullHash: "0f9e8d7c6b5a49382716051a2b3c4d5e6f708192" },
  { hash: "c0ffee1" }, // an old snapshot that kept only the short hash
];
const isMined = minedCommitMatcher(MINED);

test("Mentor labels: a mined commit is matched by any prefix of 7+ characters, case aside", () => {
  assert.equal(isMined("a1b2c3d"), true);
  assert.equal(isMined("A1B2C3D4E5"), true);
  assert.equal(isMined("a1b2c3d4e5f60718293a4b5c6d7e8f9012345678"), true);
  assert.equal(isMined("a1b2c3e"), false, "one character off");
  assert.equal(isMined("a1b2c3"), false, "too short to identify a commit");
  assert.equal(isMined("c0ffee1"), true, "legacy short snapshot");
  assert.equal(isMined("1234567"), false);
});

test("Mentor labels: citations are hashes in backticks, or bare hex words that mix digits and letters", () => {
  assert.deepEqual(citedHashes("See `A1B2C3D` and 0f9e8d7c, not 1234567, deadbeef or `src/app.ts`."), ["a1b2c3d", "0f9e8d7c"]);
  assert.deepEqual(citedHashes("No commits here."), []);
});

test("Mentor labels: a FACT with a valid citation stays a FACT and the text is untouched", () => {
  const answer = "- [FACT] The auth module was split out in `a1b2c3d`.\n- [INFERENCE] This suggests a layered design.";
  const { text, check } = enforceClaimLabels(answer, isMined);
  assert.equal(text, answer);
  assert.deepEqual(check, { downgraded: 0, removedCitations: [], labels: { FACT: 1, INFERENCE: 1, UNKNOWN: 0 } });
});

test("Mentor labels: a FACT without any citation is downgraded to INFERENCE", () => {
  const { text, check } = enforceClaimLabels("[FACT] The project uses Express.", isMined);
  assert.equal(text, "[INFERENCE] The project uses Express.");
  assert.equal(check.downgraded, 1);
  assert.deepEqual(check.labels, { FACT: 0, INFERENCE: 1, UNKNOWN: 0 });
});

test("Mentor labels: a citation to a commit that was never mined is removed, and its FACT downgraded", () => {
  const { text, check } = enforceClaimLabels("[FACT] Payments were added in `deadbee1` (see `ffff0000`).", isMined);
  assert.equal(text, "[INFERENCE] Payments were added in.", "the made-up hashes and the empty parentheses are gone");
  assert.deepEqual(check.removedCitations, ["deadbee1", "ffff0000"]);
  assert.equal(check.downgraded, 1);
});

test("Mentor labels: one valid citation is enough; invalid ones beside it are still removed", () => {
  const { text, check } = enforceClaimLabels("[FACT] Routing moved in `a1b2c3d`, `bad1234`.", isMined);
  assert.equal(text, "[FACT] Routing moved in `a1b2c3d`.");
  assert.equal(check.downgraded, 0);
  assert.deepEqual(check.removedCitations, ["bad1234"]);
});

test("Mentor labels: each claim on a line is judged on its own citations", () => {
  const line = "[FACT] The API layer appeared in `0f9e8d7`. [FACT] It was later rewritten. [UNKNOWN] Why is not recorded.";
  const { text, check } = enforceClaimLabels(line, isMined);
  assert.equal(text, "[FACT] The API layer appeared in `0f9e8d7`. [INFERENCE] It was later rewritten. [UNKNOWN] Why is not recorded.");
  assert.equal(check.downgraded, 1);
});

test("Mentor labels: a citation written before the label on the same line counts for that claim", () => {
  const { text } = enforceClaimLabels("- `a1b2c3d` [FACT] introduced the cache.", isMined);
  assert.equal(text, "- `a1b2c3d` [FACT] introduced the cache.");
});

test("Mentor labels: a citation on another line does not back a FACT", () => {
  const { text } = enforceClaimLabels("[FACT] The cache was introduced.\nSee `a1b2c3d`.", isMined);
  assert.equal(text, "[INFERENCE] The cache was introduced.\nSee `a1b2c3d`.");
});

test("Mentor labels: INFERENCE and UNKNOWN are never changed, and words are not mistaken for hashes", () => {
  const answer = "[INFERENCE] The team accepted a decoupled design.\n[UNKNOWN] The data does not say who decided.";
  assert.equal(enforceClaimLabels(answer, isMined).text, answer);
});

// ── hashes in file names (rule "names-apart", the app since 2026-12-26) ───────

const BUILT = "[FACT] The largest files are `assets/js/00348b81.15f60abc75.js` and assets/js/01657c2b.3f0e8bf4ba.js (see `a1b2c3d`).";

test("Mentor labels: hex words in file names and paths are no citations and stay in the text", () => {
  const { text, check } = enforceClaimLabels(BUILT, isMined, "names-apart");
  assert.equal(text, BUILT);
  assert.deepEqual(check, { downgraded: 0, removedCitations: [], labels: { FACT: 1, INFERENCE: 0, UNKNOWN: 0 }, modelLabels: { FACT: 1, INFERENCE: 0, UNKNOWN: 0 }, inherited: 0, unlabelled: 0, mismatched: 0, general: 0, reasons: 0 });
  for (const name of [
    "00348b81.js", "main.00348b81.js", "chunk-00348b81.js", "00348b81-chunk.css", "vendor_00348b81.js", "docs/00348b81", "00348b81/index.ts", "./00348b81",
    "src\\00348b81\\a.ts", "`assets/[00348b81].js`", "`assets/js/$00348b81`", "`src/icon+00348b81`", "0.0.0-experimental-00348b81", "[name].00348b81.js",
    "550e8400-e29b-41d4-a716-44665544000a", "main.00348b81.{js,css}", "`packages/lib@00348b81/index.ts`", "`src/[id].00348b81.js`",
  ]) {
    const line = `The change touched ${name} twice.`;
    assert.deepEqual(citedHashes(line, "names-apart"), [], name);
    assert.equal(enforceClaimLabels(line, () => false, "names-apart").text, line);
  }
});

test("Mentor labels: a made-up hash next to punctuation is still a citation and is removed", () => {
  for (const [line, left] of [
    ["It moved (deadbee1).", "It moved."], ["It moved in deadbee1.", "It moved in."], ["In deadbee1, it moved.", "In, it moved."], ["In deadbee1: it moved.", "In: it moved."],
    ["- deadbee1 - it moved", "- - it moved"], ["-deadbee1 it moved", "- it moved"], ["**deadbee1** moved", "**** moved"], ["It moved in deadbee1.\nThen", "It moved in.\nThen"],
    ["From deadbee1..deadbee2 it grew", "From.. it grew"], ["Run `git show deadbee1 -- src/app.ts`", "Run `git show -- src/app.ts`"], ["See `deadbee1:src/app.ts`", "See `:src/app.ts`"],
    ["In `origin/main..deadbee1` it moved", "In `origin/main..` it moved"], ["In `deadbee1..origin/main` it moved", "In `..origin/main` it moved"], ["See `facebook/docusaurus@deadbee1`", "See `facebook/docusaurus@`"],
    ["See `https://github.com/o/r/compare/deadbee1...deadbee2`", "See `https://github.com/o/r/compare/...`"], ["It moved in deadbee1.[UNKNOWN] Why?", "It moved in.[UNKNOWN] Why?"], ["[UNKNOWN]-deadbee1 moved", "[UNKNOWN]- moved"],
    ["See https://github.com/o/r/commit/deadbee1.", "See https://github.com/o/r/commit/."], ["It moved in `deadbee1`.", "It moved in."], ["`src/app.ts` came with deadbee1 and `src/b.ts`", "`src/app.ts` came with and `src/b.ts`"],
  ]) {
    const { text, check } = enforceClaimLabels(line, isMined, "names-apart");
    assert.equal(text, left);
    assert.ok(check.removedCitations.length > 0, line);
  }
});

test("Mentor labels: a file name backs no FACT, even when its hex part is a mined commit", () => {
  assert.equal(enforceClaimLabels("[FACT] `js/a1b2c3d.js` was added.", isMined, "names-apart").text, "[INFERENCE] `js/a1b2c3d.js` was added.");
  assert.equal(enforceClaimLabels("[FACT] a.js was added (a1b2c3d).", isMined, "names-apart").text, "[FACT] a.js was added (a1b2c3d).");
});

test("Mentor labels: two hashes joined by a slash or a hyphen, and a hash in the web address of a repository, are citations", () => {
  const names = (line) => enforceClaimLabels(line, isMined, "names-apart");
  for (const line of [
    "[FACT] The jobs module was split in a1b2c3d/0f9e8d7.", "[FACT] It grew over a1b2c3d-0f9e8d7.", "[FACT] It was split (`a1b2c3d/0f9e8d7`).", "[FACT] It was split in a1b2c3d/0f9e8d7.[UNKNOWN] Why?",
    "[FACT] See https://github.com/o/r/tree/a1b2c3d for the state.", "[FACT] See `https://github.com/o/r/blob/a1b2c3d/src/a.ts`.", "[FACT] See https://github.com/o/r/commit/a1b2c3d.patch.",
  ]) assert.equal(names(line).text, line);
  for (const [line, left, removed] of [
    ["[FACT] Split in deadbe1/deadbe2 (`a1b2c3d`)", "[FACT] Split in (`a1b2c3d`)", ["deadbe1", "deadbe2"]], ["[FACT] Split in deadbe1/a1b2c3d.", "[FACT] Split in a1b2c3d.", ["deadbe1"]],
    ["[FACT] Split in `a1b2c3d/deadbe1`.", "[FACT] Split in `a1b2c3d`.", ["deadbe1"]], ["[FACT] Split in `deadbe1-deadbe2`.", "[INFERENCE] Split in.", ["deadbe1", "deadbe2"]],
    ["See https://github.com/o/r/blob/deadbe1/src/a.ts", "See https://github.com/o/r/blob//src/a.ts", ["deadbe1"]],
  ]) assert.deepEqual([names(line).text, names(line).check.removedCitations], [left, removed]);
  for (const name of [
    "assets/deadbe1/deadbe2.js", "deadbe1-deadbe2.js", "chunk-deadbe1-deadbe2", "x/deadbe1/deadbe2", "`assets/[deadbe1-deadbe2].js`", "20260115-deadbe1", "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "assets/blob/deadbe1.js", "assets/tree/deadbe1", "https://cdn.example/raw/deadbe1.js",
  ]) assert.equal(names(`It touched ${name} twice.`).text, `It touched ${name} twice.`);
});

test("Mentor labels: the old rule, which the published answers were checked with, still cuts them", () => {
  for (const args of [[], ["any-hex-word"]]) {
    const { text, check } = enforceClaimLabels(BUILT, isMined, ...args);
    assert.equal(text, "[FACT] The largest files are `assets/js/..js` and assets/js/..js (see `a1b2c3d`).");
    assert.deepEqual(check.removedCitations, ["00348b81", "15f60abc75", "01657c2b", "3f0e8bf4ba"]);
  }
  assert.deepEqual(citedHashes("main.00348b81.js"), ["00348b81"]);
});

test("Mentor labels: 2,000 blanks after an open bracket do not hold up the server, and the tidied text is the same", () => {
  const started = performance.now();
  for (const blank of [" ", "\t", "\u00a0"]) assert.equal(enforceClaimLabels(`[FACT] Moved (${blank.repeat(2_000)}deadbe1`, isMined).text.trimEnd(), "[INFERENCE] Moved (");
  assert.ok(performance.now() - started < 1_000, "the time must not grow with the cube of their number");
  for (const [line, left] of [
    ["a (  see  `deadbe1` ,  ; ) b", "a b"], ["a ( cf. : , deadbe1 ) b", "a b"], ["a (xem\t:\tdeadbe1)\t.", "a."], ["a (\u00a0deadbe1 \u00a0)\tb", "a b"],
    ["a ( x , deadbe1 ) b", "a ( x) b"], ["a\tb (deadbe1)", "a\tb"], ["a (see deadbe1", "a (see"], ["a , \t, deadbe1 b", "a, b"],
  ]) assert.equal(enforceClaimLabels(line, isMined).text, left, line);
});

// ── in the chat use case ─────────────────────────────────────────────────────

const query = (rows) => {
  const q = { sort: () => q, limit: () => q, select: () => q, lean: async () => rows };
  return q;
};

test("Mentor labels: the chat answer, its evidence panel and the saved history all carry the checked text", async (t) => {
  const evidence = [{ commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678", type: "ADDED", changeTitle: "Add cache", summary: "", date: new Date(), files: 2, depsAdded: 1, depsRemoved: 0, sourceFiles: [] }];
  t.mock.method(SnapshotModel, "find", () => query([]));
  t.mock.method(SnapshotModel, "countDocuments", async () => 0);
  t.mock.method(SnapshotModel, "findOne", () => query(null));
  t.mock.method(EvidenceModel, "find", () => query(evidence));
  t.mock.method(EvidenceModel, "countDocuments", async () => 1);

  // Mentor context 1.3 also reads the stored groupings; none here.

  t.mock.method(ArchitectureMappingModel, "find", () => query([]));
  const reply = "[FACT] A cache was added in `a1b2c3d`.\n[FACT] It replaced Redis in `badc0de`.";
  t.mock.method(LlmModelRegistry, "resolve", async () => ({
    modelId: null, modelKey: "test", pricing: null,
    client: { info: { model: "test-model", host: "localhost", external: false }, complete: async () => reply },
  }));

  const saved = [];
  const asked = [];
  const useCase = new ProjectChatUseCase(
    { assertCanAppend: async () => {}, append: async (input) => { saved.push(input); return { id: "c1", title: "t" }; } },
    { record: async () => {} },
    { among: async (projectId, hashes) => { asked.push({ projectId, hashes }); return [{ ...MINED[0], title: "A cache was added" }]; } },
    viewerQuestions,
    chatSources,
  );
  const result = await useCase.execute({ project: { id: "p1", name: "api", repoUrl: "https://git.example/api" }, userId: "u-labels", messages: [{ role: "user", content: "What changed?" }] });

  assert.deepEqual(asked, [{ projectId: "p1", hashes: ["a1b2c3d", "badc0de"] }], "the cited hashes are looked up among the project's commits");
  assert.equal(result.answer, "[FACT] A cache was added in `a1b2c3d`.\n[INFERENCE] It replaced Redis in.");
  assert.deepEqual(result.labelCheck, { downgraded: 1, removedCitations: ["badc0de"], labels: { FACT: 1, INFERENCE: 1, UNKNOWN: 0 }, modelLabels: { FACT: 2, INFERENCE: 0, UNKNOWN: 0 }, inherited: 0, unlabelled: 0, mismatched: 0, general: 0, reasons: 0 });
  assert.deepEqual(result.evidence.commits, ["a1b2c3d"]);
  assert.equal(saved[0].answer.content, result.answer);
  assert.deepEqual(saved[0].answer.labelCheck, result.labelCheck);
});

test("Mentor labels: the app keeps file names whole; under ARCHTIME_METHOD=v1 it answers as it did", async (t) => {
  t.mock.method(SnapshotModel, "find", () => query([]));
  t.mock.method(SnapshotModel, "countDocuments", async () => 0);
  t.mock.method(SnapshotModel, "findOne", () => query(null));
  t.mock.method(EvidenceModel, "find", () => query([]));
  t.mock.method(EvidenceModel, "countDocuments", async () => 0);
  t.mock.method(ArchitectureMappingModel, "find", () => query([]));
  const prompts = [];
  t.mock.method(LlmModelRegistry, "resolve", async () => ({
    modelId: null, modelKey: "test", pricing: null,
    client: { info: { model: "test-model", host: "localhost", external: false }, complete: async (messages) => { prompts.push(messages[0].content); return BUILT; } },
  }));
  const asked = [];
  const useCase = new ProjectChatUseCase(
    { assertCanAppend: async () => {}, append: async () => ({ id: "c1", title: "t" }) },
    { record: async () => {} },
    { among: async (projectId, hashes) => { asked.push(hashes); return [MINED[0]]; } },
    viewerQuestions,
    chatSources,
  );
  const ask = () => useCase.execute({ project: { id: "p1", name: "api", repoUrl: "https://git.example/api" }, userId: "u-names", messages: [{ role: "user", content: "Which files?" }] });
  const saved = process.env.ARCHTIME_METHOD;
  try {
    delete process.env.ARCHTIME_METHOD;
    assert.equal((await ask()).answer, BUILT.replace("FACT", "INFERENCE"), "the names stay whole; that they are the largest files is not in the record of the commit");
    process.env.ARCHTIME_METHOD = "v1";
    assert.match((await ask()).answer, /`assets\/js\/\.\.js`/);
  } finally {
    if (saved === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = saved;
  }
  assert.deepEqual(asked, [["a1b2c3d"], ["00348b81", "15f60abc75", "01657c2b", "3f0e8bf4ba", "a1b2c3d"]]);
  assert.match(prompts[0], /^FILES: "source files"/m);
  assert.doesNotMatch(prompts[1], /source files/, "the project data of 1.3");
});

test("F-06 (WF-02): the 16th question within a minute is refused (MSG10); the first 15 are answered", async (t) => {
  t.mock.method(SnapshotModel, "find", () => query([]));
  t.mock.method(SnapshotModel, "countDocuments", async () => 0);
  t.mock.method(SnapshotModel, "findOne", () => query(null));
  t.mock.method(EvidenceModel, "find", () => query([]));
  t.mock.method(EvidenceModel, "countDocuments", async () => 0);

  // Mentor context 1.3 also reads the stored groupings; none here.

  t.mock.method(ArchitectureMappingModel, "find", () => query([]));
  let calls = 0;
  t.mock.method(LlmModelRegistry, "resolve", async () => ({
    modelId: null, modelKey: "test", pricing: null,
    client: { info: { model: "test-model", host: "localhost", external: false }, complete: async () => { calls++; return "[INFERENCE] Nothing was mined yet."; } },
  }));
  const useCase = new ProjectChatUseCase(
    { assertCanAppend: async () => {}, append: async () => ({ id: "c1", title: "t" }) },
    { record: async () => {} },
    { among: async () => [] },
    viewerQuestions,
    chatSources,
  );
  const ask = () => useCase.execute({ project: { id: "p1", name: "api", repoUrl: "https://git.example/api" }, userId: "u-msg10", messages: [{ role: "user", content: "What changed?" }] });
  for (let i = 0; i < 15; i++) await ask();
  await assert.rejects(ask(), e => e.statusCode === 429 && e.code === "RATE_LIMITED" && /too quickly/.test(e.message));
  assert.equal(calls, 15, "the refused question never reached the model (no cost)");
});

const APP = "names-apart";
const app = (text, facts) => enforceClaimLabels(text, isMined, APP, facts);

test("Mentor labels: an item of a list stands on the one commit the line above names, in the app only", () => {
  const list = "Commit `a1b2c3d` did this:\n\n- [FACT] It added the cache.\n- [FACT] It renamed the router.";
  const { text, check } = app(list);
  assert.equal(text, list);
  assert.deepEqual([check.inherited, check.downgraded, check.labels.FACT], [2, 0, 2]);
  const old = enforceClaimLabels(list, isMined);
  assert.equal(old.check.downgraded, 2, "the published rule of RQ2 is as it was");
  assert.deepEqual(Object.keys(old.check), ["downgraded", "removedCitations", "labels"]);
});

test("Mentor labels: a list borrows no commit that is not clearly its own", () => {
  const two = MINED.map(c => c.hash.slice(0, 7));
  for (const [why, text] of Object.entries({
    "two commits above": `\`${two[0]}\` and \`${two[1]}\` did this:\n- [FACT] It added the cache.`,
    "another paragraph between": "Commit `a1b2c3d` came first.\n\nThe project also uses Koa.\n- [FACT] It added the cache.",
    "a commit that does not exist above": "Commit `deadbe1` did this:\n- [FACT] It added the cache.",
    "a commit that does not exist in the item": "Commit `a1b2c3d` did this:\n- [FACT] It added the cache in `deadbe1`.",
    "the item before it": "- `a1b2c3d` [FACT] added the cache.\n- [FACT] The router was renamed.",
  })) {
    const { text: out, check } = app(text);
    assert.match(out, /\[INFERENCE\]/, why);
    assert.equal(check.downgraded, 1, why);
    assert.equal(check.inherited, 0, why);
  }
});

test("Mentor labels: a claim about the whole history is no FACT, whatever commit it names", () => {
  for (const claim of [
    "All later commits after `a1b2c3d` only update packages.", "Every snapshot since `a1b2c3d` is from Dependabot.", "No other commit than `a1b2c3d` removed a dependency.",
    "The cache of `a1b2c3d` was never removed.", "Tất cả các commit sau `a1b2c3d` là của Dependabot.", "Các commit sau `a1b2c3d` đều chỉ nâng gói.", "Không có commit nào sau `a1b2c3d` đổi kiến trúc.",
  ]) {
    const { text, check } = app(`[FACT] ${claim}`);
    assert.match(text, /^\[INFERENCE\]/, claim);
    assert.deepEqual([check.general, check.downgraded], [1, 0], claim);
  }
  for (const claim of ["`a1b2c3d` changed all files of the folder.", "`a1b2c3d` only moved one file.", "`a1b2c3d` made no change to the routes.", "`a1b2c3d` đổi tất cả tệp trong thư mục.", "All listed snapshots from `a1b2c3d` on have 36 files."]) {
    assert.equal(app(`[FACT] ${claim}`).check.labels.FACT, 1, claim);
  }
  assert.equal(app("[INFERENCE] All later commits are from Dependabot.").check.general, 1, "said of an INFERENCE too");
});

test("Mentor labels: counts and dates are compared with the commit they are said of", () => {
  const facts = [{ hash: "a1b2c3d", fullHash: MINED[0].fullHash, date: new Date("2019-01-11T09:00:00Z"), depAdded: 25, depRemoved: 25, resolvedAdded: 25, resolvedRemoved: 0 }];
  const one = claim => app(`[FACT] ${claim}`, facts).check;
  for (const right of ["`a1b2c3d` changed +25/-0 file dependencies.", "`a1b2c3d` changed +25/-25 dependencies (raw imports).", "`a1b2c3d` (2019-01-11) added 25 file dependencies.", "`a1b2c3d` ngày 12/01/2019 thêm 25 phụ thuộc.", "`a1b2c3d`: +25/-0."])
    assert.deepEqual([one(right).mismatched, one(right).labels.FACT], [0, 1], right);
  for (const wrong of ["`a1b2c3d` changed +6/-1 file dependencies.", "`a1b2c3d` \"Cache\": +2/-0 (it changed no file count)", "`a1b2c3d` (2021-09-06) added the cache.", "`a1b2c3d` added 12 file dependencies.", "`a1b2c3d` xóa 3 phụ thuộc.",
    // Nothing in the record of the commit shows these, right or not.
    "`a1b2c3d`: +25/-0 (the cache).", "`a1b2c3d` changed +120/-30 lines.", "`a1b2c3d` changed 7 files.", "`a1b2c3d`: Web -> Core +3/-1 dependencies."])
    assert.deepEqual([one(wrong).mismatched, one(wrong).labels.FACT], [1, 0], wrong);
  const listed = app("Commit `a1b2c3d`:\n- [FACT] +9/-9 file dependencies.", facts).check;
  assert.deepEqual([listed.mismatched, listed.inherited], [1, 0], "an item that borrows the commit is compared with it");
});

test("Mentor labels: what has no label is counted, and a label with its reason in the bracket is a label", () => {
  const { text, check } = app("The project moved to Koa early on. It has many parts.\n# A heading of some words\nThese changed it:\n- [FACT: see `a1b2c3d`] The cache came.");
  assert.equal(check.unlabelled, 2);
  assert.equal(check.labels.FACT, 1);
  assert.match(text, /\[FACT\] \(see `a1b2c3d`\)/);
  const bad = app("- [FACT - from the data] The cache came.");
  assert.match(bad.text, /\[INFERENCE\] \(from the data\)/);
  assert.deepEqual(bad.check.modelLabels, { FACT: 1, INFERENCE: 0, UNKNOWN: 0 }, "what the model wrote is kept apart");
});
