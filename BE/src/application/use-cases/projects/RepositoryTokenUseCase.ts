import type { IProject } from "../../../domain/entities/Project.js";
import { RepoVisibility } from "../../../domain/entities/Project.js";
import { isTrustedGitHost } from "../../../domain/mining/repoUrl.js";
import type { ProjectAccess } from "../../services/ProjectAccessPolicy.js";
import { ForbiddenError, ReasonedError, TooManyRequestsError } from "../../../shared/errors/AppError.js";

export type RepositoryTokenState = "ok" | "unreadable" | "missing";
export interface RepositoryTokenView { state: RepositoryTokenState; canReplace: boolean }
/** What the repository's host said to a token: `refused` also when the token is valid but may not read this repository. */
export type TokenCheck = "ok" | "refused" | "unreachable";

export interface RepositoryTokenDeps {
  tokens: {
    state(projectId: string): Promise<RepositoryTokenState>;
    /** One conditional write: only while the project is still the owner's private personal one at this address. */
    replace(project: Pick<IProject, "id" | "userId" | "repoUrl">, token: string): Promise<boolean>;
  };
  /** Reads the list of branches with the token; nothing is saved and nothing of the host's answer is passed on. */
  check(repoUrl: string, token: string): Promise<TokenCheck>;
  audit?(entry: { action: string; userId: string; targetId: string; details: Record<string, unknown> }): Promise<void>;
}

const TOKEN = /^[\x21-\x7e]{8,500}$/;
const WINDOW_MS = 60_000, TRIES = 5;

/**
 * The owner of a private personal workspace gives its repository token again: the saved one expired, or can no longer be
 * decrypted. The new one is tried on the repository first, so a wrong one never takes the place of one that still works.
 */
export class RepositoryTokenUseCase {
  private readonly tries = new Map<string, number[]>();
  constructor(private readonly deps: RepositoryTokenDeps) {}

  /** For the owner of a personal workspace; null for everybody else, who is not told whether there is a token. */
  async view(project: IProject, access: ProjectAccess | undefined): Promise<RepositoryTokenView | null> {
    if (access?.role !== "owner" || project.organizationId || project.visibility !== RepoVisibility.PRIVATE) return null;
    return { state: await this.deps.tokens.state(project.id), canReplace: isTrustedGitHost(project.repoUrl) };
  }

  async replace(project: IProject, access: ProjectAccess | undefined, userId: string, raw: unknown): Promise<{ saved: true; verified: true }> {
    if (!access?.actions.has("owner")) throw new ForbiddenError("Only the owner of this workspace can replace its repository token.");
    const conflict = (message: string, reason: string) => new ReasonedError(409, "CONFLICT", message, reason);
    if (project.organizationId || project.credentialId) throw conflict("This workspace belongs to an organization. Replace its credential on the organization's credentials page.", "organization_project");
    if (access.role !== "owner" || project.userId !== userId) throw new ForbiddenError("Only the owner of this workspace can replace its repository token.");
    if (project.visibility !== RepoVisibility.PRIVATE) throw conflict("This workspace reads a public repository and needs no token.", "public_repository");
    if (!isTrustedGitHost(project.repoUrl)) throw conflict("This repository's host is not on the server's list of trusted Git hosts, so the token was not sent there or saved.", "untrusted_host");
    const token = typeof raw === "string" ? raw.trim() : "";
    if (!TOKEN.test(token)) throw new ReasonedError(400, "VALIDATION_ERROR", "Enter the access token as the Git host shows it: 8 to 500 characters without spaces.", "token_format");
    this.throttle(userId);

    const checked = await this.deps.check(project.repoUrl, token);
    if (checked === "refused") throw new ReasonedError(400, "VALIDATION_ERROR", "The Git host refused this token, or it may not read this repository. It was not saved, and the saved token was not changed.", "token_refused");
    if (checked !== "ok") throw new ReasonedError(503, "SERVICE_UNAVAILABLE", "The Git host could not be reached, so this token could not be checked. It was not saved, and the saved token was not changed. Try again later.", "host_unreachable");
    if (!await this.deps.tokens.replace(project, token)) throw conflict("This workspace changed while the token was checked. Nothing was saved. Reload the page and try again.", "changed");
    await this.deps.audit?.({ action: "REPOSITORY_TOKEN_REPLACE", userId, targetId: project.id, details: {} });
    return { saved: true, verified: true };
  }

  /** Each try asks another machine: a page cannot use this server to go through a list of tokens. */
  private throttle(userId: string): void {
    const now = Date.now(), recent = (this.tries.get(userId) ?? []).filter(t => now - t < WINDOW_MS);
    if (recent.length >= TRIES) throw new TooManyRequestsError((recent[0] + WINDOW_MS - now) / 1000);
    if (this.tries.size > 1000) this.tries.clear();
    this.tries.set(userId, [...recent, now]);
  }
}
