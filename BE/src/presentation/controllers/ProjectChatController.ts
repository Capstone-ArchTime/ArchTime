import type { Request, Response, NextFunction } from "express";
import type { ProjectChatUseCase } from "../../application/use-cases/llm/ProjectChatUseCase.js";
import type { ChatHistoryUseCases } from "../../application/use-cases/llm/ChatHistoryUseCases.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";
import { NotFoundError, UnauthorizedError } from "../../shared/errors/AppError.js";

export class ProjectChatController {
  constructor(
    private readonly useCase: ProjectChatUseCase,
    private readonly history: ChatHistoryUseCases,
    private readonly c4: import("../../application/use-cases/projects/C4UseCase.js").C4UseCase,
  ) {}

  /** The signed-in user and the project the middleware already checked. */
  private scope(req: Request): { userId: string; projectId: string } {
    const userId = req.user?.userId;
    if (!userId) throw new UnauthorizedError();
    if (!req.project) throw new NotFoundError("Workspace not found.");
    return { userId, projectId: req.project.id };
  }

  public diagram = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userId } = this.scope(req);
      const answer = await this.useCase.diagram({ userId, project:req.project!, viewer:req.projectAccess?.role === 'viewer', body:req.body }, this.c4);
      sendSuccess(res, { status:'ready', data:answer });
    } catch (error) { next(error); }
  };

  public chat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // The browser closes the connection when the person presses Stop or leaves: the reading and the model stop with it.
    const gone = new AbortController();
    const left = () => { if (!res.writableFinished) gone.abort(); };
    res.once("close", left);
    try {
      const { userId } = this.scope(req);
      const answer = await this.useCase.execute({
        signal: gone.signal,
        project: req.project!, userId, messages: req.body?.messages, conversationId: req.body?.conversationId, focus: req.body?.focus, snapshotId: req.body?.snapshotId,
        viewer: req.projectAccess?.role === "viewer", canSeeTasks: req.projectAccess?.actions.has("propose") === true,
      });
      if (!gone.signal.aborted) sendSuccess(res, answer);
    } catch (error) {
      if (!gone.signal.aborted) next(error);
    } finally {
      res.off("close", left);
    }
  };

  public capabilities = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      this.scope(req);
      sendSuccess(res, this.useCase.capabilities({ project: req.project!, viewer: req.projectAccess?.role === "viewer" }));
    } catch (error) {
      next(error);
    }
  };

  public listConversations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userId, projectId } = this.scope(req);
      sendSuccess(res, { conversations: await this.history.list(projectId, userId) });
    } catch (error) {
      next(error);
    }
  };

  public getConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userId, projectId } = this.scope(req);
      sendSuccess(res, { conversation: await this.history.get(projectId, userId, req.params.conversationId) });
    } catch (error) {
      next(error);
    }
  };

  public deleteConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userId, projectId } = this.scope(req);
      await this.history.remove(projectId, userId, req.params.conversationId);
      sendSuccess(res, { deleted: true });
    } catch (error) {
      next(error);
    }
  };
}
