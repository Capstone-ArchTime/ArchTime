import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const MB = 1024 * 1024;

/** The disk the clones are on; null where the system does not tell. */
export async function diskSpace(folder: string): Promise<{ freeBytes: number; totalBytes: number } | null> {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    try {
      const s = await fs.statfs(at);
      return s.blocks > 0 ? { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize } : null;
    } catch {
      if (path.dirname(at) === at) return null; // the cache folder is made by the first clone: its parent is asked then
    }
  }
}

/** What this process may still use: inside a container that is less than what the machine has. */
export function freeMemoryBytes(): number {
  const allowed = process.availableMemory?.() ?? 0;
  return allowed > 0 ? Math.min(allowed, os.freemem()) : os.freemem();
}

/** The memory there is for this server: the container's limit when it has one, else the machine's. */
export function memoryBytes(): number {
  const limit = process.constrainedMemory?.() ?? 0;
  return limit > 0 && limit < os.totalmem() ? limit : os.totalmem();
}

export const toMb = (bytes: number) => Math.floor(bytes / MB);
