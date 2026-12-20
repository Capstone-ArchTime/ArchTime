import type { AccountActivationUseCase } from "../../application/use-cases/AccountActivationUseCase.js";
import type { Request, Response, NextFunction } from "express";
import type { RegisterUseCase } from "../../application/use-cases/RegisterUseCase.js";
import type { VerifyEmailUseCase } from "../../application/use-cases/VerifyEmailUseCase.js";
import type { ResendOtpUseCase } from "../../application/use-cases/ResendOtpUseCase.js";
import type { LoginUseCase } from "../../application/use-cases/LoginUseCase.js";
import type { RefreshTokenUseCase } from "../../application/use-cases/RefreshTokenUseCase.js";
import type { GetCurrentUserUseCase } from "../../application/use-cases/GetCurrentUserUseCase.js";
import type { PasswordResetUseCase } from "../../application/use-cases/PasswordResetUseCase.js";
import type { ChangePasswordUseCase } from "../../application/use-cases/ChangePasswordUseCase.js";
import type { UpdateProfileUseCase } from "../../application/use-cases/UpdateProfileUseCase.js";
import type { LogoutAllDevicesUseCase } from "../../application/use-cases/LogoutAllDevicesUseCase.js";
import type { SetPasswordUseCase } from "../../application/use-cases/SetPasswordUseCase.js";
import { AuditAction } from "../../domain/entities/AuditLog.js";
import { AuditService } from "../../infrastructure/services/AuditService.js";
import { BadRequestError } from "../../shared/errors/AppError.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";
import { validatePassword } from "../../shared/utils/validators.js";

/** A non-empty string. Anything else (an object, a number) must never reach a database query or a string method. */
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

export class AuthController {
  constructor(
    private readonly registerUC: RegisterUseCase,
    private readonly verifyEmailUC: VerifyEmailUseCase,
    private readonly resendOtpUC: ResendOtpUseCase,
    private readonly loginUC: LoginUseCase,
    private readonly refreshUC: RefreshTokenUseCase,
    private readonly getMeUC: GetCurrentUserUseCase,
    private readonly passwordResetUC: PasswordResetUseCase,
    private readonly changePasswordUC: ChangePasswordUseCase,
    private readonly updateProfileUC?: UpdateProfileUseCase,
    private readonly logoutAllUC?: LogoutAllDevicesUseCase,
    private readonly setPasswordUC?: SetPasswordUseCase,
    private readonly activationUC?: AccountActivationUseCase,
  ) {}

  /** CF-05: an invited person activates the account an organization invitation created for them. */
  activate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.activationUC) throw new Error("Account activation is not configured.");
      const result = await this.activationUC.activate(req.body ?? {});
      sendSuccess(res, result, { message: result.message });
    } catch (err) { next(err); }
  };

  setPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.setPasswordUC) throw new Error("Setting a password is not configured.");
      const { newPassword, confirmNewPassword } = req.body ?? {};
      const result = await this.setPasswordUC.execute({ userId: req.user!.userId, newPassword, confirmNewPassword });
      sendSuccess(res, result, { message: result.message });
    } catch (err) { next(err); }
  };

  updateProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.updateProfileUC) throw new Error("Profile updates are not configured.");
      const { name, username, language, viewMode } = req.body ?? {};
      const userId = req.user!.userId;
      await this.updateProfileUC.execute({ userId, name, username, language, viewMode });
      // Answer with the same allow-listed shape as GET /auth/me, so the token version and other internals never go out.
      const user = await this.getMeUC.execute({ userId });
      sendSuccess(res, { user }, { message: "Profile updated." });
    } catch (err) { next(err); }
  };

  logoutAll = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.logoutAllUC) throw new Error("Signing out of all devices is not configured.");
      const userId = req.user!.userId;
      const result = await this.logoutAllUC.execute({ userId });
      await AuditService.log({
        action: AuditAction.USER_LOGOUT_ALL, userId, targetType: "user", targetId: userId,
        ipAddress: req.ip, userAgent: req.get("user-agent"),
      });
      sendSuccess(res, result, { message: result.message });
    } catch (err) { next(err); }
  };

  forgotPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.passwordResetUC.request(req.body ?? {});
      sendSuccess(res, result);
    } catch (err) { next(err); }
  };

  resetPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.passwordResetUC.reset(req.body ?? {});
      sendSuccess(res, result, { message: "Password reset successfully." });
    } catch (err) { next(err); }
  };

  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { oldPassword, newPassword, confirmNewPassword } = req.body ?? {};
      if (
        typeof oldPassword !== "string" || !oldPassword ||
        typeof newPassword !== "string" || !newPassword
      ) {
        throw new BadRequestError(
          "Fields required: oldPassword, newPassword, confirmNewPassword.",
          "VALIDATION_ERROR",
        );
      }
      if (newPassword !== confirmNewPassword) {
        throw new BadRequestError("New passwords do not match.", "VALIDATION_ERROR");
      }
      const result = await this.changePasswordUC.execute({
        userId: req.user!.userId,
        oldPassword,
        newPassword,
      });
      sendSuccess(res, result, { message: "Password changed successfully." });
    } catch (err) { next(err); }
  };

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, email, password, confirmPassword, language } = req.body as {
        name?: string;
        email?: string;
        password?: string;
        confirmPassword?: string;
        language?: unknown;
      };

      if (!isText(name) || !isText(email) || !isText(password) || !isText(confirmPassword)) {
        throw new BadRequestError(
          "All fields are required: name, email, password, confirmPassword.",
          "VALIDATION_ERROR",
        );
      }
      if (password !== confirmPassword) {
        throw new BadRequestError("Passwords do not match.", "VALIDATION_ERROR");
      }

      validatePassword(password);
      const result = await this.registerUC.execute({ name, email, password, language });
      sendSuccess(res, result, {
        statusCode: 201,
        message: "Account created. Please check your email for OTP.",
      });
    } catch (err) {
      next(err);
    }
  };

  verifyEmail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, otp } = req.body as { email?: string; otp?: string };

      if (!isText(email) || !isText(otp)) {
        throw new BadRequestError("Fields required: email, otp.", "VALIDATION_ERROR");
      }

      const { user, tokens } = await this.verifyEmailUC.execute({ email, otp });
      sendSuccess(res, { user, ...tokens }, { message: "Email verified successfully." });
    } catch (err) {
      next(err);
    }
  };

  resendOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email } = req.body as { email?: string };

      if (!isText(email)) {
        throw new BadRequestError("Field required: email.", "VALIDATION_ERROR");
      }

      const result = await this.resendOtpUC.execute({ email });
      sendSuccess(res, result, { message: "OTP sent successfully." });
    } catch (err) {
      next(err);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };

      if (!isText(email) || !isText(password)) {
        throw new BadRequestError("Fields required: email, password.", "VALIDATION_ERROR");
      }

      const { user, tokens } = await this.loginUC.execute({ email, password });
      sendSuccess(res, { user, ...tokens }, { message: "Login successful." });
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { refreshToken } = req.body as { refreshToken?: string };

      if (!refreshToken) {
        throw new BadRequestError("Field required: refreshToken.", "VALIDATION_ERROR");
      }

      const result = await this.refreshUC.execute({ refreshToken });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user!.userId;
      const user = await this.getMeUC.execute({ userId });
      sendSuccess(res, { user });
    } catch (err) {
      next(err);
    }
  };
}
