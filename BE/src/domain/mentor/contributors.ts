// Who wrote a commit, as the mentor may say it. Git gives an email address, which is personal data: no model and no answer
// gets it. Each person keeps one code within a project, so "the same person" can still be said. Pure; the caller has the key.
import { createHash, createHmac } from "node:crypto";

export type Namer = (person: string) => string;

/** The key of the codes: taken from a secret of the server, so that nobody can find an address by trying addresses. */
export const contributorKey = (env: Record<string, string | undefined> = process.env): string =>
  createHash("sha256").update(`contributor\u0000${env.LLM_SECRET_KEY || env.JWT_SECRET || ""}`).digest("hex");

/** Six hex digits: short enough that the citation check, which starts at seven, never takes one for a commit. */
export function contributorNames(projectId: string, key: string = contributorKey()): Namer {
  return person => `contributor-${createHmac("sha256", key).update(`${projectId}\u0000${person.trim().toLowerCase()}`).digest("hex").slice(0, 6)}`;
}

const CODE = /^contributor-[0-9a-f]{6}$/;
// What ends a file name is not the end of an address: "logo@2x.png", "app@next.config.js".
const EMAIL = /(?<![\p{L}\p{N}._%+-])([\p{L}\p{N}._%+-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,8}([a-z]{2,24}))(?![\p{L}\p{N}-])/giu;
const FILE_ENDING = /^(?:png|jpe?g|gif|svg|webp|avif|ico|css|scss|less|js|jsx|mjs|cjs|ts|tsx|json|html?|vue|svelte|kt|java|ya?ml|toml|lock|map)$/i;

/** The text with each email address replaced by the person's code. `git@host:owner/repo` is the address of a repository. */
export function withoutEmails(text: string, name: Namer): string {
  if (!text.includes("@")) return text;
  return text.replace(EMAIL, (whole: string, address: string, ending: string, at: number) =>
    FILE_ENDING.test(ending) || (/^git@/i.test(address) && text[at + whole.length] === ":") ? whole : name(address));
}

/**
 * An author field: a code for whoever it names, whether by address or by name. "unknown" names nobody. With `addresses`
 * only an address is replaced: the project data of the RQ2 protocol, whose wording is fixed.
 */
export function authorName(author: string | undefined, name: Namer, addresses = false): string {
  const a = author?.trim() ?? "";
  return !a || a === "unknown" || CODE.test(a) || (addresses && !a.includes("@")) ? a || "unknown" : name(a);
}

/** A record of a commit as the mentor may use it: no address in its author, title or summary. */
export function anonymous<T extends object>(record: T, name: Namer, addresses = false): T {
  const out = { ...record } as Record<string, unknown>;
  for (const field of ["title", "changeTitle", "summary", "version"]) if (typeof out[field] === "string") out[field] = withoutEmails(out[field] as string, name);
  if (typeof out.author === "string") out.author = authorName(out.author, name, addresses);
  return out as T;
}
