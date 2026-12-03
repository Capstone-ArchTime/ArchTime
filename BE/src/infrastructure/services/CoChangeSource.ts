import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { coChangeEdges, parseNameOnlyLog, type CoChangeEdge } from '../../domain/architecture/coChange.js';

const run = promisify(execFile);
/** Same folder MiningService clones into (mining-cache/<projectId>). */
const CACHE_ROOT = path.join(process.cwd(), 'mining-cache');
/** How far back co-change looks from the snapshot's commit. */
export const CO_CHANGE_HISTORY = 2000;

/**
 * Co-change edges among `files` over the history up to `commit`, read from the project's mining clone (grouping v2).
 * Returns [] when the clone or the commit is not available, so grouping falls back to dependencies alone.
 */
export async function coChangeFor(projectId: string, commit: string, files: string[]): Promise<CoChangeEdge[]> {
  const repo = path.join(CACHE_ROOT, String(projectId));
  if (!commit || !/^[0-9a-f]{7,40}$/i.test(commit) || !fs.existsSync(path.join(repo, '.git'))) return [];
  try {
    const { stdout } = await run('git', ['-C', repo, 'log', '--no-merges', '--no-renames', '--name-only', '--format=%x00', '-n', String(CO_CHANGE_HISTORY), commit],
      { maxBuffer: 1 << 28, timeout: 60_000 });
    return coChangeEdges(parseNameOnlyLog(stdout), new Set(files));
  } catch {
    return [];
  }
}
