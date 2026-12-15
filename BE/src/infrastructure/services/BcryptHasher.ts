import bcrypt from "bcryptjs";
import type { IPasswordHasher } from "../../domain/interfaces/IPasswordHasher.js";

const SALT_ROUNDS = 12;

export class BcryptHasher implements IPasswordHasher {
  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, SALT_ROUNDS);
  }

  async comparePassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }
}
