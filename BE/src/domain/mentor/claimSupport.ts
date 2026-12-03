// Mentor v2 (2026-12-03, docs/v2-protocol-draft.md §6): a FACT must be about what its commit shows.
//
// In RQ3 the claim labels did not lower unsupported claims (C2 was 7.2 points worse than C1), and a FACT label was right
// for 81% of FACT claims: claimLabels.ts only checks that a FACT cites a mined commit, not that the commit says anything
// about the claim. This rule adds a cheap, deterministic support check after it: a FACT whose specific terms (file
// paths, identifiers, component and folder names) share nothing with the evidence of the commits it cites becomes an
// INFERENCE. It cannot prove support; it only removes FACT labels that have no textual anchor at all. Its effect must be
// measured against human judgements (RQ3 v2) before it is described as reducing unsupported claims. Pure.

import { citedHashes } from "./claimLabels.js";

const LABEL = /\[(FACT|INFERENCE|UNKNOWN)\]/g;

// Words that say nothing about which part of a repository a claim concerns.
const STOP = new Set(("the this that these those with from into onto over under about after before when where which while there their " +
  "have has had been were was are is be will would could should may might must can not but and or for per via each every some any " +
  "file files folder folders module modules component components code commit commits change changes changed added removed moved " +
  "import imports export exports dependency dependencies project repository repo version release new old first last more less also " +
  "của các những được trong cho với này khi từ một không đã thành phần thay đổi").split(" "));

/** Specific terms of a text: path segments, identifiers split at case and separators, lower-cased, at least 4 characters. */
export function terms(text: string): Set<string> {
  const out = new Set<string>();
  for (const token of text.match(/[\p{L}\p{N}_.\-/@]+/gu) ?? []) {
    const pieces = token.split(/[./\\\-@]+/).flatMap(p => p.split(/_+/)).flatMap(p => p.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(" "));
    for (const piece of [token, ...pieces]) {
      const t = piece.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (t.length >= 4 && !STOP.has(t) && !/^[0-9a-f]{7,40}$/.test(t) && !/^\d+$/.test(t)) out.add(t);
    }
  }
  return out;
}

export interface SupportCheck {
  /** FACT claims with a valid citation whose terms share nothing with the cited commits' evidence; now INFERENCE. */
  unanchored: number;
  /** FACT claims checked (those that cite at least one commit with known evidence). */
  checked: number;
}

/**
 * Downgrades FACT claims without a textual anchor in their cited commits. `evidenceOf(hash)` gives the evidence text of a
 * cited (already validated) commit, or null when none is known; a FACT whose citations all have no known evidence is left
 * as it is. Claims are delimited as in claimLabels.enforceClaimLabels.
 */
export function enforceFactSupport(answer: string, evidenceOf: (hash: string) => string | null): { text: string; check: SupportCheck } {
  let unanchored = 0, checked = 0;
  const lines = answer.split("\n").map(line => {
    const marks = [...line.matchAll(LABEL)];
    if (!marks.some(m => m[1] === "FACT")) return line;
    let out = "", cursor = 0;
    marks.forEach((mark, i) => {
      const start = mark.index!;
      const end = i + 1 < marks.length ? marks[i + 1].index! : line.length;
      const claim = line.slice(i === 0 ? 0 : start, end);
      out += line.slice(cursor, start);
      let label = mark[0];
      if (mark[1] === "FACT") {
        const evidence = citedHashes(claim).map(evidenceOf).filter((e): e is string => !!e);
        if (evidence.length) {
          checked++;
          const support = terms(evidence.join("\n"));
          const anchored = [...terms(claim.replace(LABEL, ""))].some(t => support.has(t));
          if (!anchored) { label = "[INFERENCE]"; unanchored++; }
        }
      }
      out += label;
      cursor = start + mark[0].length;
    });
    return out + line.slice(cursor);
  });
  return { text: lines.join("\n"), check: { unanchored, checked } };
}
