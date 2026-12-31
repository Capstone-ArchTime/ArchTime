import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * TRUST_PROXY: how many reverse proxies sit in front of the server ("1" for one), or "true"/"false". Express uses it to
 * read the real client address (req.ip) from X-Forwarded-For, which the per-IP rate limits count by. Unset means none.
 */
export function parseTrustProxy(raw: string | undefined): number | boolean {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "" || value === "false") return false;
  if (value === "true") return true;
  if (/^\d+$/.test(value)) return Number(value);
  throw new Error(`TRUST_PROXY must be a number of proxy hops, "true" or "false" (got "${raw}").`);
}

/** An address of GitHub: https, or plain http only to this machine and never in production (a stand-in for tests). The client secret and people's tokens are sent there. */
export function parseGitHubUrl(name: string, raw: string | undefined, fallback: string): string {
  const value = raw?.trim() || fallback;
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${name} must be a web address (got "${value}").`); }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error(`${name} must start with https:// (http:// only for this machine, and not in production).`);
  return value.replace(/\/+$/, "");
}

export const env = {
  githubClientId: process.env.GITHUB_CLIENT_ID ?? "",
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
  githubWebUrl: parseGitHubUrl("GITHUB_WEB_URL", process.env.GITHUB_WEB_URL, "https://github.com"),
  githubApiUrl: parseGitHubUrl("GITHUB_API_URL", process.env.GITHUB_API_URL, "https://api.github.com"),
  githubCallbackUrl: process.env.GITHUB_CALLBACK_URL ?? "http://localhost:4000/api/auth/github/callback",
  // Local testing only: lets Swagger UI (served by this back end) finish the GitHub ticket exchange.
  githubExchangeAllowSwagger: process.env.GITHUB_EXCHANGE_ALLOW_SWAGGER === "true",
  port: Number(required("PORT", "4000")),
  mongodbUri: required("MONGODB_URI", "mongodb://localhost:27017/archtime"),
  corsOrigin: required("CORS_ORIGIN", "http://localhost:5173"),
  /** Where coding agents reach this API (written into AGENTS.md). */
  publicApiUrl: process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || "4000"}/api`,

  // JWT
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: required("JWT_EXPIRES_IN", "60m"),
  jwtRefreshExpiresIn: required("JWT_REFRESH_EXPIRES_IN", "7d"),
  // Keys the stored hashes of e-mailed verification codes. Falls back to JWT_SECRET; set it to rotate one without the other.
  otpPepper: process.env.OTP_PEPPER || required("JWT_SECRET"),

  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),

  // Email (Gmail SMTP)
  smtpHost: required("SMTP_HOST", "smtp.gmail.com"),
  smtpPort: Number(required("SMTP_PORT", "587")),
  smtpUser: required("SMTP_USER"),
  smtpPass: required("SMTP_PASS"),
  smtpFrom: required("SMTP_FROM"),

  // Payments (FE-17). A gateway is offered only when its keys are set. Sandbox addresses by default.
  momo: {
    partnerCode: process.env.MOMO_PARTNER_CODE ?? "",
    accessKey: process.env.MOMO_ACCESS_KEY ?? "",
    secretKey: process.env.MOMO_SECRET_KEY ?? "",
    endpoint: process.env.MOMO_ENDPOINT || "https://test-payment.momo.vn",
  },
  vnpay: {
    tmnCode: process.env.VNPAY_TMN_CODE ?? "",
    hashSecret: process.env.VNPAY_HASH_SECRET ?? "",
    payUrl: process.env.VNPAY_PAY_URL || "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html",
    apiUrl: process.env.VNPAY_API_URL || "https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction",
  },
  /** payOS: bank transfer by VietQR into the account linked to the payment channel; open to individuals. */
  payos: {
    clientId: process.env.PAYOS_CLIENT_ID ?? "",
    apiKey: process.env.PAYOS_API_KEY ?? "",
    checksumKey: process.env.PAYOS_CHECKSUM_KEY ?? "",
    endpoint: process.env.PAYOS_ENDPOINT || "https://api-merchant.payos.vn",
  },
  /** A test gateway for demos without merchant accounts; never on in production. */
  billingSimulator: process.env.BILLING_SIMULATOR === "true" && process.env.NODE_ENV !== "production",
  /** Minutes between reconciliations of pending payments with the gateways (0 turns it off). */
  billingReconcileMinutes: Number(process.env.BILLING_RECONCILE_MINUTES ?? "5"),
};
