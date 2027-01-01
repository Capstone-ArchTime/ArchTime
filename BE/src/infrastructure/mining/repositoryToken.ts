import { lookup } from "node:dns/promises";
import { tmpdir } from "node:os";
import { simpleGit } from "simple-git";
import type { TokenCheck } from "../../application/use-cases/projects/RepositoryTokenUseCase.js";
import { JobFailure } from "../../domain/mining/jobFailure.js";
import { allowLocalRepos, assertPublicRepoAddress, isTrustedGitHost, validateRepoUrl } from "../../domain/mining/repoUrl.js";
import { callRemote, GIT_ENV_ALLOWED, gitSafeEnv, slowTransferConfig, type RemoteLimits } from "./remoteGit.js";

const LIMITS: RemoteLimits = { idleMs: 10_000, totalMs: 20_000, waitsMs: [] };

/** Whether the token can read the repository: its list of branches, under the same limits as a clone. Git's own text is never passed on. */
export async function checkRepositoryToken(repoUrl: string, token: string): Promise<TokenCheck> {
  let url: string;
  try {
    url = validateRepoUrl(repoUrl);
    if (!isTrustedGitHost(url)) return "unreachable";
    await assertPublicRepoAddress(url, host => lookup(host, { all: true, verbatim: true }));
  } catch { return "unreachable"; }
  const config = [
    `http.extraHeader=Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
    // Not to another host, which would get the header too, and no credential of this machine in its place.
    "http.followRedirects=false", "credential.helper=", ...slowTransferConfig(LIMITS),
  ];
  try {
    await callRemote(abort => simpleGit({ baseDir: tmpdir(), config, abort, unsafe: { allowUnsafeCredentialHelper: true }, timeout: { block: LIMITS.idleMs + 5_000 }, allowEnvironment: GIT_ENV_ALLOWED } as never)
      .env({ ...gitSafeEnv(), LC_ALL: "C", GIT_ALLOW_PROTOCOL: allowLocalRepos() ? "https:http" : "https", GIT_TERMINAL_PROMPT: "0" })
      .listRemote(["--heads", "--", url]), { limits: LIMITS, checkCancel() { /* nobody stops it */ } });
    return "ok";
  } catch (error) {
    return error instanceof JobFailure && (error.code === "auth" || error.code === "not_found") ? "refused" : "unreachable";
  }
}
