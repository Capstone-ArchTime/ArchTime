import { LEGACY_USER_ROLES, normalizeLanguage, normalizeUserRole, normalizeViewMode, UserRole, UserStatus, type IUser, type UserLanguage, type ViewMode } from "../../domain/entities/User.js";
import type {
  IUserRepository,
  UserFilter,
} from "../../domain/interfaces/IUserRepository.js";
import type { PaginatedResult } from "../../shared/utils/apiResponse.js";
import { randomBytes } from "node:crypto";
import { GITHUB_ONLY_PASSWORD_PREFIX, INVITED_PASSWORD_PREFIX } from "../../application/use-cases/SignInMethods.js";
import { UserModel } from "../database/models/UserModel.js";

/** The saved view mode, left out when there is none. */
const viewModeOf = (value: unknown): { viewMode?: ViewMode } => {
  const mode = normalizeViewMode(value);
  return mode ? { viewMode: mode } : {};
};

export class MongoUserRepository implements IUserRepository {
  private toEntity(doc: Record<string, unknown>): IUser {
    return {
      id: String(doc._id),
      name: doc.name as string,
      username: doc.username as string | undefined,
      language: normalizeLanguage(doc.language),
      ...viewModeOf(doc.viewMode),
      email: doc.email as string,
      passwordHash: (doc.passwordHash as string) ?? "",
      role: normalizeUserRole(doc.role),
      status: (doc.status as UserStatus) ?? UserStatus.ACTIVE,
      isVerified: (doc.isVerified as boolean) ?? false,
      tokenVersion: (doc.tokenVersion as number) ?? 0,
      createdAt: doc.createdAt as Date,
      updatedAt: doc.updatedAt as Date,
    };
  }

  async findByEmail(email: string): Promise<IUser | null> {
    const doc = await UserModel.findOne({ email }).select("+passwordHash").lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  async findByEmailOrUsername(identifier: string): Promise<IUser | null> {
    const doc = await UserModel.findOne({
      $or: [
        { email: identifier },
        { email: identifier.toLowerCase() },
        { username: identifier },
        { username: identifier.toLowerCase() }
      ],
    }).select("+passwordHash").lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  async findById(id: string): Promise<IUser | null> {
    const doc = await UserModel.findById(id).lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  async create(data: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    status?: UserStatus;
    isVerified?: boolean;
    language?: UserLanguage;
  }): Promise<IUser> {
    const doc = await UserModel.create({
      ...data,
      status: data.status ?? UserStatus.ACTIVE,
      isVerified: data.isVerified ?? false,
    });
    return this.toEntity(doc.toObject() as unknown as Record<string, unknown>);
  }

  async existsByEmail(email: string): Promise<boolean> {
    return !!(await UserModel.exists({ email }));
  }

  async findByGithubId(githubId: string): Promise<Pick<IUser, "id" | "status"> | null> {
    const doc = await UserModel.findOne({ githubId });
    return doc ? { id: String(doc.id ?? doc._id), status: (doc.status as UserStatus) ?? UserStatus.ACTIVE } : null;
  }

  async createGitHubUser(data: { githubId: string; email: string; name: string; passwordHash: string; role: UserRole }): Promise<Pick<IUser, "id"> | null> {
    try {
      const user = await UserModel.create({ ...data, isVerified: true });
      return { id: String(user.id ?? user._id) };
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return null; // duplicate GitHub id or e-mail
      throw error;
    }
  }

  async findPaginated(filter: UserFilter): Promise<PaginatedResult<IUser>> {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.max(1, Math.min(100, filter.limit ?? 10));
    const skip = (page - 1) * limit;

    const query: Record<string, unknown> = {};

    if (filter.role) {
      query.role = filter.role;
    }

    if (filter.status) {
      query.status = filter.status;
    }

    if (filter.search && filter.search.trim()) {
      const escaped = filter.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
      ];
    }

    const [docs, total] = await Promise.all([
      UserModel.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      UserModel.countDocuments(query),
    ]);

    return {
      items: docs.map((doc) => this.toEntity(doc as Record<string, unknown>)),
      total,
    };
  }

  async updateRole(userId: string, role: UserRole): Promise<IUser | null> {
    const doc = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: { role },
        $inc: { tokenVersion: 1 },
      },
      { new: true },
    ).lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  async updateStatus(userId: string, status: UserStatus): Promise<IUser | null> {
    const update: Record<string, unknown> = { $set: { status } };
    if (status === UserStatus.SUSPENDED) {
      update.$inc = { tokenVersion: 1 };
    }
    const doc = await UserModel.findByIdAndUpdate(userId, update, { new: true }).lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  async revokeSessions(userId: string): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
  }

  async existsByUsername(username: string, exceptUserId?: string): Promise<boolean> {
    const query: Record<string, unknown> = { username: username.toLowerCase() };
    if (exceptUserId) query._id = { $ne: exceptUserId };
    return !!(await UserModel.exists(query));
  }

  async updateProfile(userId: string, patch: { name?: string; username?: string | null; language?: UserLanguage; viewMode?: ViewMode }): Promise<IUser | null> {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, 1> = {};
    if (patch.name !== undefined) $set.name = patch.name;
    if (patch.language !== undefined) $set.language = patch.language;
    if (patch.viewMode !== undefined) $set.viewMode = patch.viewMode;
    if (patch.username === null) $unset.username = 1;
    else if (patch.username !== undefined) $set.username = patch.username;
    const update: Record<string, unknown> = {};
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;
    const doc = await UserModel.findByIdAndUpdate(userId, update, { new: true }).lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  /** Rewrites accounts that still hold a retired system role, and ends their sessions so new tokens carry the new role. */
  static async migrateLegacyRoles(): Promise<number> {
    const result = await UserModel.updateMany(
      { role: { $in: LEGACY_USER_ROLES } },
      { $set: { role: UserRole.USER }, $inc: { tokenVersion: 1 } },
    );
    return result.modifiedCount;
  }

  async countByRole(role: UserRole): Promise<number> {
    return UserModel.countDocuments({ role, status: UserStatus.ACTIVE });
  }

  async requestPasswordReset(userId: string, tokenHash: string, now: Date, expiresAt: Date): Promise<boolean> {
    const result = await UserModel.updateOne({ _id: userId, isVerified: true,
      $or: [{ resetRequestedAt: { $exists: false } }, { resetRequestedAt: { $lte: new Date(now.getTime() - 60_000) } }],
    }, { $set: { resetTokenHash: tokenHash, resetExpiresAt: expiresAt, resetRequestedAt: now } });
    return result.modifiedCount === 1;
  }
  async resetPassword(email: string, tokenHash: string, passwordHash: string, now: Date): Promise<boolean> {
    const result = await UserModel.updateOne({ email, isVerified: true, resetTokenHash: tokenHash, resetExpiresAt: { $gt: now } }, {
      $set: { passwordHash }, $inc: { tokenVersion: 1 }, $unset: { resetTokenHash: 1, resetExpiresAt: 1 },
    });
    return result.modifiedCount === 1;
  }
  async clearPasswordReset(userId: string, tokenHash: string): Promise<void> {
    await UserModel.updateOne({ _id: userId, resetTokenHash: tokenHash }, { $unset: { resetTokenHash: 1, resetExpiresAt: 1, resetRequestedAt: 1 } });
  }
  async setVerified(userId: string): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, { isVerified: true });
  }
  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await UserModel.updateOne({ _id: userId }, {
      $set: { passwordHash },
      $inc: { tokenVersion: 1 },
      $unset: { resetTokenHash: 1, resetExpiresAt: 1 },
    });
  }
  async findCredentials(userId: string): Promise<{ passwordHash: string | null; githubId: string | null } | null> {
    const doc = await UserModel.findById(userId).select("passwordHash githubId").lean();
    if (!doc) return null;
    const { passwordHash, githubId } = doc as Record<string, unknown>;
    return { passwordHash: typeof passwordHash === "string" ? passwordHash : null, githubId: typeof githubId === "string" && githubId ? githubId : null };
  }
  async findIdByGithubId(githubId: string): Promise<string | null> {
    const doc = await UserModel.findOne({ githubId }).select("_id").lean();
    return doc ? String((doc as { _id: unknown })._id) : null;
  }
  async setGithubId(userId: string, githubId: string | null): Promise<boolean> {
    const result = githubId
      ? await UserModel.updateOne({ _id: userId, $or: [{ githubId: null }, { githubId: { $exists: false } }, { githubId: "" }] }, { $set: { githubId } })
      : await UserModel.updateOne({ _id: userId, githubId: { $exists: true, $nin: [null, ""] } }, { $unset: { githubId: 1 } });
    return result.modifiedCount === 1;
  }
  async setPasswordIfNone(userId: string, passwordHash: string): Promise<boolean> {
    const result = await UserModel.updateOne({ _id: userId,
      $or: [{ passwordHash: null }, { passwordHash: "" }, { passwordHash: { $regex: `^${GITHUB_ONLY_PASSWORD_PREFIX}` } }],
    }, { $set: { passwordHash }, $unset: { resetTokenHash: 1, resetExpiresAt: 1 } });
    return result.modifiedCount === 1;
  }

  async createInvited(data: { name: string; email: string; language?: UserLanguage; tokenHash: string; expiresAt: Date }): Promise<IUser> {
    const doc = await UserModel.create({
      name: data.name, email: data.email, language: data.language ?? "en", role: UserRole.USER,
      status: UserStatus.INVITED, isVerified: false,
      passwordHash: `${INVITED_PASSWORD_PREFIX}${randomBytes(32).toString("hex")}`,
      activationTokenHash: data.tokenHash, activationExpiresAt: data.expiresAt,
    });
    return this.toEntity(doc.toObject() as unknown as Record<string, unknown>);
  }
  async deleteInvited(userId: string): Promise<boolean> {
    const result = await UserModel.deleteOne({ _id: userId, status: UserStatus.INVITED });
    return result.deletedCount === 1;
  }
  async renewActivation(userId: string, tokenHash: string, expiresAt: Date): Promise<boolean> {
    const result = await UserModel.updateOne({ _id: userId, status: UserStatus.INVITED },
      { $set: { activationTokenHash: tokenHash, activationExpiresAt: expiresAt } });
    return result.matchedCount === 1;
  }
  async activateInvited(email: string, tokenHash: string, passwordHash: string, now: Date): Promise<IUser | null> {
    const doc = await UserModel.findOneAndUpdate(
      { email, status: UserStatus.INVITED, activationTokenHash: tokenHash, activationExpiresAt: { $gt: now } },
      { $set: { passwordHash, status: UserStatus.ACTIVE, isVerified: true }, $unset: { activationTokenHash: 1, activationExpiresAt: 1 } },
      { new: true },
    ).lean();
    return doc ? this.toEntity(doc as Record<string, unknown>) : null;
  }
  async findActivation(email: string): Promise<{ status: UserStatus; tokenHash: string | null; expiresAt: Date | null } | null> {
    const doc = await UserModel.findOne({ email }).select("+activationTokenHash +activationExpiresAt status").lean<{ status: UserStatus; activationTokenHash?: string; activationExpiresAt?: Date }>();
    return doc ? { status: doc.status, tokenHash: doc.activationTokenHash ?? null, expiresAt: doc.activationExpiresAt ?? null } : null;
  }
}
