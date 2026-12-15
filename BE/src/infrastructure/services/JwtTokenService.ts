import jwt from "jsonwebtoken";
import type { ITokenPair, ITokenService } from "../../domain/interfaces/ITokenService.js";
import { UnauthorizedError } from "../../shared/errors/AppError.js";

interface AccessTokenPayload {
  sub: string;
  version?: number;
  role: string;
  type: "access";
}

interface RefreshTokenPayload {
  sub: string;
  version?: number;
  type: "refresh";
}

export class JwtTokenService implements ITokenService {
  constructor(
    private readonly secret: string,
    private readonly accessExpiresIn: string,
    private readonly refreshExpiresIn: string,
  ) {}

  generateTokens(userId: string, role: string, version = 0): ITokenPair {
    return {
      accessToken: this.generateAccessToken(userId, role, version),
      refreshToken: this.signRefreshToken(userId, version),
    };
  }

  generateAccessToken(userId: string, role: string, version = 0): string {
    const payload: AccessTokenPayload = { sub: userId, role, type: "access", version };
    return jwt.sign(payload, this.secret, {
      expiresIn: this.accessExpiresIn as jwt.SignOptions["expiresIn"],
    });
  }

  private signRefreshToken(userId: string, version = 0): string {
    const payload: RefreshTokenPayload = { sub: userId, type: "refresh", version };
    return jwt.sign(payload, this.secret, {
      expiresIn: this.refreshExpiresIn as jwt.SignOptions["expiresIn"],
    });
  }

  verifyAccessToken(token: string): { userId: string; role: string; version: number } {
    try {
      const payload = jwt.verify(token, this.secret) as AccessTokenPayload;
      if (payload.type !== "access") throw new UnauthorizedError("Invalid token type");
      return { userId: payload.sub, role: payload.role, version: payload.version ?? 0 };
    } catch {
      throw new UnauthorizedError("Invalid or expired access token");
    }
  }

  verifyRefreshToken(token: string): { userId: string; version: number } {
    try {
      const payload = jwt.verify(token, this.secret) as RefreshTokenPayload;
      if (payload.type !== "refresh") throw new UnauthorizedError("Invalid token type");
      return { userId: payload.sub, version: payload.version ?? 0 };
    } catch {
      throw new UnauthorizedError("Invalid or expired refresh token");
    }
  }
}
