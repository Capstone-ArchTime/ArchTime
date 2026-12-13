#!/usr/bin/env node
// E0-F2 (design 19): writes the research freeze manifest, a SHA-256 record of what the frozen research method
// (ARCHTIME_METHOD=v1, tag eval-frozen-v1) and its results consist of, so anyone can check later that nothing changed.
//
//   node scripts/research/freeze-manifest.mjs [--tag eval-frozen-v1] [--out docs/research-freeze-manifest.md] [--check]
//
// Repository files are hashed as they are AT THE TAG (git cat-file), not as they are in the working tree. Folders outside
// the repository (dataset, labels, result backups, the paper) are hashed from disk: each one gets an aggregate SHA-256
// over the sorted list "relative-path NUL sha256 LF" of its files; small folders also list every file. Version-control
// folders (.git) and OS clutter are skipped, so a fetch or a thumbnail cache does not change a hash.
// --check recomputes everything and exits 1 when the result differs from the manifest on disk (the date line excepted)
// or when a required folder is missing. Without --check a missing required folder also stops the script (exit 1):
// a manifest is never written without an artifact it must cover (review C-13).
// Every list is sorted by UTF-16 code units (plain < comparison), never by locale, so the hashes are the same on every
// machine (review C-11).
// Reads files only; never writes outside --out.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const capstone = path.resolve(repo, "..", "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const tag = arg("--tag", "eval-frozen-v1");
const out = path.resolve(repo, arg("--out", "docs/research-freeze-manifest.md"));
const check = process.argv.includes("--check");

/** Repository paths (git pathspecs) that make up the frozen method, its protocols and its recorded results. */
const REPO_PATHS = [
  "BE/src/domain/evaluation",
  "BE/src/domain/architecture",
  "BE/src/domain/mining",
  "docs/rq1-protocol.md",
  "docs/rq2-protocol.md",
  "docs/rq2",
  "docs/evaluation-protocol.md",
  "docs/extractor-evaluation-report.md",
  "docs/methodology-decision.md",
  "docs/repo-selection.md",
  "docs/research-audit-report.md",
  "docs/research-completion-report.md",
  "docs/research-replication-guide.md",
  "docs/rq1-labelling-guide.md",
  "docs/thesis-evaluation-content.md",
  "docs/architecture-reference-evaluation.md",
];

/** Folders outside the repository, relative to the capstone folder; `list` = also list each file (small folders only). */
const EXTERNAL = [
  { path: "Dataset", what: "Bộ dữ liệu 20 repository", list: true },
  { path: "my-rq1-labels", what: "Nhãn RQ1", list: true },
  { path: "my-rq1-labels-devset", what: "Nhãn RQ1 (dev set)", list: true },
  { path: "truong-rq1-labels", what: "Nhãn RQ1 (người gán thứ hai)", list: true },
  { path: "research-backups/extractor-agreement", what: "Đối chiếu extractor" },
  { path: "research-backups/extractor-final", what: "Kết quả extractor (bản cuối)" },
  { path: "research-backups/extractor-results-2026-11-28", what: "Kết quả extractor 28/11" },
  { path: "research-backups/reference-agreement", what: "Đối chiếu kiến trúc tham chiếu" },
  { path: "research-backups/replication-package", what: "Gói tái lập" },
  { path: "research-backups/rq2-annotation", what: "Gán nhãn RQ2" },
  { path: "research-backups/rq2-final-2026-11-28", what: "Kết quả RQ2 28/11" },
  { path: "research-backups/rq2-repos", what: "Bản clone repository dùng cho RQ2 (bỏ .git)" },
  { path: "Document/Paper", what: "Paper (bản ngoài repo, RI-04)" },
];

/** Locale-independent order: compares UTF-16 code units, the same on every machine and in every language setting. */
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const SKIP_NAMES = new Set([".git", ".DS_Store", "Thumbs.db", "desktop.ini", "node_modules"]);
const LIST_LIMIT = 60;

const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "buffer", maxBuffer: 1 << 30 });
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file).on("data", (c) => hash.update(c)).on("error", reject).on("end", () => resolve(hash.digest("hex")));
  });
}

function walk(dir, base = dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, files);
    else if (entry.isFile()) files.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return files.sort(byCodeUnit);
}

async function hashFolder(dir) {
  const files = walk(dir);
  const rows = [];
  let bytes = 0;
  for (const rel of files) {
    const full = path.join(dir, rel);
    bytes += statSync(full).size;
    rows.push({ rel, sha: await sha256File(full) });
  }
  const aggregate = sha256(rows.map((r) => `${r.rel}\0${r.sha}\n`).join(""));
  return { files: rows, bytes, aggregate };
}

function repoFiles() {
  const commit = git("rev-list", "-n", "1", tag).toString().trim();
  const listing = git("ls-tree", "-r", "-z", tag, "--", ...REPO_PATHS).toString().split("\0").filter(Boolean);
  const rows = listing.map((line) => {
    const [meta, file] = line.split("\t");
    const blob = meta.split(" ")[2];
    return { file, blob, sha: sha256(git("cat-file", "blob", blob)) };
  }).sort((a, b) => byCodeUnit(a.file, b.file));
  return { commit, rows, aggregate: sha256(rows.map((r) => `${r.file}\0${r.sha}\n`).join("")) };
}

const human = (n) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(2)} GiB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MiB` : `${(n / 1024).toFixed(1)} KiB`);

/** Required folders that were not found; every folder in EXTERNAL is required. */
const missing = [];

async function build() {
  const frozen = repoFiles();
  const lines = [
    "# Research freeze manifest (E0-F2)",
    "",
    "> Sinh tự động bởi `node scripts/research/freeze-manifest.mjs`; **không sửa tay**. Kiểm tra lại: thêm `--check`.",
    `> Ngày tạo: ${new Date().toISOString().slice(0, 10)}`,
    "",
    `Phương pháp nghiên cứu đóng băng: \`ARCHTIME_METHOD=v1\`, tag \`${tag}\` → commit \`${frozen.commit}\`.`,
    "File trong repo được băm **tại tag** (không phải working tree). Thư mục ngoài repo được băm từ đĩa, đường dẫn tính từ thư mục Capstone;",
    "hash tổng hợp = SHA-256 của danh sách `đường-dẫn NUL sha256 LF`, sắp xếp theo mã UTF-16 (không theo locale); bỏ qua `.git`, `node_modules` và file rác của hệ điều hành.",
    "Thư mục lớn chỉ ghi hash tổng hợp (không liệt kê tên file, để không đưa nội dung ngoài repo vào repo).",
    "",
    "## 1. File trong repository tại tag",
    "",
    `Hash tổng hợp (${frozen.rows.length} file): \`${frozen.aggregate}\``,
    "",
    "| File | Git blob | SHA-256 |",
    "|---|---|---|",
    ...frozen.rows.map((r) => `| \`${r.file}\` | \`${r.blob.slice(0, 12)}\` | \`${r.sha}\` |`),
    "",
    "## 2. Dữ liệu và kết quả ngoài repository",
    "",
    "| Thư mục | Nội dung | Số file | Dung lượng | Hash tổng hợp |",
    "|---|---|---|---|---|",
  ];
  const listed = [];
  for (const ext of EXTERNAL) {
    const dir = path.join(capstone, ext.path);
    if (!existsSync(dir)) {
      missing.push(ext.path);
      lines.push(`| \`${ext.path}\` | ${ext.what} | — | — | **không tìm thấy** |`);
      continue;
    }
    process.stderr.write(`hashing ${ext.path} ...\n`);
    const h = await hashFolder(dir);
    lines.push(`| \`${ext.path}\` | ${ext.what} | ${h.files.length} | ${human(h.bytes)} | \`${h.aggregate}\` |`);
    if (ext.list && h.files.length <= LIST_LIMIT) listed.push({ ext, h });
  }
  for (const { ext, h } of listed) {
    lines.push("", `### ${ext.path}`, "", "| File | SHA-256 |", "|---|---|", ...h.files.map((f) => `| \`${f.rel}\` | \`${f.sha}\` |`));
  }
  lines.push("", "## 3. Chưa có trong manifest này", "",
    "- F3 (so `graphHash` của extractor ở `0c5e1f8` và ở `origin/Develop` trên 7 repo) chưa chạy; kết quả sẽ được thêm khi có.",
    "- Tag chưa được đẩy lên remote (chờ PO cho phép).", "");
  return lines.join("\n");
}

const content = await build();
if (missing.length) {
  console.error(`Required research folders not found: ${missing.join(", ")}. No manifest is written or confirmed without them.`);
  process.exit(1);
}
if (check) {
  const strip = (s) => s.replace(/^> Ngày tạo: .*$/m, "");
  if (!existsSync(out) || strip(readFileSync(out, "utf8")) !== strip(content)) {
    console.error(`Manifest differs from ${path.relative(repo, out)}: something frozen has changed (or the manifest is missing).`);
    process.exit(1);
  }
  console.log("Manifest matches: nothing frozen has changed.");
} else {
  writeFileSync(out, content);
  console.log(`Wrote ${path.relative(repo, out)}`);
}
