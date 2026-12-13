import { UserStatus } from "../../domain/entities/User.js";
import type { IUserRepository } from "../../domain/interfaces/IUserRepository.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { NotFoundError, UnauthorizedError } from "../../shared/errors/AppError.js";

export class RefreshTokenUseCase {
  constructor(
    private readonly userRepo: IUserRepository,
    private readonly jwtService: JwtTokenService,
  ) {}

  async execute(input: {
    refreshToken: string;
  }): Promise<{ accessToken: string }> {
    const { userId, version } = this.jwtService.verifyRefreshToken(input.refreshToken);

    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new NotFoundError("User associated with this token no longer exists.");
    }

    if (!user.isVerified || version !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedError("Session revoked. Please sign in again.");
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new UnauthorizedError("Account has been suspended.");
    }
    if (user.status === UserStatus.INVITED) {
      throw new UnauthorizedError("Account is not active.");
    }

    const accessToken = this.jwtService.generateAccessToken(user.id, user.role, user.tokenVersion ?? 0);
    return { accessToken };
  }
}
