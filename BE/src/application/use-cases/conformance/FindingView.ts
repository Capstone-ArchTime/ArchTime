import { recurrenceOf, resolutionStatusOf, type FindingRecurrence, type IConformanceFinding, type ResolutionStatus } from "../../../domain/entities/ConformanceFinding.js";

// What the API says about a finding besides what is stored: where it stands, who is to fix it, and where to look on
// GitHub. ArchTime does not read, open or block pull requests; review and merge happen on GitHub, and these links lead there.

const GITHUB_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
const HASH = /^[0-9a-f]{7,64}$/i;

/** "https://github.com/owner/repo" for a GitHub repository, built from its two names only; null for anything else. */
export function githubRepository(repoUrl: string | null | undefined): string | null {
  let url: URL;
  try { url = new URL(repoUrl ?? ""); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com" || url.port) return null;
  const [owner, name, ...rest] = url.pathname.replace(/\/+$/, "").replace(/\.git$/i, "").split("/").slice(1);
  return owner && name && !rest.length && GITHUB_NAME.test(owner) && GITHUB_NAME.test(name) ? `https://github.com/${owner}/${name}` : null;
}

export const githubCommit = (repository: string | null, hash: string | null | undefined): string | null =>
  (repository && hash && HASH.test(hash) ? `${repository}/commit/${hash}` : null);

export interface FindingView extends Omit<IConformanceFinding, "recurredFiles" | "notifiedTo" | "notifyClaim" | "countedAt"> {
  /** A fix asked for on a branch that was gone once the branch was merged, at `resolvedByHash`. */
  resolvedAtMerge: boolean;
  /** Null unless the problem had been resolved and is back. */
  recurrence: FindingRecurrence | null;
  resolutionStatus: ResolutionStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  commitUrl: string | null;
  resolvedByUrl: string | null;
}

export class FindingPresenter {
  /** `names`: account ids to names. */
  constructor(private readonly names: (userIds: string[]) => Promise<ReadonlyMap<string, string>>) {}

  /** `people` false (a visitor of a public workspace): who was asked is left out. */
  async present(findings: IConformanceFinding[], context: { repoUrl?: string | null; people: boolean }): Promise<FindingView[]> {
    const repository = githubRepository(context.repoUrl);
    const assignee = (f: IConformanceFinding) => (context.people && f.decision?.kind === "fix" ? f.decision.assigneeId ?? null : null);
    const ids = [...new Set(findings.map(assignee).filter((id): id is string => !!id))];
    const names = ids.length ? await this.names(ids) : new Map<string, string>();
    return findings.map(f => {
      const id = assignee(f);
      const { assigneeId: _hidden, ...decision } = f.decision ?? {};
      const { recurredFiles: _files, notifiedTo: _told, notifyClaim: _claim, countedAt: _counted, ...shown } = f;
      return {
        ...shown, resolvedAtMerge: !!f.resolvedAtMerge, recurrence: recurrenceOf(f),
        decision: f.decision && !context.people ? decision as IConformanceFinding["decision"] : f.decision,
        resolutionStatus: resolutionStatusOf(f), assigneeId: id, assigneeName: id ? names.get(id) ?? null : null,
        commitUrl: githubCommit(repository, f.snapshotHash), resolvedByUrl: githubCommit(repository, f.resolvedByHash),
      };
    });
  }
}
