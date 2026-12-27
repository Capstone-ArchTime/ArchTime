// Which files Git reads as moved between two commits of a workspace's clone, for the matching of components
// (domain/architecture/matching.ts, MatchOptions.moves). Git compares the content of the files, so it also pairs a file
// that got a new name, or one of many `index.ts`, which the search by unique file names cannot.
// Only reads objects the clone has: no fetch, no checkout, no lock, so a mining job using the clone is not disturbed.
import { execFile, type ExecFileException } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { FileMove } from "../../domain/architecture/matching.js";

/**
 * Git compares every vanished file with every new one. 2,000 by 5,000 files took about 2 seconds, so only a step that
 * replaces most of a very large repository reaches this limit. The page waits for the answer and gives up after 15 seconds.
 */
export const RENAMES_TIME_LIMIT_MS = 6_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * Answers of this process. Two commits never change, so neither does their list. A pair that ran out of time (null) is not
 * tried again before `until`: one hopeless pair does not cost its time limit on every page load, and one that was slow only
 * because the computer was busy gets its list later. The oldest goes first.
 */
const known = new Map<string, { moves: FileMove[] | null; until: number }>();
const MAX_KNOWN = 200;
export const RETRY_AFTER_MS = 10 * 60_000;
/** Comparisons Git is working on. Compare asks for components and packages at once, with the same two commits. */
const running = new Map<string, Promise<FileMove[] | null>>();

// Same rule as MiningService: git variables and programs git could run are not passed on from the server's environment.
const GIT_GUARDED_ENV = /^(git_.*|editor|visual|pager|prefix|ssh_askpass)$/i;
const gitEnv = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !GIT_GUARDED_ENV.test(k))),
  GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1",
});

/**
 * Runs Git on the clone. The clone is named with -C and is not the folder Git is started in: Windows looks for a program
 * in that folder first, and mining checks files out there, so a repository with its own `git.exe` would have it run.
 * The time limit is kept here and not by execFile: when that one passes just as Git is done, it drops the output and still
 * reports success, which would read as "no file was moved".
 */
const git = (cloneDir: string, args: string[], timeoutMs: number) => new Promise<{ error: ExecFileException | null; out: string; late?: true }>(resolve => {
  const child = execFile("git", ["-C", cloneDir, ...args], { env: gitEnv(), windowsHide: true, maxBuffer: MAX_OUTPUT_BYTES }, (error, out) => {
    clearTimeout(limit);
    resolve({ error, out });
  });
  const limit = setTimeout(() => {
    resolve({ error: null, out: "", late: true });
    child.stdout?.destroy(); // on Windows `git` may be a launcher, and the Git it started would keep these open
    child.stderr?.destroy();
    child.kill("SIGKILL");
  }, timeoutMs);
});

/** The full hash; a short one (older snapshots kept no other) is looked up, and must be the start of exactly one commit. */
async function fullHash(cloneDir: string, hash: string, timeoutMs: number): Promise<string | null> {
  if (/^[0-9a-f]{40}$/i.test(hash)) return hash.toLowerCase();
  if (!/^[0-9a-f]{4,39}$/i.test(hash)) return null;
  const { error, out } = await git(cloneDir, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${hash}^{commit}`], timeoutMs);
  return !error && out.startsWith(hash.toLowerCase()) ? out.trim() : null; // else a tag or branch has that name
}

/** `R<score>`, old path, new path, each ended by a NUL (`diff-tree --name-status -z`). */
export function parseRenames(out: string): FileMove[] {
  const fields = out.split("\0");
  const moves: FileMove[] = [];
  for (let i = 0; i + 2 < fields.length; i += 3) moves.push({ from: fields[i + 1], to: fields[i + 2] });
  return moves;
}

/**
 * The files Git pairs as renamed from one commit to the other (at least half of the content equal), or null when Git
 * cannot say: no clone, a commit it does not have (dropped by a force-push, say), an error, or no answer in time.
 */
export async function gitRenames(cloneDir: string, fromHash: string, toHash: string, timeoutMs = RENAMES_TIME_LIMIT_MS): Promise<FileMove[] | null> {
  if (!existsSync(path.join(cloneDir, ".git"))) return null;
  // Kept under the hashes as given: a pair that is known starts no Git at all, also when the snapshots hold short hashes.
  const key = `${cloneDir}\0${fromHash}\0${toHash}`;
  const answer = known.get(key);
  if (answer && Date.now() < answer.until) return answer.moves;
  let asked = running.get(key);
  if (!asked) {
    asked = askGit(key, cloneDir, fromHash, toHash, timeoutMs).finally(() => running.delete(key));
    running.set(key, asked);
  }
  return asked;
}

async function askGit(key: string, cloneDir: string, fromHash: string, toHash: string, timeoutMs: number): Promise<FileMove[] | null> {
  const from = await fullHash(cloneDir, fromHash, timeoutMs), to = await fullHash(cloneDir, toHash, timeoutMs);
  if (!from || !to) return null;

  // Both hashes are 40 hex digits here, so neither can be read as an option or a path. -l0: no limit on the number of
  // files; with one, Git silently falls back to files that are equal or keep their name. Two empty files are no move.
  const { error, out, late } = await git(cloneDir, ["diff-tree", "-r", "-z", "--name-status", "-M50%", "-l0", "--no-rename-empty", "--diff-filter=R", from, to], timeoutMs);
  const moves = error || late ? null : parseRenames(out);
  if (moves || late) {
    known.delete(key); // so that an answer tried again is the newest
    if (known.size >= MAX_KNOWN) known.delete(known.keys().next().value!);
    known.set(key, { moves, until: moves ? Infinity : Date.now() + RETRY_AFTER_MS });
  }
  return moves;
}
