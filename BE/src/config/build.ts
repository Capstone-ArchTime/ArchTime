import { readFileSync } from "node:fs";

export interface BuildInfo { version: string | null; commit: string | null; builtAt: string | null }

/**
 * Which code this server runs, from what the deployment says: ARCHTIME_COMMIT, else what Render sets by itself. Never
 * worked out from a .git folder, which may be at another commit than the build. Not told: null, and the pages say so.
 */
export function buildInfo(env: NodeJS.ProcessEnv = process.env, packageVersion: string | null = ownVersion): BuildInfo {
  const commit = [env.ARCHTIME_COMMIT, env.RENDER_GIT_COMMIT].map(v => v?.trim().toLowerCase()).find(v => v && /^[0-9a-f]{7,40}$/.test(v)) ?? null;
  const at = env.ARCHTIME_BUILT_AT ? new Date(env.ARCHTIME_BUILT_AT) : null;
  // 0.0.0 is the version of a package that has none.
  return { version: packageVersion && packageVersion !== "0.0.0" ? packageVersion : null, commit, builtAt: at && Number.isFinite(at.getTime()) ? at.toISOString() : null };
}

const ownVersion = (() => {
  try { return String((JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version?: string }).version ?? "") || null; } catch { return null; }
})();
