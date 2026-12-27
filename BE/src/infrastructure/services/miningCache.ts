import path from "path";

/** The folder of the workspaces' clones, read from the working folder once, when this module loads. */
const CACHE_ROOT = path.join(process.cwd(), "mining-cache");

/**
 * Where the workspaces' clones live. MiningService writes them; read-only users (Compare's Git moves, the C4 analysis,
 * the onboarding guide) only need this folder, so they import this module and not MiningService, which runs jobs that
 * reach back into them. An object rather than a bare function so tests can stand in for it with mock.method.
 */
export const MiningCache = {
  /** The clone of one workspace (it may not exist). */
  cloneDir(projectId: string): string {
    return path.join(CACHE_ROOT, String(projectId));
  },
};
