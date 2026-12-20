import type { IUser, UserLanguage, UserRole, UserStatus, ViewMode } from "../entities/User.js";
import type { PaginatedResult } from "../../shared/utils/apiResponse.js";

export interface UserFilter {
  search?: string;
  role?: UserRole;
  status?: UserStatus;
  page?: number;
  limit?: number;
}

export interface IUserRepository {
  findByEmail(email: string): Promise<IUser | null>;
  findByEmailOrUsername(identifier: string): Promise<IUser | null>;
  findById(id: string): Promise<IUser | null>;
  create(data: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    status?: UserStatus;
    isVerified?: boolean;
    language?: UserLanguage;
  }): Promise<IUser>;
  existsByEmail(email: string): Promise<boolean>;
  /** The account signed in with this GitHub account, or null. */
  findByGithubId(githubId: string): Promise<Pick<IUser, "id" | "status"> | null>;
  /** Creates a verified account that signs in with GitHub only; null when the GitHub id or e-mail is already taken. */
  createGitHubUser(data: { githubId: string; email: string; name: string; passwordHash: string; role: UserRole }): Promise<Pick<IUser, "id"> | null>;
  findPaginated(filter: UserFilter): Promise<PaginatedResult<IUser>>;
  updateRole(userId: string, role: UserRole): Promise<IUser | null>;
  updateStatus(userId: string, status: UserStatus): Promise<IUser | null>;
  revokeSessions(userId: string): Promise<void>;
  existsByUsername(username: string, exceptUserId?: string): Promise<boolean>;
  /** `username: null` clears it. */
  updateProfile(userId: string, patch: { name?: string; username?: string | null; language?: UserLanguage; viewMode?: ViewMode }): Promise<IUser | null>;
  countByRole(role: UserRole): Promise<number>;
  requestPasswordReset(userId: string, tokenHash: string, now: Date, expiresAt: Date): Promise<boolean>;
  resetPassword(email: string, tokenHash: string, passwordHash: string, now: Date): Promise<boolean>;
  clearPasswordReset(userId: string, tokenHash: string): Promise<void>;
  setVerified(userId: string): Promise<void>;
  updatePassword(userId: string, passwordHash: string): Promise<void>;
  /** The stored hash and GitHub id, for working out how the account signs in; null when there is no such account. */
  findCredentials(userId: string): Promise<{ passwordHash: string | null; githubId: string | null } | null>;
  /** The account a GitHub account is linked to, if any (UC-35). */
  findIdByGithubId?(githubId: string): Promise<string | null>;
  /**
   * Links a GitHub account (only while the account has none: checked in the same write) or unlinks it (null).
   * False when nothing was written. A GitHub id linked to another account fails on the unique index (code 11000).
   */
  setGithubId?(userId: string, githubId: string | null): Promise<boolean>;
  /**
   * Stores a first password, only while the account has none (no hash, or the GitHub-only placeholder). Checked in the
   * same write so two requests cannot both set one. Keeps the sessions; false when nothing was written.
   */
  setPasswordIfNone(userId: string, passwordHash: string): Promise<boolean>;
  /**
   * An account for someone invited without one (status "invited", not verified, no usable password), holding the hash
   * of its activation token. A concurrent creation for the same email fails on the unique index (code 11000).
   */
  createInvited(data: { name: string; email: string; language?: UserLanguage; tokenHash: string; expiresAt: Date }): Promise<IUser>;
  /** Deletes the account only while it is still invited (never activated); false when nothing was deleted. */
  deleteInvited(userId: string): Promise<boolean>;
  /** A new activation token for an account that is still invited; false when the account is no longer invited. */
  renewActivation(userId: string, tokenHash: string, expiresAt: Date): Promise<boolean>;
  /**
   * Activates an invited account if the token matches and has not expired, in one write: sets the password, marks it
   * active and verified, and removes the token. Returns the account, or null when nothing was activated.
   */
  activateInvited(email: string, tokenHash: string, passwordHash: string, now: Date): Promise<IUser | null>;
  /** The activation state of an account, to tell an expired link (410) from a wrong one; null when there is none. */
  findActivation(email: string): Promise<{ status: UserStatus; tokenHash: string | null; expiresAt: Date | null } | null>;
}
