// Why a mining job failed, as a code the pages can explain, and whether the same job may simply be started again.

export const JOB_ERROR_CODES = ["network", "timeout", "auth", "not_found", "disk", "memory", "stalled", "interrupted", "other"] as const;
export type JobErrorCode = (typeof JOB_ERROR_CODES)[number];

/** Failures that may be over the next time, with nothing changed. The others need someone to do something first. */
const PASSING: ReadonlySet<JobErrorCode> = new Set(["network", "timeout", "stalled", "interrupted"]);
export const isRetryable = (code: JobErrorCode): boolean => PASSING.has(code);

/** A running job that says nothing for this long is taken as stuck (MINING_STALL_MINUTES). Clone, fetch and every commit report. */
export const stallLimitMs = (env: Record<string, string | undefined> = process.env): number => (Number(env.MINING_STALL_MINUTES) > 0 ? Number(env.MINING_STALL_MINUTES) : 20) * 60_000;

export class JobFailure extends Error {
  constructor(readonly code: JobErrorCode, message: string, readonly retryable: boolean = isRetryable(code)) { super(message); }
}

// Git answers in words only (LC_ALL=C keeps them English). The order matters: a refused credential often ends with "the
// remote end hung up" too, and must never be read as a network problem, which is tried again.
const WORDS: [JobErrorCode, RegExp][] = [
  ["auth", /authentication failed|could not read (username|password)|terminal prompts disabled|invalid (username|credentials)|returned error: 40[13]\b|HTTP 40[13]\b|permission denied|access denied|bad credentials/i],
  ["not_found", /repository .{0,300}not found|returned error: (404|410)\b|HTTP 404\b|does not appear to be a git repository|repository .{0,300}does not exist/i],
  ["disk", /no space left|ENOSPC|disk quota|not enough space|disk full/i],
  ["network", /could not resolve|name resolution|failed to connect|couldn't connect|unable to connect|connection (was )?(reset|refused|timed out|closed|aborted)|network is unreachable|operation (too slow|timed out)|timed out|early EOF|unexpected disconnect|remote end hung up|returned error: (408|425|429|5\d\d)\b|SSL_ERROR_SYSCALL|SSL connect error|TLS connection|HTTP\/2 stream|transfer closed|bytes missing|\bcurl (5|6|7|16|18|28|35|52|55|56|92)\b|empty reply|recv failure|send failure|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENETUNREACH/i],
];

export function gitErrorCode(text: string): JobErrorCode {
  return WORDS.find(([, words]) => words.test(text))?.[0] ?? "other";
}

/** What to say for a failure of the remote; nothing of Git's own text, which can quote the address and the machine's paths. */
export const REMOTE_FAILURE: Partial<Record<JobErrorCode, string>> = {
  network: "The repository host could not be reached. The commits mined so far are kept: try again in a few minutes.",
  timeout: "Reading the repository took too long and was stopped. The commits mined so far are kept: try again later.",
  auth: "The repository host refused the access. Check that the access token is still valid and may read this repository.",
  not_found: "The repository was not found. Check its address, or give an access token when it is private.",
  disk: "The server has no disk space left for this repository. The commits mined so far are kept. Ask an administrator to free some space.",
};
