/**
 * System-level roles. Everything else a user may do comes from their organization and project roles.
 * USER keeps the stored value "developer-analyst" so existing accounts and clients keep working.
 */
export enum UserRole {
  USER = "developer-analyst",
  SYSTEM_ADMINISTRATOR = "system-administrator",
}

/** "project-maintainer" used to be a system role; project managers are now a per-project role. */
export const LEGACY_USER_ROLES: readonly string[] = ["project-maintainer"];

export function normalizeUserRole(value: unknown): UserRole {
  return value === UserRole.SYSTEM_ADMINISTRATOR ? UserRole.SYSTEM_ADMINISTRATOR : UserRole.USER;
}

export enum UserStatus {
  ACTIVE = "active",
  SUSPENDED = "suspended",
  /**
   * Created by an organization invitation for someone without an account (CF-05, US-ORG-02). Cannot sign in until the
   * person activates it with the emailed link (7 days) and chooses a password.
   */
  INVITED = "invited",
}

/** Languages the interface, e-mails and reports can be in. English is the default. */
export const USER_LANGUAGES = ["en", "vi"] as const;
export type UserLanguage = (typeof USER_LANGUAGES)[number];

export function normalizeLanguage(value: unknown): UserLanguage {
  return value === "vi" ? "vi" : "en";
}

/** How much of the architecture pages the account wants: the essentials, or every analyst detail. */
export const VIEW_MODES = ["simple", "expert"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

/** A saved view mode, or null when the account never chose one (the page then picks by the role in the workspace). */
export function normalizeViewMode(value: unknown): ViewMode | null {
  return value === "simple" || value === "expert" ? value : null;
}

export interface IUser {
  id: string;
  name: string;
  username?: string;
  /** The account's language for the interface, e-mails and reports. */
  language?: UserLanguage;
  /** Simple or expert architecture pages; absent until the person chooses. */
  viewMode?: ViewMode;
  email: string;
  passwordHash: string;
  githubId?: string;
  role: UserRole;
  status: UserStatus;
  isVerified: boolean;
  tokenVersion?: number;
  createdAt: Date;
  updatedAt: Date;
}
