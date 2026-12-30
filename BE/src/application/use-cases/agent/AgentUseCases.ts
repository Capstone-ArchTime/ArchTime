import { agentContextFor, buildAgentsMd, taskContextFor, hashAgentToken, newAgentToken, tokenDays, tokenTaskKeys, AGENT_TOKEN_PREFIX, MAX_TOKEN_DAYS, MAX_TOKEN_TASKS } from "../../../domain/agent/context.js";
import type { AgentContext, TaskContextPack } from "../../../domain/agent/context.js";
import type { ICommitArchitectureSource, ITaskRepository } from "../../../domain/interfaces/ITaskRepository.js";
import { commitComponentImpact } from "../../../domain/tasks/impact.js";
import { viewOf } from "../../../domain/entities/AgentToken.js";
import type { AgentTokenRow, AgentTokenView } from "../../../domain/entities/AgentToken.js";
import type { IAgentTokenRepository } from "../../../domain/interfaces/IAgentTokenRepository.js";
import type { IWorkspaceRepository } from "../../../domain/interfaces/IWorkspaceRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IOrganizationRepository } from "../../../domain/interfaces/IOrganizationRepository.js";
import { isSuspended } from "../../../domain/entities/Organization.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../../shared/errors/AppError.js";

// Agent access (RF-09), numbered as in Report 3: UC-42 Get Architecture Context, UC-43 Generate Task Context Pack,
// UC-44 Manage Agent Access Tokens (create and revoke).

/** Who asks: the token, its project, and the only tasks it may ask about ([] for no limit). */
export interface AgentIdentity { tokenId: string; projectId: string; taskKeys: string[] }

/** At most this many usable tokens per project, so forgotten ones do not pile up. */
export const MAX_ACTIVE_TOKENS = 10;

export type AuditLog = (entry: { action: string; userId: string; targetId: string; details: Record<string, unknown> }) => Promise<void>;

/** And at most this many usable tokens of one person's own in a project. */
export const MAX_PERSONAL_TOKENS = 3;

/** What the tokens need to know about people. */
export interface TokenPeople {
  /** Whether the person's account is active and has a role in the project. */
  hasAccess(projectId: string, userId: string): Promise<boolean>;
  names(userIds: string[]): Promise<ReadonlyMap<string, string>>;
}
const ANYONE: TokenPeople = { hasAccess: async () => true, names: async () => new Map() };

/**
 * Tokens of a project. A project manager handles every one of them; a member makes and handles their own only (`own`),
 * which are personal: nobody else sees their value. A token reads what its creator may read and stops when they no
 * longer have access to the project.
 */
export class AgentTokenUseCases {
  constructor(
    private readonly tokens: IAgentTokenRepository,
    private readonly projects: Pick<IProjectRepository, "findById">,
    private readonly audit: AuditLog = async () => {},
    private readonly now: () => Date = () => new Date(),
    private readonly people: TokenPeople = ANYONE,
  ) {}

  /** With `own`, another person's token answers as if it did not exist. */
  private async assertMine(projectId: string, tokenId: string, userId: string, own: boolean): Promise<void> {
    if (own && !(await this.tokens.listByProject(projectId)).some(t => t.id === tokenId && t.createdBy === userId)) throw new NotFoundError("No token with this id in this workspace.");
  }

  /** UC-44 (create). The token is in the answer; afterwards the list shows only its prefix, and `reveal` shows it again. */
  async create(input: { projectId: string; userId: string; name: unknown; expiresInDays?: unknown; personal?: boolean; taskKeys?: unknown }): Promise<{ token: string; record: AgentTokenView }> {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 80) throw new BadRequestError("Give the token a name of 1 to 80 characters, for example the agent or machine that uses it.");
    const days = tokenDays(input.expiresInDays);
    if (days === null) throw new BadRequestError(`A token expires after 1 to ${MAX_TOKEN_DAYS} days.`);
    const taskKeys = tokenTaskKeys(input.taskKeys);
    if (taskKeys === null) throw new BadRequestError(`Limit a token to 1 to ${MAX_TOKEN_TASKS} task keys, for example ["T47"], or leave the limit out.`);
    if (!(await this.projects.findById(input.projectId))) throw new NotFoundError("Workspace not found.");
    const now = this.now();
    const personal = input.personal === true;
    if (personal && (await this.tokens.countActive(input.projectId, now, input.userId)) >= MAX_PERSONAL_TOKENS) {
      throw new ConflictError(`You already have ${MAX_PERSONAL_TOKENS} active tokens of your own in this workspace. Revoke one you no longer use first.`, "CONFLICT");
    }
    if (!personal && (await this.tokens.countActive(input.projectId, now)) >= MAX_ACTIVE_TOKENS) {
      throw new ConflictError(`This workspace already has ${MAX_ACTIVE_TOKENS} active tokens. Revoke one you no longer use first.`, "CONFLICT");
    }
    const { token, hash, prefix } = newAgentToken();
    const saved = await this.tokens.create({
      projectId: input.projectId, name, tokenHash: hash, prefix, createdBy: input.userId, personal, ...(taskKeys.length ? { taskKeys } : {}), createdAt: now,
      expiresAt: new Date(now.getTime() + days * 86_400_000), revokedAt: null, revokedBy: null, lastUsedAt: null,
    }, token);
    await this.audit({ action: "AGENT_TOKEN_CREATE", userId: input.userId, targetId: input.projectId, details: { tokenId: saved.id, name, prefix, personal, ...(taskKeys.length ? { taskKeys } : {}), expiresAt: saved.expiresAt } });
    return { token, record: viewOf(saved, now) };
  }

  /** The tokens of the project, or with `own` those the person made. */
  async list(projectId: string, userId = "", own = false): Promise<AgentTokenRow[]> {
    const now = this.now();
    const tokens = (await this.tokens.listByProject(projectId)).filter(t => !own || t.createdBy === userId);
    const owners = [...new Set(tokens.map(t => t.createdBy))];
    const [names, access] = await Promise.all([this.people.names(owners), Promise.all(owners.map(id => this.people.hasAccess(projectId, id)))]);
    const lost = new Set(owners.filter((_, i) => !access[i]));
    return tokens.map(t => {
      const view = viewOf(t, now);
      return {
        ...view, ownerId: t.createdBy, ownerName: names.get(t.createdBy) ?? null, mine: t.createdBy === userId,
        blockedReason: view.status === "active" && lost.has(t.createdBy) ? "creator-lost-access" as const : null,
      };
    });
  }

  /**
   * UC-44 (show again). A working token's value, to set up another agent with it: a workspace token for any project
   * manager, a personal one for its owner only. Every look is audited. A revoked or expired token is not shown: it is of
   * no use, and a new one is.
   */
  async reveal(projectId: string, tokenId: string, userId: string, own = false): Promise<{ token: string; record: AgentTokenView }> {
    await this.assertMine(projectId, tokenId, userId, own);
    const found = await this.tokens.secretOf(projectId, tokenId);
    if (!found) throw new NotFoundError("No token with this id in this workspace.");
    if (found.token.personal && found.token.createdBy !== userId) throw new ForbiddenError("This is someone's personal token: only they can see it. You can revoke it.");
    const record = viewOf(found.token, this.now());
    if (record.status !== "active") throw new ConflictError("This token no longer works, so there is nothing to show. Create a new one.", "CONFLICT");
    // The copy must still be this token: one that cannot be decrypted, or does not match the hash, is not shown.
    if (!found.secret || hashAgentToken(found.secret) !== found.token.tokenHash) {
      throw new ConflictError("ArchTime keeps no readable copy of this token (it was created before tokens could be shown again, or the server's key changed). Create a new token and revoke this one.", "CONFLICT");
    }
    await this.audit({ action: "AGENT_TOKEN_REVEAL", userId, targetId: projectId, details: { tokenId, name: record.name, prefix: record.prefix } });
    return { token: found.secret, record };
  }

  /** UC-44 (revoke). Takes effect on the agent's next request. */
  async revoke(projectId: string, tokenId: string, userId: string, own = false): Promise<AgentTokenView> {
    await this.assertMine(projectId, tokenId, userId, own);
    const revoked = await this.tokens.revoke(projectId, tokenId, userId, this.now());
    if (!revoked) throw new NotFoundError("No active token with this id in this workspace.");
    await this.audit({ action: "AGENT_TOKEN_REVOKE", userId, targetId: projectId, details: { tokenId, name: revoked.name, prefix: revoked.prefix } });
    return viewOf(revoked, this.now());
  }

  /** UC-44 (delete). Only a token that no longer works leaves the list: an active one is revoked first, so deleting never cuts an agent off. */
  async remove(projectId: string, tokenId: string, userId: string, own = false): Promise<{ id: string }> {
    await this.assertMine(projectId, tokenId, userId, own);
    const now = this.now();
    const removed = await this.tokens.remove(projectId, tokenId, now);
    if (!removed) {
      const found = (await this.tokens.listByProject(projectId)).find(t => t.id === tokenId);
      if (found) throw new ConflictError("This token still works. Revoke it first, then delete it.", "CONFLICT");
      throw new NotFoundError("No token with this id in this workspace.");
    }
    await this.audit({ action: "AGENT_TOKEN_DELETE", userId, targetId: projectId, details: { tokenId, name: removed.name, prefix: removed.prefix } });
    return { id: removed.id };
  }

  /** UC-44 (clean up). Deletes every revoked or expired token of the workspace (with `own`, of the person) at once; active ones stay. */
  async removeInactive(projectId: string, userId: string, own = false): Promise<{ deleted: number }> {
    const deleted = await this.tokens.removeInactive(projectId, this.now(), own ? userId : undefined);
    if (deleted) await this.audit({ action: "AGENT_TOKEN_DELETE", userId, targetId: projectId, details: { inactive: true, count: deleted } });
    return { deleted };
  }

  /** The project a token gives access to; 401 for anything but a known, unexpired, unrevoked token. */
  async authenticate(header: string | undefined): Promise<AgentIdentity> {
    const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
    const token = match?.[1];
    if (!token || !token.startsWith(AGENT_TOKEN_PREFIX)) throw new UnauthorizedError("Send a project token from ArchTime: Authorization: Bearer atk_...");
    const found = await this.tokens.findByHash(hashAgentToken(token));
    const now = this.now();
    if (!found) throw new UnauthorizedError("This project token is not known.");
    if (found.revokedAt) throw new UnauthorizedError("This project token was revoked. Ask a project manager for a new one.");
    if (found.expiresAt <= now) throw new UnauthorizedError("This project token has expired. Ask a project manager for a new one.");
    if (!(await this.projects.findById(found.projectId))) throw new UnauthorizedError("The workspace of this token no longer exists.");
    // Asked on every request: a token never outlives its creator's own access.
    if (!(await this.people.hasAccess(found.projectId, found.createdBy))) throw new UnauthorizedError("The person who made this token no longer has access to its workspace. Create a new one.");
    // When it was last used, for the project managers' list; never in the way of the request.
    void this.tokens.touch(found.id, now).catch(() => undefined);
    return { tokenId: found.id, projectId: found.projectId, taskKeys: found.taskKeys ?? [] };
  }
}

/** What a token limited to some tasks may read: the context of those tasks and nothing else. Every way in goes through it. */
export function assertMayRead(taskKeys: readonly string[], ask: { task: unknown } | "file" | "overview"): void {
  if (!taskKeys.length) return;
  if (typeof ask === "string") throw new ForbiddenError("This token is limited to some tasks: it cannot read the rest of the architecture.");
  const key = typeof ask.task === "string" ? ask.task.trim().toUpperCase() : "";
  if (!taskKeys.includes(key)) throw new ForbiddenError("This token is not for that task.");
}

export class AgentContextUseCases {
  constructor(
    private readonly workspaces: Pick<IWorkspaceRepository, "findByProjectId">,
    private readonly projects: Pick<IProjectRepository, "findById">,
    private readonly apiBase: string,
    private readonly organizations?: Pick<IOrganizationRepository, "findById">,
    /** For UC-43: the workspace's tasks, their commit links and what each mined commit changed. */
    private readonly taskSources?: { tasks: Pick<ITaskRepository, "listTasks" | "listLinks">; commits: ICommitArchitectureSource },
  ) {}

  /** Only a confirmed diagram is a reference an agent may follow. */
  private async confirmedWorkspace(projectId: string) {
    // RF-14: a project token of a suspended organization's workspace reads nothing until it is reactivated.
    if (this.organizations) {
      const project = await this.projects.findById(projectId);
      if (project?.organizationId && isSuspended(await this.organizations.findById(project.organizationId))) {
        throw new ForbiddenError("This workspace's organization is suspended by a System Administrator.");
      }
    }
    const workspace = await this.workspaces.findByProjectId(projectId);
    if (!workspace?.diagram?.confirmedAt) throw new ConflictError("The component diagram of this workspace is not confirmed yet, so there is no architecture to follow. Ask a project manager to confirm it.", "CONFLICT");
    return workspace;
  }

  /** UC-42. */
  async context(projectId: string, file: unknown): Promise<AgentContext> {
    if (typeof file !== "string" || !file.trim()) throw new BadRequestError("Ask about one file: ?file=path/in/the/repository");
    const workspace = await this.confirmedWorkspace(projectId);
    const context = agentContextFor(file, workspace);
    if (!context) throw new BadRequestError(`"${file}" is not a path inside the repository.`);
    return context;
  }

  /**
   * UC-43 (BR-30, BR-31): for one task key, the task, the components its linked commits touched and, for each, its
   * allowed and forbidden dependencies and ADRs. Commit hashes and titles only: never source code or a patch.
   */
  async taskContext(projectId: string, rawKey: unknown): Promise<TaskContextPack> {
    const key = typeof rawKey === "string" ? rawKey.trim().toUpperCase() : "";
    if (!key) throw new BadRequestError("Ask about one task: ?task=TASK-KEY");
    const workspace = await this.confirmedWorkspace(projectId);
    const task = this.taskSources ? (await this.taskSources.tasks.listTasks(projectId)).find(t => t.key === key) : undefined;
    if (!this.taskSources || !task) throw new NotFoundError(`Task ${key} not found in this workspace. Check the key, or ask a project manager to import the tasks from Jira.`);
    const { tasks, commits } = this.taskSources;
    const links = (await tasks.listLinks(projectId)).filter(l => l.taskKey === key);
    const mapped = (workspace.diagram?.components ?? []).filter(c => (c.pathPrefixes ?? []).length);
    const touched = new Set<string>();
    const seen: { hash: string; title: string; date: Date; mined: boolean }[] = [];
    for (const link of links) {
      const arch = await commits.ofCommit(projectId, link.hash);
      seen.push({ hash: link.hash, title: link.title, date: link.date, mined: !!arch });
      if (!arch || !mapped.length) continue;
      for (const id of commitComponentImpact({ before: arch.baseGraph, after: arch.graph, components: mapped }).components) touched.add(id);
    }
    return taskContextFor(task, seen, touched, workspace);
  }

  async agentsMd(projectId: string): Promise<{ filename: string; content: string }> {
    const [workspace, project] = await Promise.all([this.confirmedWorkspace(projectId), this.projects.findById(projectId)]);
    if (!project) throw new NotFoundError("Workspace not found.");
    return { filename: "AGENTS.md", content: buildAgentsMd(project.name, workspace, this.apiBase) };
  }
}
