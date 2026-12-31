import type { NextFunction, Request, RequestHandler, Response } from "express";
import { assertMayRead, type AgentContextUseCases, type AgentIdentity, type AgentTokenUseCases } from "../../application/use-cases/agent/AgentUseCases.js";
import { BadRequestError, UnauthorizedError } from "../../shared/errors/AppError.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";
import { handleMcp } from "../mcp/agentMcp.js";

declare module "express-serve-static-core" {
  interface Request {
    /** Set by agentAuth: the project token the request came with. */
    agent?: AgentIdentity;
  }
}

export class AgentController {
  constructor(private readonly tokens: AgentTokenUseCases, private readonly contexts: AgentContextUseCases) {}

  private user(req: Request): string {
    const userId = req.user?.userId;
    if (!userId) throw new UnauthorizedError();
    return userId;
  }

  /** agentAuth: a project token, not a person's session (BR-30). The token decides the project. */
  agentAuth: RequestHandler = async (req, _res, next) => {
    try {
      req.agent = await this.tokens.authenticate(req.headers.authorization);
      next();
    } catch (error) { next(error); }
  };

  /** Anyone but a project manager handles their own tokens only. */
  private own(req: Request): boolean {
    return !req.projectAccess?.actions.has("admin");
  }

  // ── For people (project managers; members for their own tokens) ──
  listTokens = async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, { tokens: await this.tokens.list(req.params.id, this.user(req), this.own(req)) }); } catch (error) { next(error); }
  };

  createToken = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const personal = this.own(req) || req.body?.personal === true;
      const created = await this.tokens.create({ projectId: req.params.id, userId: this.user(req), name: req.body?.name, expiresInDays: req.body?.expiresInDays, taskKeys: req.body?.taskKeys, personal });
      sendSuccess(res, created, { message: personal ? "Token created. Only you can see it again, while it works." : "Token created. Project managers of this workspace can see it again while it works." });
    } catch (error) { next(error); }
  };

  revokeToken = async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, { token: await this.tokens.revoke(req.params.id, req.params.tokenId, this.user(req), this.own(req)) }); } catch (error) { next(error); }
  };

  revealToken = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const shown = await this.tokens.reveal(req.params.id, req.params.tokenId, this.user(req), this.own(req));
      res.setHeader("Cache-Control", "no-store");
      sendSuccess(res, shown);
    } catch (error) { next(error); }
  };

  deleteToken = async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await this.tokens.remove(req.params.id, req.params.tokenId, this.user(req), this.own(req)), { message: "Token deleted." }); } catch (error) { next(error); }
  };

  deleteInactiveTokens = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.query.status !== "inactive") throw new BadRequestError("Say which tokens to delete: ?status=inactive deletes the revoked and expired ones.");
      sendSuccess(res, await this.tokens.removeInactive(req.params.id, this.user(req), this.own(req)));
    } catch (error) { next(error); }
  };

  downloadAgentsMd = async (req: Request, res: Response, next: NextFunction) => {
    try { this.sendMarkdown(res, await this.contexts.agentsMd(req.params.id)); } catch (error) { next(error); }
  };

  // ── For agents ──
  context = async (req: Request, res: Response, next: NextFunction) => {
    try { assertMayRead(req.agent!.taskKeys, "file"); sendSuccess(res, await this.contexts.context(req.agent!.projectId, req.query.file)); } catch (error) { next(error); }
  };

  taskContext = async (req: Request, res: Response, next: NextFunction) => {
    try { assertMayRead(req.agent!.taskKeys, { task: req.query.task }); sendSuccess(res, await this.contexts.taskContext(req.agent!.projectId, req.query.task)); } catch (error) { next(error); }
  };

  agentsMd = async (req: Request, res: Response, next: NextFunction) => {
    try { assertMayRead(req.agent!.taskKeys, "overview"); this.sendMarkdown(res, await this.contexts.agentsMd(req.agent!.projectId)); } catch (error) { next(error); }
  };

  /** The same context as an MCP server: the agent connects once and calls the tools itself. */
  mcp = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const answer = await handleMcp(req.body, req.agent!.projectId, this.contexts, req.agent!.taskKeys);
      if (answer === null) { res.status(202).end(); return; }
      res.status(!Array.isArray(answer) && "error" in answer && answer.error.code === -32600 ? 400 : 200).json(answer);
    } catch (error) { next(error); }
  };

  private sendMarkdown(res: Response, file: { filename: string; content: string }) {
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(file.content);
  }
}
