// What the last check of an AI model says and what an administrator can do about it. The result is stored when somebody
// presses Test (newer servers also note it from real requests): it says nothing about the model since then.

import type { HealthStatus } from './llm-api.ts';

export type HealthProblem = 'key' | 'no_key' | 'config' | 'auth' | 'billing' | 'rate_limit' | 'network' | 'timeout' | 'request' | 'other';
export interface ModelCheck { status: HealthStatus; checkedAt?: string; error?: string; errorKind?: string }

const KINDS: Record<string, HealthProblem> = { key_unreadable: 'key', key_missing: 'no_key', configuration: 'config', auth: 'auth', billing: 'billing', rate_limit: 'rate_limit', network: 'network', timeout: 'timeout', request: 'request' };
/** The server's own sentence for a stored key that its encryption setting no longer opens; older servers send no kind. */
const KEY_UNREADABLE = /could not be decrypted/i;

/** Why the last check did not go well; null when it did, or when there was none. */
export function healthProblem({ status, error, errorKind }: ModelCheck): HealthProblem | null {
  if (status === 'up' || status === 'unknown') return null;
  if (KEY_UNREADABLE.test(error ?? '')) return 'key';
  return KINDS[errorKind ?? ''] ?? 'other';
}
/** The provider's own words, when they add something: the sentence about the stored key names a setting of the server. */
export const healthDetail = (check: ModelCheck): string | undefined => (healthProblem(check) && !['key', 'no_key', 'config'].includes(healthProblem(check)!) && check.error?.trim() || undefined);

const OLD_MS = 24 * 60 * 60_000;
/** A good answer from more than a day ago is no sign that the model answers now. */
export const isOldCheck = (checkedAt: string | undefined, now = Date.now()): boolean => !!checkedAt && now - Date.parse(checkedAt) > OLD_MS;
