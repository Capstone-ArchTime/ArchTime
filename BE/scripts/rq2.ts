/**
 * RQ2: the AI mentor under three conditions (C0 no data, C1 data without labels or citation check, C2 the ArchTime
 * mentor), blind annotation and metrics. Reads the database; writes only files under the output folder.
 * Protocol: docs/rq2-protocol.md. Questions: docs/rq2/questions.json.
 *
 *   npm run rq2 -- list                                         workspaces with mined snapshots (id, name, snapshots)
 *   npm run rq2 -- run --project <id> --repo <react-router|docusaurus|actual> [--questions Q1,Q2] [--conditions C0,C1,C2]
 *                      [--runs 3] [--model <registry id>] [--force]   asks the model each question --runs times per condition
 *                                                                     (default 3); an answer already saved is not asked again
 *   npm run rq2 -- preflight --project <id> --repo <name> [--runs 3] [--model <id>] [--approve-protocol <version>]
 *                                                                checks everything a run needs without asking a model:
 *                                                                approved protocol, model configured, questions, project
 *                                                                data, consistency of the answers already saved. `run`
 *                                                                does the same first and stops on any error, so a run
 *                                                                needs --approve-protocol <RQ2_PROTOCOL_VERSION>
 *   npm run rq2 -- sheet [--seed <text>]                         blind sheets for the annotators + the keys
 *   npm run rq2 -- score --a <name> --b <name>                   agreement, adjudication list, report.md, metrics.csv
 *                                                                (rates with 95% CI and C0-C1, C1-C2 differences, Holm)
 *                                                                Stops without a report while a row is missing, doubled or
 *                                                                unknown, a verdict, refusal or coverage is empty or cannot
 *                                                                be read (sheets/incomplete.csv), or a claim is pending
 *   any command: --out <dir>                                     output folder (default rq2-results)
 *
 * Output in <out>: answers/<repo>.<question>.<condition>.json (run 1) and <repo>.<question>.<condition>.r<n>.json (runs
 * 2 and later), each with its answer id, model, prompt version, context fingerprint, questions version, raw and checked
 * text, citations, token usage and time; contexts/<repo>.<sha>.txt (the project data C1 and C2 received, saved once);
 * errors/<answer id>.<time>.json (failed requests: kept, never scored, asked again on the next run);
 * answers/superseded/ (an answer replaced with --force is moved here, never deleted); run-log.jsonl (one line per
 * request); sheets/claims.csv and sheets/answers.csv (templates:
 * each annotator copies them to claims.<name>.csv / answers.<name>.csv and fills verdict, refusal, coverage);
 * keys/*.json (which condition each row came from: never show to annotators); sheets/claims.adjudicate.csv (claims the
 * two annotators disagree on; fill the verdict together and save as claims.adjudicated.csv); report.md, metrics.csv.
 */
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { connectDb } from "../src/config/db.js";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.js";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.js";
import { EvidenceModel } from "../src/infrastructure/database/models/EvidenceModel.js";
import { answerSlots, contextStatsOf, minedCommitFilter, preflightProblems, questionsOf, RQ2_CONTEXT_VERSION } from "../src/domain/evaluation/rq2Preflight.js";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.js";
import { mentorProjectData, SYSTEM_PROMPT } from "../src/application/use-cases/llm/ProjectChatUseCase.js";
import { mentorData } from "../src/infrastructure/services/projectChatSources.js";
import { citedHashes, minedCommitMatcher } from "../src/domain/mentor/claimLabels.js";
import { contributorsInOrder } from "../src/domain/mentor/contributors.js";
import {
  agreementOf, pendingClaims, sheetProblems, answerFileName, answerIdOf, buildSheets, comparisonsOf, CONDITIONS, finalVerdicts, fingerprint, messagesFor, metricsOf, mixedRuns, parseCsv,
  postProcess, promptVersionOf, renderReport, RQ2_CITATION_RULE, toCsv,
  type AnswerKey, type ClaimKey, type Condition, type FailedAnswer, type Question, type RecordedAnswer,
} from "../src/domain/evaluation/rq2.js";

const QUESTIONS_FILE = path.resolve(import.meta.dirname, "../../docs/rq2/questions.json");

interface Args { command: string; out: string; project?: string; repo?: string; questions?: string[]; conditions: Condition[]; runs: number; model?: string; force: boolean; seed: string; a?: string; b?: string; approveProtocol?: string }

function args(argv: string[]): Args {
  const [command = "", ...rest] = argv;
  const a: Args = { command, out: "rq2-results", conditions: [...CONDITIONS], runs: 3, force: false, seed: "archtime-rq2" };
  for (let i = 0; i < rest.length; i++) {
    const next = () => { if (!rest[i + 1]) throw new Error(`${rest[i]} needs a value`); return rest[++i]; };
    switch (rest[i]) {
      case "--out": a.out = next(); break;
      case "--project": a.project = next(); break;
      case "--repo": a.repo = next().toLowerCase(); break;
      case "--questions": a.questions = next().split(",").map(s => s.trim().toUpperCase()).filter(Boolean); break;
      case "--conditions": {
        const list = next().split(",").map(s => s.trim().toUpperCase());
        if (list.some(c => !CONDITIONS.includes(c as Condition))) throw new Error("--conditions takes C0, C1, C2");
        a.conditions = list as Condition[];
        break;
      }
      case "--runs": a.runs = Number(next()); if (!Number.isInteger(a.runs) || a.runs < 1 || a.runs > 10) throw new Error("--runs takes a whole number from 1 to 10"); break;
      case "--model": a.model = next(); break;
      case "--force": a.force = true; break;
      case "--approve-protocol": a.approveProtocol = next(); break;
      case "--seed": a.seed = next(); break;
      case "--a": a.a = slug(next()); break;
      case "--b": a.b = slug(next()); break;
      default: throw new Error(`Unknown argument: ${rest[i]}. See the header of scripts/rq2.ts.`);
    }
  }
  return a;
}

const slug = (s: string) => { const v = s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); if (!v) throw new Error("A name needs letters or digits"); return v; };
const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;
const writeJson = (file: string, value: unknown) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); };
const writeText = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const readCsv = (file: string) => (fs.existsSync(file) ? parseCsv(fs.readFileSync(file, "utf8")) : null);

function questionsVersion(): string {
  return readJson<{ version?: string }>(QUESTIONS_FILE).version ?? "unversioned";
}

function questionsFor(repo: string): Question[] {
  const file = readJson<{ repos: { repo: string; questions: string | Question[] }[]; standard: Question[] }>(QUESTIONS_FILE);
  const entry = file.repos.find(r => r.repo === repo);
  if (!entry) throw new Error(`No questions for "${repo}" in docs/rq2/questions.json (repos: ${file.repos.map(r => r.repo).join(", ")})`);
  const list = entry.questions === "standard" ? file.standard : (entry.questions as Question[]);
  return list.map(q => ({ ...q, text: q.text.replaceAll("{repo}", repo) }));
}

async function list() {
  const projects = await ProjectModel.find({}).select("name repoUrl").lean<{ _id: unknown; name: string; repoUrl: string }[]>();
  for (const p of projects) {
    const n = await SnapshotModel.countDocuments({ projectId: String(p._id) });
    if (n) console.log(`${String(p._id)}  ${n} snapshots  ${p.name}  (${p.repoUrl})`);
  }
}

/** Answers already saved in the output folder, with their file names (none when the folder does not exist yet). */
function existingAnswers(out: string): { file: string; answer: RecordedAnswer }[] {
  const dir = path.join(out, "answers");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().map(f => ({ file: f, answer: readJson<RecordedAnswer>(path.join(dir, f)) }));
}

/**
 * Checks everything a run needs without asking any model (rq2Preflight.ts) and prints the result. Used by the preflight
 * command and at the start of every run, which stops on any error.
 */
async function preflight(a: Args) {
  if (!a.project || !a.repo) throw new Error("preflight and run need --project <id> and --repo <name>");
  const doc = await ProjectModel.findById(a.project).lean<{ _id: unknown; name: string; description?: string; repoUrl: string }>();
  const project = doc ? { id: String(doc._id), name: doc.name, description: doc.description, repoUrl: doc.repoUrl } : null;
  // The protocol's own version of the project data, not the app's default, which has moved on (1.4).
  // People are numbered by their place in it, not named with this server's key: the same history gives the same text, and so the same
  // fingerprint, on every machine (docs/rq2-protocol.md, 1.3.13).
  const people = contributorsInOrder();
  const data = project ? await mentorProjectData(project, mentorData, { version: RQ2_CONTEXT_VERSION, names: people.name }) : null;
  if (data) data.context.text = people.settle(data.context.text);
  let model: { id: string } | { error: string };
  let resolved: Awaited<ReturnType<typeof LlmModelRegistry.resolve>> | null = null;
  try {
    resolved = await LlmModelRegistry.resolve(a.model ?? null);
    model = { id: `${resolved.client.info.provider}/${resolved.client.info.model}` };
  } catch (error) {
    model = { error: error instanceof Error ? error.message : String(error) };
  }
  const existing = existingAnswers(a.out);
  const questionsFile = fs.existsSync(QUESTIONS_FILE) ? readJson<unknown>(QUESTIONS_FILE) : null;
  const problems = preflightProblems({
    repo: a.repo, questionsFile, runs: a.runs, model, mentorPrompt: SYSTEM_PROMPT, approvedProtocol: a.approveProtocol ?? null, existing,
    project: project ? { found: true, snapshots: await SnapshotModel.countDocuments(minedCommitFilter(project.id)), evidences: await EvidenceModel.countDocuments({ projectId: project.id }) } : { found: false, snapshots: 0, evidences: 0 },
    context: data ? { text: data.context.text, sha: fingerprint(data.context.text), version: data.context.version, withheld: data.context.withheld } : null,
  });
  const slots = answerSlots(a.repo, questionsOf(questionsFile, a.repo).map(q => q.id), a.runs, existing.map(e => e.answer));
  console.log(`Preflight ${a.repo}: model ${"id" in model ? model.id : "none"} (credentials are not tested by a call); project data ${data ? `${data.context.text.length} chars, fingerprint ${fingerprint(data.context.text)}` : "none"}; answers ${slots.present} of ${slots.expected} present.`);
  for (const p of problems) console.log(`  ${p.severity.toUpperCase()} [${p.check}] ${p.message}`);
  const errors = problems.filter(p => p.severity === "error").length;
  console.log(errors ? `${errors} error(s): the run must not start.` : "No error: the run may start.");
  return { ok: errors === 0, project, data, resolved };
}

async function run(a: Args) {
  const check = await preflight(a);
  if (!check.ok || !check.project || !check.data || !check.resolved || !a.repo) throw new Error("Preflight failed; nothing was asked. Fix the errors above.");
  const project = check.project;
  const questions = questionsFor(a.repo).filter(q => !a.questions || a.questions.includes(q.id));
  if (!questions.length) throw new Error("No question selected");
  const { context, snapshots, evidences } = check.data;
  const contextStats = contextStatsOf(context.text, snapshots.length, evidences.length);
  // As the mentor in the app: vanished commits (missingSince set) are not valid citations.
  const mined = await SnapshotModel.find(minedCommitFilter(project.id)).select("hash fullHash").lean<{ hash: string; fullHash?: string }[]>();
  const isMined = minedCommitMatcher(mined);
  const model = check.resolved;
  console.log(`Model: ${model.client.info.provider} ${model.client.info.model} (${model.client.info.external ? "external" : "local"}). ${questions.length} questions x ${a.conditions.length} conditions x ${a.runs} runs.`);

  // The project data C1 and C2 receive, saved once per distinct content: an answer names it by fingerprint, so what the
  // model saw can be read back later even if the database has changed since.
  const contextSha256 = fingerprint(context.text);
  const contextFile = path.join(a.out, "contexts", `${a.repo}.${contextSha256}.txt`);
  if (!fs.existsSync(contextFile)) writeText(contextFile, context.text);
  const qVersion = questionsVersion();
  const modelId = `${model.client.info.provider}/${model.client.info.model}`;
  const settings = { maxTokens: 2000, plain: true };
  const log = (entry: Record<string, unknown>) => { fs.mkdirSync(a.out, { recursive: true }); fs.appendFileSync(path.join(a.out, "run-log.jsonl"), JSON.stringify(entry) + "\n"); };
  let failures = 0;

  for (const q of questions) {
    for (const condition of a.conditions) for (let run = 1; run <= a.runs; run++) {
      const slot = { repo: a.repo, questionId: q.id, condition, run };
      const answerId = answerIdOf(slot);
      const file = path.join(a.out, "answers", answerFileName(slot));
      if (fs.existsSync(file) && !a.force) { console.log(`  ${answerId}: already answered, kept (use --force to ask again)`); continue; }
      const promptVersion = promptVersionOf(condition, SYSTEM_PROMPT);
      const ctx = condition === "C0" ? null : contextSha256;
      const usage = { inputTokens: 0, outputTokens: 0 };
      let seen = false;
      const askedAt = new Date().toISOString();
      const started = performance.now();
      let raw: string;
      try {
        raw = await model.client.complete(
          messagesFor(condition, { project, context: context.text, question: q.text, mentorPrompt: SYSTEM_PROMPT }),
          { ...settings, onUsage: u => { seen = true; usage.inputTokens += u.inputTokens; usage.outputTokens += u.outputTokens; } },
        );
      } catch (error) {
        // A failed request is recorded and skipped, never stored as an answer: the next run asks it again.
        failures++;
        const failed: FailedAnswer = {
          answerId, repo: a.repo, questionId: q.id, condition, run, model: modelId, promptVersion, contextSha256: ctx, status: "error",
          error: { name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : String(error) },
          askedAt, latencyMs: Math.round(performance.now() - started),
        };
        writeJson(path.join(a.out, "errors", `${answerId}.${askedAt.replace(/[:.]/g, "-")}.json`), failed);
        log({ answerId, status: "error", askedAt, model: modelId, error: failed.error.message });
        console.log(`  ${answerId}: FAILED (${failed.error.message}); recorded in errors/, will be asked again on the next run`);
        continue;
      }
      const { text, check } = postProcess(condition, raw, isMined);
      const answer: RecordedAnswer = {
        answerId, repo: a.repo, questionId: q.id, question: q.text, answerable: q.answerable, expected: q.expected, condition, run,
        model: modelId, modelInfo: { ...model.client.info }, promptVersion, contextSha256: ctx, ...(ctx ? { contextStats, contextVersion: context.version, contextWithheld: context.withheld } : {}), questionsVersion: qVersion, settings,
        text, raw: raw.trim(), check, validCitations: citedHashes(text, RQ2_CITATION_RULE).filter(isMined), usage: seen ? usage : null,
        latencyMs: Math.round(performance.now() - started), askedAt, status: "ok",
      };
      if (fs.existsSync(file)) {
        // --force never destroys an earlier answer: it is moved aside with the time it was replaced.
        const superseded = path.join(a.out, "answers", "superseded", `${path.basename(file, ".json")}.${askedAt.replace(/[:.]/g, "-")}.json`);
        fs.mkdirSync(path.dirname(superseded), { recursive: true });
        fs.renameSync(file, superseded);
      }
      writeJson(file, answer);
      log({ answerId, status: "ok", askedAt, model: modelId, promptVersion, contextSha256: ctx, usage: answer.usage, latencyMs: answer.latencyMs });
      console.log(`  ${answerId}: ${text.length} chars, ${answer.validCitations.length} valid citations${check ? `, ${check.downgraded} FACT downgraded, ${check.removedCitations.length} citations removed` : ""}`);
    }
  }
  if (failures) {
    console.log(`${failures} request(s) failed; see ${path.join(a.out, "errors")}. Run the same command again to ask only the missing answers.`);
    process.exitCode = 1;
  }
}

function loadAnswers(out: string): RecordedAnswer[] {
  const dir = path.join(out, "answers");
  if (!fs.existsSync(dir)) throw new Error(`No answers in ${dir}: run first`);
  return fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().map(f => readJson<RecordedAnswer>(path.join(dir, f)));
}

function sheet(a: Args) {
  const answers = loadAnswers(a.out);
  const s = buildSheets(answers, a.seed);
  writeText(path.join(a.out, "sheets", "claims.csv"), toCsv(s.claimSheet, ["claim_id", "repo", "question", "claim", "citations", "verdict", "note"]));
  writeText(path.join(a.out, "sheets", "answers.csv"), toCsv(s.answerSheet, ["answer_id", "repo", "question", "answerable", "expected", "answer", "refusal", "coverage", "note"]));
  writeJson(path.join(a.out, "keys", "claims.json"), s.claimKey);
  writeJson(path.join(a.out, "keys", "answers.json"), s.answerKey);
  console.log(`${answers.length} answers -> ${s.claimSheet.length} claims. Each annotator copies sheets/claims.csv and sheets/answers.csv to claims.<name>.csv / answers.<name>.csv.`);
}

function score(a: Args) {
  if (!a.a || !a.b) throw new Error("score needs --a <name> --b <name>");
  const dir = path.join(a.out, "sheets");
  const need = (name: string) => { const rows = readCsv(path.join(dir, name)); if (!rows) throw new Error(`Missing ${path.join(dir, name)}`); return rows; };
  const claimsA = need(`claims.${a.a}.csv`), claimsB = need(`claims.${a.b}.csv`);
  const answersA = need(`answers.${a.a}.csv`), answersB = need(`answers.${a.b}.csv`);
  const adjudicated = readCsv(path.join(dir, "claims.adjudicated.csv")) ?? [];
  const claimKey = readJson<ClaimKey[]>(path.join(a.out, "keys", "claims.json"));
  const answerKey = readJson<AnswerKey[]>(path.join(a.out, "keys", "answers.json"));

  // No rate is given for a part of the claims: the first scoring reported 2 of 4 claims with "pending: 0".
  const problems = sheetProblems({
    claimKey, answerKey, adjudicated,
    claims: [{ name: `claims.${a.a}.csv`, rows: claimsA }, { name: `claims.${a.b}.csv`, rows: claimsB }],
    answers: [{ name: `answers.${a.a}.csv`, rows: answersA }, { name: `answers.${a.b}.csv`, rows: answersB }],
  });
  const incomplete = path.join(dir, "incomplete.csv");
  const stop = (why: string): never => { throw new Error(`${why} No report was written${fs.existsSync(path.join(a.out, "report.md")) ? "; report.md in this folder is from an earlier scoring" : ""}.`); };
  if (problems.length) {
    writeText(incomplete, toCsv(problems, ["sheet", "id", "problem"]));
    for (const p of problems.slice(0, 20)) console.error(`  ${p.sheet} ${p.id}: ${p.problem}`);
    stop(`${problems.length} problem(s) in the sheets, all listed in ${incomplete}.`);
  }
  fs.rmSync(incomplete, { force: true });

  const agreement = agreementOf(claimsA, claimsB, answersA, answersB);
  const verdicts = finalVerdicts(claimsA, claimsB, adjudicated);
  const pending = pendingClaims(claimKey, verdicts);
  if (pending.length) {
    const byId = new Map(claimsA.map(r => [r.claim_id, r]));
    const bById = new Map(claimsB.map(r => [r.claim_id, r]));
    writeText(path.join(dir, "claims.adjudicate.csv"), toCsv(pending.map(id => ({
      claim_id: id, claim: byId.get(id)?.claim ?? "", citations: byId.get(id)?.citations ?? "", [`verdict_${a.a}`]: byId.get(id)?.verdict ?? "", [`verdict_${a.b}`]: bById.get(id)?.verdict ?? "", verdict: "",
    })), ["claim_id", "claim", "citations", `verdict_${a.a}`, `verdict_${a.b}`, "verdict"]));
    stop(`${pending.length} claims need adjudication: fill sheets/claims.adjudicate.csv and save it as claims.adjudicated.csv, then score again.`);
  }
  const metrics = metricsOf({ claimKey, verdicts, answerKey, answerSheets: [answersA, answersB] });
  const comparisons = comparisonsOf({ claimKey, verdicts });
  const answers = loadAnswers(a.out);
  const report = renderReport({ metrics, agreement, pending: pending.length, models: [...new Set(answers.map(x => x.model))], repos: [...new Set(answers.map(x => x.repo))], comparisons, warnings: mixedRuns(answers) });
  writeText(path.join(a.out, "comparisons.csv"), toCsv(comparisons.map(c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v === null ? "" : String(v)]))) as Record<string, string>[],
    Object.keys(comparisons[0]) as string[]));
  writeText(path.join(a.out, "report.md"), report);
  writeText(path.join(a.out, "metrics.csv"), toCsv(metrics.map(m => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === null ? "" : String(v)]))) as Record<string, string>[],
    Object.keys(metrics[0]) as string[]));
  console.log(report);
}

async function main() {
  const a = args(process.argv.slice(2));
  if (a.command === "sheet") return sheet(a);
  if (a.command === "score") return score(a);
  if (a.command !== "list" && a.command !== "run" && a.command !== "preflight") throw new Error("Commands: list, preflight, run, sheet, score. See the header of scripts/rq2.ts.");
  await connectDb();
  try {
    if (a.command === "list") await list();
    else if (a.command === "run") await run(a);
    else if (!(await preflight(a)).ok) process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
