import { createHash, randomBytes } from "node:crypto";
import { UserStatus, type IUser, type UserLanguage } from "../../domain/entities/User.js";
import type { IUserRepository } from "../../domain/interfaces/IUserRepository.js";
import { BadRequestError, ConflictError, GoneError } from "../../shared/errors/AppError.js";
import { validatePassword } from "../../shared/utils/validators.js";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const INVALID = "This activation link is not valid. Use the latest invitation e-mail, or ask the organization to invite you again.";

function normalizeEmail(value: unknown): string {
  if (typeof value !== "string" || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    throw new BadRequestError("Enter a valid email address.", "VALIDATION_ERROR");
  }
  return value.trim().toLowerCase();
}

/** What an invitation needs to tell a person without an account how to activate it. */
export interface IssuedActivation {
  user: Pick<IUser, "id" | "name" | "email" | "language">;
  /** The one-time token for the e-mailed link; only its hash is stored. */
  token: string;
  /** True only when this call created the account; a renewal of an existing invited account is false. */
  created: boolean;
}

/**
 * Accounts for people invited to an organization before they had one (CF-05, US-ORG-02, design 03/17): the invitation
 * creates an account in status "invited" that cannot sign in, and an e-mailed link (valid 7 days) lets the person choose a
 * password, which activates it. Only a SHA-256 hash of the token is stored, as for password resets.
 */
export class AccountActivationUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly hasher: { hashPassword(password: string): Promise<string> },
    /** How long an activation link works; the same as the invitation it came with. */
    private readonly ttlMs: number = 7 * 86_400_000,
    /** Runs after activation, for example to accept the organization invitations waiting for the account. */
    /** Returns how many organization invitations were really accepted, and how many failed (review C-09). */
    /** workspaceIds: the workspaces those invitations opened (N5), so the first sign-in can land in the first one. */
    private readonly onActivated?: (userId: string) => Promise<{ accepted: number; failed: number; workspaceIds?: string[] }>,
  ) {}

  /**
   * Creates an invited account for the email, or gives an account that is still invited a new link (the previous one
   * stops working). Refuses an email that already belongs to an activated account: that person is invited as usual.
   */
  async issue(email: string, language?: UserLanguage): Promise<IssuedActivation> {
    const normalized = normalizeEmail(email);
    const token = randomBytes(32).toString("hex");
    const tokenHash = digest(token);
    const expiresAt = new Date(Date.now() + this.ttlMs);
    const existing = await this.users.findByEmail(normalized);
    if (existing) {
      if (existing.status !== UserStatus.INVITED || !(await this.users.renewActivation(existing.id, tokenHash, expiresAt))) {
        throw new ConflictError("An account already uses this email.", "ALREADY_EXISTS");
      }
      return { user: existing, token, created: false };
    }
    try {
      const user = await this.users.createInvited({ name: normalized.split("@")[0], email: normalized, language, tokenHash, expiresAt });
      return { user, token, created: true };
    } catch (error) {
      // Another invitation created the account at the same moment (unique email).
      if ((error as { code?: number })?.code === 11000) throw new ConflictError("This person is being invited right now. Try again in a moment.", "CONFLICT");
      throw error;
    }
  }

  /** Deletes an account that is still invited; an activated account is never touched. */
  async discard(userId: string): Promise<void> {
    await this.users.deleteInvited(userId);
  }

  /** Activates the account: 400 for a wrong link, 410 ACTIVATION_EXPIRED for one older than 7 days. */
  async activate(input: { email?: unknown; token?: unknown; password?: unknown; confirmPassword?: unknown }): Promise<{ message: string; email: string; acceptedInvitations: number; invitationsPending: boolean; workspaceId: string | null }> {
    const email = normalizeEmail(input.email);
    if (typeof input.token !== "string" || !TOKEN_PATTERN.test(input.token)) throw new BadRequestError(INVALID, "TOKEN_INVALID");
    if (typeof input.password !== "string") throw new BadRequestError("Field required: password.", "VALIDATION_ERROR");
    validatePassword(input.password);
    if (input.password !== input.confirmPassword) throw new BadRequestError("Passwords do not match.", "VALIDATION_ERROR");
    const tokenHash = digest(input.token);
    const passwordHash = await this.hasher.hashPassword(input.password);
    const user = await this.users.activateInvited(email, tokenHash, passwordHash, new Date());
    if (!user) {
      const state = await this.users.findActivation(email);
      if (state?.status === UserStatus.INVITED && state.tokenHash === tokenHash && state.expiresAt && state.expiresAt.getTime() <= Date.now()) {
        throw new GoneError("This activation link has expired. Ask the organization to invite you again.", "ACTIVATION_EXPIRED");
      }
      throw new BadRequestError(INVALID, "TOKEN_INVALID");
    }
    let acceptedInvitations = 0;
    let invitationsPending = false;
    let workspaceId: string | null = null;
    if (this.onActivated) {
      try {
        const result = await this.onActivated(user.id);
        acceptedInvitations = result.accepted;
        invitationsPending = result.failed > 0;
        workspaceId = result.workspaceIds?.[0] ?? null;
      } catch (error) {
        // The account is active either way; the person can still accept from the Organizations page.
        invitationsPending = true;
        console.warn(`[activation] accepting invitations for ${user.id} failed:`, error instanceof Error ? error.message : error);
      }
    }
    return {
      message: acceptedInvitations > 0
        ? "Your account is active and you joined the organization. Sign in with your email and the password you chose."
        : "Your account is active. Sign in with your email and the password you chose.",
      email: user.email,
      acceptedInvitations,
      invitationsPending,
      workspaceId,
    };
  }
}
