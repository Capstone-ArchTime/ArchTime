// Reads a repository's files at one commit straight from git objects (ls-tree, cat-file --batch): the working tree is
// never checked out or touched, so a mining job using the same clone is not disturbed and no file of another commit is
// mixed in. Environment files and files that look like keys or credentials are never listed, so never read.
import "../../config/processGuards.js";
import { spawn } from "node:child_process";

// Same rule as MiningService: git variables and programs git could run are not passed on from the server's environment.
const GIT_GUARDED_ENV = /^(git_.*|editor|visual|pager|prefix|ssh_askpass)$/i;
const gitEnv = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !GIT_GUARDED_ENV.test(k))) as Record<string, string>,
  GIT_TERMINAL_PROMPT: "0",
});

/** Folders whose files are never read: dependencies, build output, caches and the repository's own metadata. */
const SKIPPED_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".nuxt", ".turbo", ".cache", "vendor", "bower_components", ".yarn", "target", ".venv", ".svelte-kit", ".output", "storybook-static"]);
/** Files that may hold secrets: never listed, never read, never shown. */
const SECRET_FILE = /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|pfx|keystore|jks|crt|cer)|id_(rsa|dsa|ecdsa|ed25519)[^/]*|token\.json|credentials?[^/]*\.json|service[-_]?account[^/]*\.json|[^/]*secrets?[^/]*\.(json|ya?ml|txt)|\.npmrc|\.netrc|\.pypirc|\.htpasswd)$/i;

export const isSkippedPath = (path: string) => path.split("/").some(part => SKIPPED_DIRS.has(part)) || SECRET_FILE.test(path);

function run(dir: string, args: string[], input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd: dir, env: gitEnv(), windowsHide: true });
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => { err += b.toString(); });
    child.on("error", reject);
    child.on("close", code => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`git ${args[0]} failed (${code}): ${err.trim().slice(0, 200)}`))));
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
  });
}

/** The full hash of `rev` when it names exactly one commit in the clone, else null (missing, or an ambiguous short hash). */
export async function resolveCommit(dir: string, rev: string): Promise<string | null> {
  if (!/^[0-9a-f]{4,40}$/i.test(rev)) return null;
  try {
    const out = (await run(dir, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`])).toString().trim();
    return /^[0-9a-f]{40}$/.test(out) ? out : null;
  } catch {
    return null;
  }
}

export interface TreeEntry { path: string; size: number }

/** Regular files of the commit's tree (no submodules, no symbolic links), skipped folders and secret files left out. */
export async function listTree(dir: string, commit: string): Promise<TreeEntry[]> {
  const out = (await run(dir, ["ls-tree", "-r", "-l", "-z", "--full-tree", commit])).toString("utf8");
  const entries: TreeEntry[] = [];
  for (const record of out.split("\0")) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    const [mode, type, , size] = record.slice(0, tab).split(/\s+/);
    const path = record.slice(tab + 1);
    if (type !== "blob" || mode === "120000" || path.includes("\n") || isSkippedPath(path)) continue;
    entries.push({ path, size: Number(size) || 0 });
  }
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The text of each path at `commit` (UTF-8), read in one cat-file process. Paths that are missing are left out. */
export async function readBlobs(dir: string, commit: string, paths: string[]): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (let start = 0; start < paths.length; start += 2000) {
    const chunk = paths.slice(start, start + 2000);
    const out = await run(dir, ["cat-file", "--batch"], chunk.map(p => `${commit}:${p}\n`).join(""));
    let at = 0;
    for (const path of chunk) {
      const nl = out.indexOf(0x0a, at);
      if (nl < 0) break;
      const header = out.subarray(at, nl).toString("utf8");
      at = nl + 1;
      const m = header.match(/^[0-9a-f]+ (\w+) (\d+)$/);
      if (!m) continue; // "<rev> missing"
      const size = Number(m[2]);
      if (m[1] === "blob") texts.set(path, out.subarray(at, at + size).toString("utf8"));
      at += size + 1;
    }
  }
  return texts;
}
