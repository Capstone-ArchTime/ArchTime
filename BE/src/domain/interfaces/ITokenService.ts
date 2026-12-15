export interface ITokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * Issues and checks the sign-in tokens (JWT in infrastructure). `version` is the user's token version: raising it
 * invalidates every token issued before.
 */
export interface ITokenService {
  generateTokens(userId: string, role: string, version?: number): ITokenPair;
  generateAccessToken(userId: string, role: string, version?: number): string;
  verifyAccessToken(token: string): { userId: string; role: string; version: number };
  verifyRefreshToken(token: string): { userId: string; version: number };
}
