// What does not fit beside each other on a small server. Mining reads a repository in a process of its own and LibreOffice converts a
// document in another; each takes some hundred MB, and with the server they are more than 512 MB. Where there is less than 1 GB for all
// of them, only one of the two works at a time: a document is asked for again a little later, and a mining job waits its turn.

const SMALL_MACHINE_BYTES = 1024 ** 3;
/** Less than 1 GB for this server, as its container or service says. */
export const smallMachine = (memory: number = process.constrainedMemory?.() ?? 0) => memory > 0 && memory < SMALL_MACHINE_BYTES;
/** ARCHTIME_ONE_HEAVY_JOB=on or off decides it; otherwise the size of the machine does. */
export const oneAtATime = (env: NodeJS.ProcessEnv = process.env, memory?: number): boolean =>
  env.ARCHTIME_ONE_HEAVY_JOB === "on" || (env.ARCHTIME_ONE_HEAVY_JOB !== "off" && smallMachine(memory));

export class HeavyWork {
  private mining = 0;
  private conversions = 0;
  /** A mining job found conversions under way: the next document lets it go first, so that it starts some time. */
  private miningWaits = false;
  /** Called when the last conversion ended and a mining job waits. */
  onFree: (() => void) | null = null;

  constructor(private readonly oneOnly: () => boolean = () => oneAtATime()) {}

  mayConvert(): boolean { return !this.oneOnly() || (!this.mining && !this.miningWaits); }
  /** Whether a mining job may start now; if not, `onFree` says when to ask again. */
  mayMine(): boolean {
    this.miningWaits = this.oneOnly() && this.conversions > 0;
    return !this.miningWaits;
  }
  /** Counts work that has begun; what it returns ends it, once. */
  begin(kind: "mining" | "conversion"): () => void {
    if (kind === "mining") { this.mining++; this.miningWaits = false; } else this.conversions++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      if (kind === "mining") { this.mining--; return; }
      this.conversions--;
      if (!this.conversions && this.miningWaits) { this.miningWaits = false; this.onFree?.(); }
    };
  }
}

/** The one of this server. */
export const heavyWork = new HeavyWork();
