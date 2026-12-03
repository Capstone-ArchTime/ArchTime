/**
 * T33: accuracy of the dependency extractor against people's labels. Reads checkouts and JSON files; writes only files.
 *
 *   npm run extractor-eval -- sample --checkout <dir> --repo <name> [--n 40] [--seed 1] [--out <file.json>]
 *       Draws a reproducible sample of source files from the checkout (at its current commit) and writes an empty
 *       labelling sheet: every file is null until a person lists its dependencies (rules inside the sheet).
 *       [--exclude <earlier-sheet.json> ...] (repeatable) removes the files an earlier sheet sampled from the pool, so a
 *       held-out sample shares no file with the development sample. [--sheet-version 2] asks for the import specifier
 *       of every edge and has an `unresolved` section (Phase 1, docs/phase1-extractor-protocol.md).
 *
 *   npm run extractor-eval -- score --truth <file.json> --checkout <dir> [--truth ... --checkout ...] [--out <dir>]
 *                               [--syntax es-import|all-static|both]
 *       Runs the extractor on each checkout, which must be at the commit the sheet was labelled at, and writes
 *       report.md (TP/FP/FN, precision, recall, F1 per repository, micro and macro), edges.csv, results.json and
 *       summary.csv. --syntax es-import (default) is the extractor mining uses (the frozen test-set method);
 *       all-static adds export-from, require() and literal import(); both writes one sub-folder per profile.
 *
 *   npm run extractor-eval -- agree --a <labeller-A.json> --b <labeller-B.json> [--out <file.json>]
 *       Jaccard agreement of two labellers' sheets before reconciliation, and the files they disagree on.
 *
 *   npm run extractor-eval -- validate --truth <file.json> --checkout <dir>
 *       Checks that a sheet is complete and consistent with the checkout before it is scored (exit 1 on an error).
 *
 * Protocol and threats: docs/evaluation-protocol.md, section "Extractor accuracy".
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { extractDependencies, type ModuleSyntax } from "../src/infrastructure/services/DependencyExtractor.js";
import { fileDependencies, isAnalyzable } from "../src/domain/architecture/buildView.js";
import {
  compareEdges, coverage, edgeClass, labelAgreement, labelSheet, labelledFiles, parseGroundTruth, prf, recallByClass, renderReport, resultsJson,
  sampledFilesOf, sampleFiles, summarize, validateSheet, type Comparison, type RepoScore,
} from "../src/domain/evaluation/extractor.js";
import { toCsv } from "../src/domain/evaluation/rq1.js";

const SOURCE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/i;
const toPosix = (p: string) => p.replace(/\\/g, "/");
const pctOf = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);

function headOf(dir: string): string {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim().toLowerCase();
  } catch {
    throw new Error(`${dir} is not a git checkout.`);
  }
}

function options(argv: string[]) {
  const values: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (!name.startsWith("--") || argv[i + 1] === undefined) throw new Error(`Unexpected argument: ${name}`);
    (values[name.slice(2)] ??= []).push(argv[++i]);
  }
  return values;
}

function sample(argv: string[]) {
  const o = options(argv);
  const checkout = o.checkout?.[0];
  const repo = o.repo?.[0];
  if (!checkout || !repo) throw new Error("sample needs --checkout <dir> and --repo <name>.");
  const n = Number(o.n?.[0] ?? 40);
  const seed = Number(o.seed?.[0] ?? 1);
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(seed)) throw new Error("--n and --seed must be whole numbers.");
  const commit = headOf(checkout);
  // The pool is what the extractor itself considers analyzable source, plus the JS/TS file kinds it may miss
  // (.mjs, .cjs, ...), so a gap in what it reads shows up as missed dependencies instead of being sampled away.
  const { files: analyzable } = fileDependencies(extractDependencies(checkout));
  const listed = execFileSync("git", ["-C", checkout, "ls-files"], { encoding: "utf8" }).split("\n").filter(f => SOURCE.test(f));
  const version = Number(o["sheet-version"]?.[0] ?? 1);
  if (version !== 1 && version !== 2) throw new Error("--sheet-version takes 1 or 2.");
  const excludedSheets = o.exclude ?? [];
  const excluded = new Set<string>();
  for (const sheet of excludedSheets) {
    const raw = JSON.parse(fs.readFileSync(sheet, "utf8"));
    if (raw.repo !== repo) throw new Error(`${sheet} is a sheet of ${raw.repo}, not ${repo}.`);
    for (const f of sampledFilesOf(raw)) excluded.add(f);
  }
  const full = [...new Set([...analyzable, ...listed.filter(isAnalyzable)].map(toPosix))];
  const pool = full.filter(f => !excluded.has(f));
  const files = sampleFiles(pool, n, seed);
  const out = o.out?.[0] ?? path.join("eval", "extractor", `${repo.replace(/[^a-z0-9._-]+/gi, "-")}.json`);
  if (fs.existsSync(out)) throw new Error(`${out} exists; it may hold labels. Choose another --out or move it first.`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const record = {
    n, seed, pool: pool.length,
    ...(excludedSheets.length ? { excludedSheets: excludedSheets.map(toPosix), excludedFiles: full.length - pool.length } : {}),
  };
  fs.writeFileSync(out, `${JSON.stringify({ ...labelSheet(repo, commit, files, version as 1 | 2), sample: record }, null, 2)}\n`);
  console.log(`Wrote ${out}: ${files.length} of ${pool.length} source files at ${commit.slice(0, 7)} (seed ${seed}${excludedSheets.length ? `, ${full.length - pool.length} excluded` : ""}). Fill in each file's dependencies.`);
}

function backendCommit(): string | null {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; }
}

const PROFILES: ModuleSyntax[] = ["es-import", "all-static"];

function score(argv: string[]) {
  const o = options(argv);
  const truths = o.truth ?? [];
  const checkouts = o.checkout ?? [];
  if (!truths.length || truths.length !== checkouts.length) throw new Error("score needs one --checkout for each --truth, in the same order.");
  const out = o.out?.[0] ?? "extractor-results";
  const syntax = o.syntax?.[0] ?? "es-import";
  if (syntax !== "both" && !PROFILES.includes(syntax as ModuleSyntax)) throw new Error("--syntax takes es-import, all-static or both.");
  const profiles = syntax === "both" ? PROFILES : [syntax as ModuleSyntax];

  const loaded = truths.map((file, i) => {
    const truth = parseGroundTruth(JSON.parse(fs.readFileSync(file, "utf8")), file);
    const checkout = checkouts[i];
    const head = headOf(checkout);
    if (!head.startsWith(truth.commit) && !truth.commit.startsWith(head)) {
      throw new Error(`${checkout} is at ${head.slice(0, 7)}, but ${file} was labelled at ${truth.commit.slice(0, 7)}. Check that commit out first.`);
    }
    for (const f of labelledFiles(truth)) {
      for (const p of [f, ...(truth.files[f] ?? [])]) {
        if (!fs.existsSync(path.join(checkout, p))) console.warn(`${file}: ${p} does not exist in the checkout; check the label.`);
      }
    }
    return { truth, checkout };
  });

  for (const moduleSyntax of profiles) {
    const dir = profiles.length > 1 ? path.join(out, moduleSyntax) : out;
    const rows: RepoScore[] = [];
    const details: { repo: string; comparison: Comparison }[] = [];
    const csv: { repo: string; source: string; target: string; verdict: string; kind: string }[] = [];
    const byRepository: { repo: string; coverage: ReturnType<typeof coverage>; recallByClass: ReturnType<typeof recallByClass>; unresolvedByLabeller: number }[] = [];
    for (const { truth, checkout } of loaded) {
      const { edges, files: analysed } = fileDependencies(extractDependencies(checkout, { moduleSyntax }));
      const comparison = compareEdges(edges, truth);
      rows.push({ repo: truth.repo, commit: truth.commit, files: labelledFiles(truth).length, pending: comparison.pending.length, score: prf(comparison.tp.length, comparison.fp.length, comparison.fn.length) });
      details.push({ repo: truth.repo, comparison });
      byRepository.push({
        repo: truth.repo,
        coverage: coverage(new Set([...analysed].map(toPosix)), truth),
        recallByClass: recallByClass(comparison, truth),
        unresolvedByLabeller: Object.values(truth.unresolved).reduce((s, l) => s + l.length, 0),
      });
      for (const [verdict, list] of [["TP", comparison.tp], ["FP", comparison.fp], ["FN", comparison.fn]] as const) {
        for (const e of list) {
          csv.push({ repo: truth.repo, source: e.source, target: e.target, verdict, kind: verdict === "FP" ? "" : edgeClass(truth.specifiers[e.source]?.[e.target]) });
        }
      }
    }
    const kindTable = [
      "", "## Coverage and recall by import kind", "",
      "Coverage: labelled files the extractor analysed at all. Recall by kind needs sheet format 2 (an import specifier per edge);",
      "`unknown` counts edges labelled without a specifier (format-1 sheets). Precision is not split: predicted edges carry no specifier.", "",
      "| Repository | Coverage | Relative recall | Alias recall | Unknown kind | Unresolved by labeller |",
      "|---|---:|---:|---:|---:|---:|",
      ...byRepository.map(p => {
        const c = p.recallByClass;
        const cell = (k: keyof typeof c) => `${pctOf(c[k].recall)} (${c[k].tp}/${c[k].tp + c[k].fn})`;
        return `| ${p.repo} | ${pctOf(p.coverage.share)} (${p.coverage.analysed}/${p.coverage.files}) | ${cell("relative")} | ${cell("alias")} | ${cell("unknown")} | ${p.unresolvedByLabeller} |`;
      }),
      "",
    ];
    const extractor = `DependencyExtractor (${moduleSyntax}) + fileDependencies`;
    const generatedAt = new Date();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "report.md"), renderReport({ generatedAt, extractor, rows, details }) + kindTable.join("\n"));
    fs.writeFileSync(path.join(dir, "edges.csv"), toCsv(csv));
    fs.writeFileSync(path.join(dir, "results.json"), `${JSON.stringify({ ...resultsJson({ generatedAt, extractor, moduleSyntax, backendCommit: backendCommit(), rows }), byRepository }, null, 2)}\n`);
    const { micro, macro } = summarize(rows);
    const flat = (scope: string, s: { tp?: number; fp?: number; fn?: number; precision: number | null; recall: number | null; f1: number | null }, files = "", pending = "") =>
      ({ scope, files, pending, tp: s.tp ?? "", fp: s.fp ?? "", fn: s.fn ?? "", precision: s.precision ?? "", recall: s.recall ?? "", f1: s.f1 ?? "" });
    fs.writeFileSync(path.join(dir, "summary.csv"), toCsv([
      ...rows.map(r => flat(r.repo, r.score, String(r.files), String(r.pending))),
      flat("micro", micro), flat("macro", macro),
    ]));
    console.log(`Wrote report.md, edges.csv, results.json and summary.csv in ${dir} for ${rows.length} repositor${rows.length === 1 ? "y" : "ies"} (${moduleSyntax}).`);
  }
}

function agree(argv: string[]) {
  const o = options(argv);
  if (!o.a?.[0] || !o.b?.[0]) throw new Error("agree needs --a <labeller-A.json> and --b <labeller-B.json>.");
  const a = parseGroundTruth(JSON.parse(fs.readFileSync(o.a[0], "utf8")), o.a[0]);
  const b = parseGroundTruth(JSON.parse(fs.readFileSync(o.b[0], "utf8")), o.b[0]);
  const result = labelAgreement(a, b);
  const out = o.out?.[0];
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, `${JSON.stringify({ repo: a.repo, commit: a.commit, ...result }, null, 2)}\n`); }
  console.log(`${a.repo}: ${result.files} files labelled by both; edges both ${result.both}, only A ${result.onlyA}, only B ${result.onlyB}; Jaccard ${result.jaccard ?? "n/a"}. ${result.disagreements.length} files to reconcile.${out ? ` Details: ${out}` : ""}`);
}

function validate(argv: string[]) {
  const o = options(argv);
  const file = o.truth?.[0], checkout = o.checkout?.[0];
  if (!file || !checkout) throw new Error("validate needs --truth <file.json> and --checkout <dir>.");
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const truth = parseGroundTruth(raw, file);
  const head = headOf(checkout);
  const problems = validateSheet(truth, p => fs.existsSync(path.join(checkout, p)), raw?.sheetFormat === 2 ? 2 : 1);
  if (!head.startsWith(truth.commit) && !truth.commit.startsWith(head)) problems.unshift({ severity: "error", message: `${checkout} is at ${head.slice(0, 7)}, but the sheet was labelled at ${truth.commit.slice(0, 7)}.` });
  for (const p of problems) console.log(`${p.severity.toUpperCase()}: ${p.message}`);
  const errors = problems.filter(p => p.severity === "error").length;
  console.log(`${file}: ${errors} error(s), ${problems.length - errors} warning(s).`);
  if (errors) process.exitCode = 1;
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "sample") sample(rest);
  else if (command === "score") score(rest);
  else if (command === "agree") agree(rest);
  else if (command === "validate") validate(rest);
  else throw new Error('Use "sample", "score", "agree" or "validate" (see the comment at the top of scripts/extractor-eval.ts).');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
