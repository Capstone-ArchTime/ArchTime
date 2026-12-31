import { randomUUID } from "node:crypto";
import type { IConformanceFinding } from "../../../domain/entities/ConformanceFinding.js";
import type { UserLanguage } from "../../../domain/entities/User.js";
import type { ConformanceWait, IConformanceRepository } from "../../../domain/interfaces/IConformanceRepository.js";
import { ConflictError } from "../../../shared/errors/AppError.js";
import { onFindings, type CheckConformanceUseCase, type ResolvedProblem } from "./ConformanceUseCases.js";

// After every fetch or mine the conformance check runs on its own, and the people who answer for the architecture hear
// about what is new: one e-mail per project and run (RF-29, BR-34). It goes to the active project managers, and in a
// personal workspace to its owner; the owner of an organization gets it only when named project manager (BR-ACC-12).
// Only what the default branch still has is told, with commit messages apart from it (IConformanceRepository). Each
// person gets a finding once: those who did are kept with it, and a send that failed is tried again for them alone.

/** `userId` is the account, for the in-app notification (the bell) that goes with the e-mail. */
export interface Recipient { email: string; name: string; language?: UserLanguage; userId?: string }

export interface NotifierDirectory {
  projectName(projectId: string): Promise<string | null>;
  /** Active, verified people who must hear about findings: the project managers, and the owner of a personal workspace. */
  recipients(projectId: string): Promise<Recipient[]>;
}

export interface NotificationMail { subject: string; html: string; text: string }
export type SendMail = (to: string, mail: NotificationMail) => Promise<void>;

const MAX_LISTED = 10;
const TYPE_LABEL: Record<UserLanguage, Record<IConformanceFinding["type"], string>> = {
  en: {
    "forbidden-dependency": "Forbidden dependency",
    "missing-required-dependency": "Missing required dependency",
    "undeclared-dependency": "Undeclared dependency",
    convention: "Commit convention",
  },
  vi: {
    "forbidden-dependency": "Phụ thuộc bị cấm",
    "missing-required-dependency": "Thiếu phụ thuộc bắt buộc",
    "undeclared-dependency": "Phụ thuộc chưa khai báo",
    convention: "Quy ước commit",
  },
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The e-mail's sentences in each language. English keeps the wording the e-mail had before. */
const MAIL_TEXT = {
  en: {
    convention: "The commit does not follow the commit convention",
    forbidden: (pair: string, rule: string | null) => `${pair} is forbidden${rule ? ` by "${rule}"` : ""}`,
    missing: (pair: string, rule: string | null) => `${pair} is required${rule ? ` by "${rule}"` : ""} but missing`,
    undeclared: (pair: string) => `${pair} is not in the confirmed diagram`,
    subject: (n: number, project: string) => `ArchTime — ${plural(n, "new conformance finding")} in ${project}`,
    moreFiles: (n: number) => ` and ${n} more`,
    commit: (hash: string, earlier: number) => `commit ${hash}${earlier > 0 ? ` (and ${earlier} earlier)` : ""}`,
    files: "files",
    severity: (s: string) => s,
    more: (n: number) => `and ${n} more`,
    intro: (project: string, n: number, errors: number) => `The conformance check of ${project} found ${plural(n, "new problem")} (${plural(errors, "error")}) where the code departs from the confirmed component diagram.`,
    review: "Review and decide",
    reviewLink: "Review and decide in ArchTime",
    now: (hash: string) => `Checked up to commit ${hash} of the default branch, the newest one ArchTime has read: a dependency listed here is in the code there.`,
    message: "This one is about the message of that commit, not about the code as it is now.",
    open: "Open",
    why: (project: string) => `You get this because you manage ${project}. Each finding is e-mailed once.`,
    yourProject: "your project",
  },
  vi: {
    convention: "Commit không theo quy ước commit",
    forbidden: (pair: string, rule: string | null) => `${pair} bị cấm${rule ? ` bởi "${rule}"` : ""}`,
    missing: (pair: string, rule: string | null) => `${pair} là bắt buộc${rule ? ` theo "${rule}"` : ""} nhưng đang thiếu`,
    undeclared: (pair: string) => `${pair} không có trong sơ đồ đã xác nhận`,
    subject: (n: number, project: string) => `ArchTime — ${n} phát hiện tuân thủ mới trong ${project}`,
    moreFiles: (n: number) => ` và ${n} tệp nữa`,
    commit: (hash: string, earlier: number) => `commit ${hash}${earlier > 0 ? ` (và ${earlier} commit trước đó)` : ""}`,
    files: "tệp",
    severity: (s: string) => (s === "error" ? "lỗi" : s === "warning" ? "cảnh báo" : s),
    more: (n: number) => `và ${n} mục nữa`,
    intro: (project: string, n: number, errors: number) => `Kiểm tra tuân thủ của ${project} phát hiện ${n} vấn đề mới (${errors} lỗi) ở những chỗ mã nguồn lệch khỏi sơ đồ thành phần đã xác nhận.`,
    review: "Xem và quyết định",
    reviewLink: "Xem và quyết định trong ArchTime",
    now: (hash: string) => `Đã kiểm tra tới commit ${hash} của nhánh mặc định, commit mới nhất ArchTime đã đọc: phụ thuộc nêu ở đây có trong mã nguồn tại đó.`,
    message: "Mục này nói về nội dung commit đó, không phải về mã nguồn hiện tại.",
    open: "Mở",
    why: (project: string) => `Bạn nhận email này vì bạn quản lý ${project}. Mỗi phát hiện chỉ được gửi một lần.`,
    yourProject: "dự án của bạn",
  },
} as const;
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** One line per problem: the same finding in several commits is one problem, shown with its newest commit. */
export function summarize(findings: IConformanceFinding[]) {
  const byKey = new Map<string, { finding: IConformanceFinding; commits: number }>();
  for (const f of findings) {
    const seen = byKey.get(f.key);
    if (!seen) byKey.set(f.key, { finding: f, commits: 1 });
    else {
      seen.commits++;
      if (new Date(f.commitDate) > new Date(seen.finding.commitDate)) seen.finding = f;
    }
  }
  return [...byKey.values()].sort((a, b) =>
    (a.finding.severity === b.finding.severity ? 0 : a.finding.severity === "error" ? -1 : 1) || a.finding.key.localeCompare(b.finding.key));
}

function describe(f: IConformanceFinding, language: UserLanguage): string {
  const t = MAIL_TEXT[language];
  // A convention finding carries its whole sentence (commitConvention.ts).
  if (f.type === "convention") return f.ruleName ?? t.convention;
  const pair = `${f.sourceName} → ${f.targetName}`;
  if (f.type === "forbidden-dependency") return t.forbidden(pair, f.ruleName ?? null);
  if (f.type === "missing-required-dependency") return t.missing(pair, f.ruleName ?? null);
  return t.undeclared(pair);
}

/** `head`: the short hash of the commit the findings still hold for. `linkOf`: where one finding is shown. */
export function buildFindingsMail(projectName: string, findings: IConformanceFinding[], link: string, language: UserLanguage = "en",
  { head, linkOf }: { head?: string | null; linkOf?: (findingId: string) => string } = {}): NotificationMail {
  const t = MAIL_TEXT[language];
  const labels = TYPE_LABEL[language];
  const problems = summarize(findings);
  const errors = problems.filter(p => p.finding.severity === "error").length;
  const subject = t.subject(problems.length, projectName);
  const line = (p: ReturnType<typeof summarize>[number]) => {
    const files = p.finding.files.slice(0, 3).join(", ") + (p.finding.files.length > 3 ? t.moreFiles(p.finding.files.length - 3) : "");
    const where = t.commit(p.finding.snapshotHash, p.commits - 1);
    const url = linkOf?.(p.finding.id) ?? null, note = p.finding.type === "convention" ? t.message : null;
    return { url, note, text: `[${t.severity(p.finding.severity)}] ${labels[p.finding.type]}: ${describe(p.finding, language)} — ${where}${files ? `; ${t.files}: ${files}` : ""}${note ? `. ${note}` : ""}${url ? `\n  ${url}` : ""}`, files, where };
  };
  const listed = problems.slice(0, MAX_LISTED);
  const more = problems.length - listed.length;
  const intro = t.intro(projectName, problems.length, errors);
  const state = head && problems.some(p => p.finding.type !== "convention") ? t.now(head) : null;
  const text = [intro, ...(state ? [state] : []), "", ...listed.map(p => `- ${line(p).text}`), ...(more > 0 ? [`- ${t.more(more)}`] : []), "", `${t.review}: ${link}`].join("\n");
  const html = `<p>${escape(intro)}</p>${state ? `\n<p>${escape(state)}</p>` : ""}
<ul>${listed.map(p => {
    const l = line(p);
    return `<li><strong>${escape(t.severity(p.finding.severity))}</strong> · ${escape(labels[p.finding.type])}: ${escape(describe(p.finding, language))}<br><small>${escape(l.where)}${l.files ? ` · ${escape(l.files)}` : ""}${l.note ? ` · ${escape(l.note)}` : ""}</small>${l.url ? ` · <a href="${escape(l.url)}">${t.open}</a>` : ""}</li>`;
  }).join("")}${more > 0 ? `<li>${t.more(more)}</li>` : ""}</ul>
<p><a href="${escape(link)}">${t.reviewLink}</a></p>
<p><small>${escape(t.why(projectName))}</small></p>`;
  return { subject, html, text };
}

export class FindingNotifier {
  constructor(
    private readonly store: Pick<IConformanceRepository, "claimUnnotified" | "settleClaim" | "head" | "waiting">,
    private readonly directory: NotifierDirectory,
    private readonly send: SendMail,
    private readonly appUrl: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * E-mails what is new, to each person what they have not had yet. Returns how many findings were reported, to how many
   * of how many people who were still to be told: `recipients` 0 means nobody could be told, `sent` below `recipients`
   * that the findings are given back for the others, for the next try. `waiting` is there while nothing can be said about
   * the code (ConformanceWait): the check that is still to come tells it.
   */
  async notify(projectId: string): Promise<{ findings: number; problems: number; sent: number; recipients: number; waiting?: ConformanceWait }> {
    const claim = randomUUID();
    const { findings, wait } = await onFindings(projectId, async () => ({ findings: await this.store.claimUnnotified(projectId, this.now(), claim), wait: await this.store.waiting?.(projectId) }));
    const waiting = wait ? { waiting: wait } : {};
    if (!findings.length) return { findings: 0, problems: 0, sent: 0, recipients: 0, ...waiting };
    // What the e-mail lists: the same finding in several commits is one problem.
    const problems = summarize(findings).length;
    const told: string[] = [];
    let done = false;
    try {
      const [name, recipients, head] = await Promise.all([this.directory.projectName(projectId), this.directory.recipients(projectId), this.store.head(projectId)]);
      const missing = recipients.map(r => ({ r, news: findings.filter(f => !f.notifiedTo?.includes(idOf(r))) })).filter(m => m.news.length);
      // Everybody who is to hear about these has: the one it could not be sent to is no longer among them.
      if (recipients.length && !missing.length) { done = true; return { findings: 0, problems: 0, sent: 0, recipients: 0, ...waiting }; }
      const page = `${this.appUrl.replace(/\/+$/, "")}/project-maintainer/conformance?project=${encodeURIComponent(projectId)}`;
      const linkOf = (id: string) => `${page}&finding=${encodeURIComponent(id)}`;
      // One e-mail per language and list of findings, each person getting theirs.
      const mails = new Map<string, NotificationMail>();
      const mailFor = (language: UserLanguage = "en", news: IConformanceFinding[]) => {
        const key = [language, ...news.map(f => f.id)].join(" ");
        if (!mails.has(key)) {
          const shown = summarize(news), code = shown.some(p => p.finding.type !== "convention");
          const link = shown.length === 1 ? linkOf(shown[0].finding.id) : head && code ? `${page}&snapshotId=${encodeURIComponent(head.snapshotId)}` : page;
          mails.set(key, buildFindingsMail(name ?? MAIL_TEXT[language].yourProject, news, link, language, { head: head?.snapshotHash, linkOf }));
        }
        return mails.get(key)!;
      };
      const results = await Promise.allSettled(missing.map(async ({ r, news }) => this.send(r.email, mailFor(r.language, news))));
      results.forEach((result, i) => { if (result.status === "fulfilled") told.push(idOf(missing[i].r)); });
      const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failed) {
        const reason = failed.reason;
        console.warn(`[conformance] could not e-mail findings of project ${projectId} to ${missing.length - told.length} of ${missing.length} people; they are tried again with the next run:`, reason instanceof Error ? reason.message : reason);
      }
      done = missing.length > 0 && !failed;
      return { findings: findings.length, problems, sent: told.length, recipients: missing.length, ...waiting };
    } finally {
      // Nobody to tell, or not everybody told: the findings are given back, so they go out once they can be received (a
      // project manager added, an account verified, the mail server back); the app shows them as unread meanwhile (MSG26).
      await onFindings(projectId, () => this.store.settleClaim(projectId, claim, told, done));
    }
  }
}

/** Under what a person is remembered as told: the account, or the address when there is none. */
const idOf = (r: Recipient) => r.userId ?? r.email.toLowerCase();

/** How many problems a check met for the first time; one found again in a later commit is not news. */
export function newFindingsOf(summary: { newFindings?: number } | void | null): number {
  return summary?.newFindings ?? 0;
}

/**
 * What runs after a fetch or mine (RF-29): the check, the in-app notification of what it found, then the e-mail. A
 * project without a confirmed diagram, or whose baseline left the history, has nothing to check: that is not an error
 * of the mining job. A failed in-app notification is logged and never stops the e-mail.
 */
export function conformanceAfterMining(
  check: Pick<CheckConformanceUseCase, "execute">,
  notifier: Pick<FindingNotifier, "notify">,
  alert?: (projectId: string, newFindings: number) => Promise<unknown>,
  alertFixed?: (projectId: string, resolved: ResolvedProblem[]) => Promise<unknown>,
) {
  return async (projectId: string): Promise<void> => {
    let summary: Awaited<ReturnType<CheckConformanceUseCase["execute"]>> | void;
    try {
      summary = await check.execute(projectId);
    } catch (error) {
      if (error instanceof ConflictError) return;
      throw error;
    }
    if (alert) {
      try { await alert(projectId, newFindingsOf(summary)); }
      catch (error) { console.error(`[notifications] could not notify about findings of project ${projectId}:`, error); }
    }
    if (alertFixed) {
      try { await alertFixed(projectId, summary?.resolved ?? []); }
      catch (error) { console.error(`[notifications] could not notify about fixed findings of project ${projectId}:`, error); }
    }
    await notifier.notify(projectId);
  };
}
