/** Hashes passwords and checks a password against a stored hash (bcrypt in infrastructure). */
export interface IPasswordHasher {
  hashPassword(password: string): Promise<string>;
  comparePassword(password: string, hash: string): Promise<boolean>;
}
