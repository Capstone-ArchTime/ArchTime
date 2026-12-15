import { randomBytes } from 'node:crypto';
import { UserRole, UserStatus } from '../../domain/entities/User.js';
import type { IUser } from '../../domain/entities/User.js';
import type { IUserRepository } from '../../domain/interfaces/IUserRepository.js';
import type { GitHubIdentity } from '../../domain/interfaces/IGitHubIdentityProvider.js';
import { ConflictError, ForbiddenError } from '../../shared/errors/AppError.js';

export class GitHubLoginUseCase {
  constructor(private readonly users: Pick<IUserRepository, 'findByGithubId' | 'existsByEmail' | 'createGitHubUser'>) {}

  async execute(identity: GitHubIdentity): Promise<string> {
    const existing = await this.users.findByGithubId(identity.id);
    if (existing) return this.signInAs(existing);
    // Never silently link by email: a pre-existing account requires its own login.
    if (await this.users.existsByEmail(identity.email)) {
      throw new ConflictError('An account already uses this email. Sign in with your email and password.');
    }
    const user = await this.users.createGitHubUser({ githubId: identity.id, email: identity.email, name: identity.name,
      passwordHash: `!github-only:${randomBytes(32).toString('hex')}`, role: UserRole.USER });
    if (user) return user.id;
    // Taken in the meantime: by a concurrent sign-in with the same GitHub account, or by an account with this email.
    const concurrent = await this.users.findByGithubId(identity.id);
    if (concurrent) return this.signInAs(concurrent);
    throw new ConflictError('An account already uses this email. Sign in with your email and password.');
  }

  private signInAs(user: Pick<IUser, 'id' | 'status'>): string {
    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenError('Account has been suspended. Please contact administrator.');
    }
    return user.id;
  }
}
