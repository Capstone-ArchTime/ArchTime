import type { NextFunction, Request, Response } from "express";
import type { GetMyContextUseCase } from "../../application/use-cases/GetMyContextUseCase.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";
import { UnauthorizedError } from "../../shared/errors/AppError.js";

/** The signed-in person's own context: GET /api/me/context. */
export class MeController {
  constructor(private readonly context: GetMyContextUseCase) {}

  /** GET /api/me/context — organizations and projects of the caller, with their role and actions in each. */
  getContext = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError("Sign in first.");
      sendSuccess(res, await this.context.execute({ userId }));
    } catch (error) {
      next(error);
    }
  };
}
