import mongoose, { type Document, type Model, Schema } from "mongoose";
import { LEGACY_USER_ROLES, USER_LANGUAGES, VIEW_MODES, UserRole, UserStatus, type IUser } from "../../../domain/entities/User.js";

export interface IUserDocument extends Omit<IUser, "id">, Document {
  resetTokenHash?: string;
  resetExpiresAt?: Date;
  resetRequestedAt?: Date;
  activationTokenHash?: string;
  activationExpiresAt?: Date;
}

const UserSchema = new Schema<IUserDocument>(
  {
    name: { type: String, required: true, trim: true },
    username: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    githubId: { type: String, unique: true, sparse: true },
    role: {
      type: String,
      // Legacy values stay valid until MongoUserRepository.migrateLegacyRoles() rewrites them on boot.
      enum: [...Object.values(UserRole), ...LEGACY_USER_ROLES],
      default: UserRole.USER,
    },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      default: UserStatus.ACTIVE,
    },
    tokenVersion: { type: Number, default: 0 },
    resetTokenHash: { type: String, select: false },
    resetExpiresAt: { type: Date, select: false },
    resetRequestedAt: { type: Date, select: false },
    // Invited accounts (status "invited"): a SHA-256 hash of the emailed activation token and when it stops working.
    activationTokenHash: { type: String, select: false },
    activationExpiresAt: { type: Date, select: false },
    isVerified: { type: Boolean, default: false },
    language: { type: String, enum: [...USER_LANGUAGES], default: "en" },
    // No default: an account that never chose gets the mode that fits its role in each workspace.
    viewMode: { type: String, enum: [...VIEW_MODES] },
  },
  {
    timestamps: true,
    toJSON: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      transform(_doc, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
      },
    },
  },
);

export const UserModel: Model<IUserDocument> = mongoose.model<IUserDocument>(
  "User",
  UserSchema,
);
