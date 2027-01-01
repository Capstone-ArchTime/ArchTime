import { gitErrorCode, JobFailure, REMOTE_FAILURE } from "../../domain/mining/jobFailure.js";

// Running the two Git commands that talk to another machine (clone and fetch): each has an end, only a passing network
// problem is tried again, and a stop reaches a command that is under way.

const whole = (value: string | undefined, fallback: number, least: number) => {
  const n = Number(value);
  return value !== undefined && value.trim() !== "" && Number.isFinite(n) && n >= least ? n : fallback;
};

export interface RemoteLimits {
  /** Nothing received for this long: the connection is taken as dead. */
  idleMs: number;
  /** The longest one command may take, however busy. */
  totalMs: number;
  /** Waits before each further try; its length is how many there are. */
  waitsMs: number[];
}
export const remoteLimits = (env: NodeJS.ProcessEnv = process.env): RemoteLimits => ({
  idleMs: whole(env.MINING_GIT_IDLE_SECONDS, 120, 1) * 1000,
  totalMs: whole(env.MINING_GIT_TIMEOUT_MINUTES, 60, 0.01) * 60_000,
  waitsMs: [2_000, 10_000],
});

/** Git's own guard, for the helper process that a kill of `git` may leave behind (Windows): it ends by itself. */
export const slowTransferConfig = (limits: RemoteLimits) => ["http.lowSpeedLimit=1", `http.lowSpeedTime=${Math.max(1, Math.round(limits.idleMs / 1000))}`];

// simple-git guards every GIT_* variable and the ones that make git run another program (EDITOR, PAGER, askpass...):
// passed explicitly they reject the command unless allowed. The server's own (an IDE's GIT_ASKPASS, for instance) are
// left out; only the two set here are allowed.
const GIT_GUARDED_ENV = /^(git_.*|editor|visual|pager|prefix|ssh_askpass)$/i;
export const GIT_ENV_ALLOWED = ['GIT_ALLOW_PROTOCOL', 'GIT_TERMINAL_PROMPT'];
export const gitSafeEnv = () => Object.fromEntries(
  Object.entries(process.env).filter(([k, v]) => v !== undefined && !GIT_GUARDED_ENV.test(k)),
) as Record<string, string>;

export interface RemoteCall {
  limits: RemoteLimits;
  /** Throws when the job was asked to stop; asked all the time while the command runs. */
  checkCancel(): void;
  /** Before each further try, and after what the failed one left was cleared. */
  onRetry?(attempt: number, of: number): Promise<void>;
  sleep?(ms: number): Promise<void>;
}
const POLL_MS = 250;

/** One command with an end. `run` gets the signal that stops it. */
async function once(run: (signal: AbortSignal) => Promise<unknown>, { limits, checkCancel }: RemoteCall): Promise<void> {
  const control = new AbortController();
  let stopped: unknown, late = false;
  const started = Date.now();
  const timer = setInterval(() => {
    if (control.signal.aborted) return;
    try { checkCancel(); } catch (error) { stopped = error; control.abort(); return; }
    if (Date.now() - started > limits.totalMs) { late = true; control.abort(); }
  }, Math.min(POLL_MS, limits.totalMs));
  try {
    await run(control.signal);
  } catch (error) {
    if (stopped) throw stopped;
    if (late) throw new JobFailure("timeout", REMOTE_FAILURE.timeout!);
    if (error instanceof JobFailure) throw error;
    // simple-git's own guard on silence ("block timeout reached"): the same dead connection as Git's "operation too slow".
    const text = String((error as Error)?.message ?? error);
    const code = /block timeout reached/i.test(text) ? "network" : gitErrorCode(text);
    throw REMOTE_FAILURE[code] ? new JobFailure(code, REMOTE_FAILURE[code]) : error;
  } finally {
    clearInterval(timer);
  }
}

/** Runs it, and again after a passing network problem, a few times at most. A refused credential is never sent twice. */
export async function callRemote(run: (signal: AbortSignal) => Promise<unknown>, call: RemoteCall): Promise<void> {
  const sleep = call.sleep ?? (ms => new Promise<void>(resolve => { setTimeout(resolve, ms); }));
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(run, call);
    } catch (error) {
      if (!(error instanceof JobFailure) || error.code !== "network" || attempt >= call.limits.waitsMs.length) throw error;
      await call.onRetry?.(attempt + 2, call.limits.waitsMs.length + 1);
      for (let left = call.limits.waitsMs[attempt]; left > 0; left -= POLL_MS) { call.checkCancel(); await sleep(Math.min(left, POLL_MS)); }
      call.checkCancel();
    }
  }
}
