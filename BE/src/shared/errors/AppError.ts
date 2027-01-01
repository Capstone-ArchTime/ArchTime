// ── Mã lỗi chuẩn hóa ──────────────────────────────────────────────────────────
// FE dùng code này để phân biệt loại lỗi thay vì parse message text
export type ErrorCode =
  // Auth
  | "INVALID_CREDENTIALS"
  | "TOKEN_EXPIRED"
  | "TOKEN_INVALID"
  | "SESSION_REVOKED"
  | "EMAIL_NOT_VERIFIED"
  | "EMAIL_ALREADY_VERIFIED"
  | "OTP_INVALID"
  | "OTP_EXPIRED"
  | "OTP_LOCKED" // too many wrong guesses on one emailed code: a new code must be requested (HTTP 429)
  | "RESET_TOKEN_INVALID"
  | "RESET_TOKEN_EXPIRED"
  | "ACTIVATION_EXPIRED" // the activation link of an invited account is older than 7 days: ask for a new invitation (HTTP 410)
  // Resource
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "CONFLICT"
  | "DIAGRAM_LOCKED" // a confirmed diagram is edited directly: unconfirm it or propose an architecture change (HTTP 409)
  | "USERNAME_LOCKED" // a username is set once; changing or clearing it afterwards is refused (HTTP 409)
  | "ASSIGNMENT_PAUSED" // a mentor paused the learning path: nothing can be recorded on it until it is resumed (HTTP 409)
  | "INVALID_TRANSITION" // the assignment's state machine has no such move, e.g. pausing a finished path (HTTP 409)
  | "NO_ATTEMPTS_LEFT" // a check question was answered as often as the path allows (HTTP 409)
  // Permission
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "SELF_GRANT_FORBIDDEN" // the actor tried to give themselves a role or a project grant (BR-ACC-01/02/05, HTTP 403)
  | "SELF_APPROVAL_FORBIDDEN" // nobody approves their own architecture change request (BR-ACC-13, HTTP 403)
  | "OWNER_REQUIRED" // an organization project needs an active Org Owner as its owner (BR-ACC-09, HTTP 422)
  | "LAST_OWNER" // the last Org Owner cannot be demoted or removed (HTTP 409)
  | "OWNS_PROJECTS" // an Org Owner who still owns organization projects cannot be demoted or removed: transfer them first (HTTP 409)
  // Input
  | "VALIDATION_ERROR"
  | "BAD_REQUEST"
  | "PAYLOAD_TOO_LARGE"
  // Server
  | "RATE_LIMITED"
  // Plans, AI credit & payments (FE-17)
  | "AI_CREDIT_EXHAUSTED"
  | "AI_UNPRICED_LIMIT" // the month's runs on models without a price are used up: an administrator enters the price (HTTP 402)
  | "PLAN_LIMIT_REACHED"
  | "GATEWAY_UNAVAILABLE"
  | "GATEWAY_ERROR"
  | "AI_UNAVAILABLE" // no AI model can answer until an administrator does something; `reason` says what kind of problem (HTTP 503)
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

// ── Base ──────────────────────────────────────────────────────────────────────
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

/** An error whose `reason` the page acts on: what to say, and whether trying again can help. The message is safe for everybody. */
export class ReasonedError extends AppError {
  constructor(statusCode: number, code: ErrorCode, message: string, public readonly reason: string, public readonly retryAfterSeconds?: number) {
    super(statusCode, code, message);
  }
}

/** The AI provider gave no answer. `reason` says why (LlmErrorKind), so the page can tell a full quota from a slow network. */
export class AiProviderError extends ReasonedError {}

/** No AI model can be asked until an administrator does something. What exactly is wrong is for the log and the admin pages. */
export class AiUnavailableError extends ReasonedError {
  constructor(reason: "model_unavailable" | "model_not_configured") {
    super(503, "AI_UNAVAILABLE", reason === "model_not_configured"
      ? "No AI model is set up on this server. Ask a system administrator to add one."
      : "The AI model cannot be used right now. Ask a system administrator to check the AI model settings.", reason);
  }
}

/** A stored token that the server can no longer decrypt: it has to be entered again. */
export class CredentialUnreadableError extends ReasonedError {
  constructor(message: string) { super(409, "CONFLICT", message, "credential_unreadable"); }
}

/** A decision that does not fit what is stored now. `reason` says how, `requires` what the person has to agree to first. */
export class DecisionConflictError extends AppError {
  constructor(message: string, public readonly reason: string, public readonly requires?: string[]) {
    super(409, "CONFLICT", message);
  }
}

// ── 400 ───────────────────────────────────────────────────────────────────────
export class BadRequestError extends AppError {
  constructor(message = "Bad request", code: ErrorCode = "BAD_REQUEST") {
    super(400, code, message);
  }
}

export class ValidationError extends AppError {
  public readonly fields?: Record<string, string>;
  constructor(message = "Validation failed", fields?: Record<string, string>) {
    super(400, "VALIDATION_ERROR", message);
    this.fields = fields;
  }
}

// ── 401 ───────────────────────────────────────────────────────────────────────
export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized", code: ErrorCode = "UNAUTHORIZED") {
    super(401, code, message);
  }
}

// ── 403 ───────────────────────────────────────────────────────────────────────
export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code: ErrorCode = "FORBIDDEN") {
    super(403, code, message);
  }
}

// ── 404 ───────────────────────────────────────────────────────────────────────
export class NotFoundError extends AppError {
  constructor(message = "Not found", code: ErrorCode = "NOT_FOUND") {
    super(404, code, message);
  }
}

// ── 410 ───────────────────────────────────────────────────────────────────────
/** What the request points at existed but is no longer usable (an expired activation link). */
export class GoneError extends AppError {
  constructor(message = "Gone", code: ErrorCode = "NOT_FOUND") {
    super(410, code, message);
  }
}

// ── 422 ───────────────────────────────────────────────────────────────────────
/** The request is well formed but a business precondition is missing (for example an owner to give a project to). */
export class UnprocessableEntityError extends AppError {
  constructor(message = "Unprocessable entity", code: ErrorCode = "VALIDATION_ERROR") {
    super(422, code, message);
  }
}

// ── 429 ───────────────────────────────────────────────────────────────────────
/** A rate limit was hit. The error handler sends it as 429 with a Retry-After header and `retryAfterSeconds` in the body. */
export class TooManyRequestsError extends AppError {
  public readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, message?: string) {
    const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
    super(429, "RATE_LIMITED", message ?? `Too many requests. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`);
    this.retryAfterSeconds = seconds;
  }
}

// ── 503 ───────────────────────────────────────────────────────────────────────
/** The server has as much of this work as it can take now. Sent as 503 with a Retry-After header and `retryAfterSeconds` in the body. */
export class BusyError extends AppError {
  public readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds: number) {
    super(503, "SERVICE_UNAVAILABLE", message);
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

/** The person stopped waiting (closed the page, pressed Stop). Nobody is there to read an answer, so none is saved; what the AI provider had already answered is still recorded and charged, once. */
export class CancelledError extends AppError {
  constructor() {
    super(499, "BAD_REQUEST", "The request was cancelled.");
  }
}

// ── 409 ───────────────────────────────────────────────────────────────────────
export class ConflictError extends AppError {
  constructor(message = "Resource already exists", code: ErrorCode = "ALREADY_EXISTS") {
    super(409, code, message);
  }
}
