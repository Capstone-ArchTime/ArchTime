import crypto from 'node:crypto';

/**
 * What the server stores encrypted (AES-256-GCM): API keys of AI models, repository tokens of workspaces and organizations,
 * Jira tokens and agent tokens. Everything new is encrypted with LLM_SECRET_KEY, or JWT_SECRET when that is not set.
 *
 * Reading also accepts the keys used before: those named in LLM_SECRET_KEY_PREVIOUS (separated by spaces or new lines), and
 * JWT_SECRET, which encrypted everything until LLM_SECRET_KEY was set. GCM proves which key is the right one, so an older
 * key can never give a wrong text. Nothing is encrypted again
 * by itself: entering a key or token again stores it with the current key.
 */
export interface SealedSecret { ciphertext: string; iv: string; tag: string; last4: string }
type Sealed = Pick<SealedSecret, 'ciphertext' | 'iv' | 'tag'>;
export type SealState = 'current' | 'older' | 'unreadable';

/** Names no setting: the text can reach a job or a page. What to do about it is in docs/secret-recovery.md. */
export class SecretUnreadableError extends Error {
  constructor() { super('The stored key can no longer be read. Enter it again.'); this.name = 'SecretUnreadableError'; }
}

const keyOf = (secret: string) => crypto.createHash('sha256').update(secret).digest();

function secrets(): { current: string; older: string[] } {
  const current = process.env.LLM_SECRET_KEY || process.env.JWT_SECRET;
  if (!current) throw new Error('LLM_SECRET_KEY (or JWT_SECRET) must be set to store keys and tokens.');
  const older = [...(process.env.LLM_SECRET_KEY_PREVIOUS ?? '').split(/\s+/), process.env.JWT_SECRET ?? ''].filter(s => s && s !== current);
  return { current, older: [...new Set(older)] };
}

export function seal(plain: string): SealedSecret {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(secrets().current), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), last4: plain.slice(-4) };
}

function open(sealed: Sealed, secret: string): string | null {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(sealed.iv, 'base64'), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  } catch { return null; }
}

function read(sealed: Sealed): { plain: string; state: 'current' | 'older' } | null {
  const { current, older } = secrets();
  const now = open(sealed, current);
  if (now !== null) return { plain: now, state: 'current' };
  for (const secret of older) {
    const plain = open(sealed, secret);
    if (plain !== null) return { plain, state: 'older' };
  }
  return null;
}

export function unseal(sealed: Sealed): string {
  const found = read(sealed);
  if (!found) throw new SecretUnreadableError();
  return found.plain;
}

/** Whether a stored secret can be read, without giving it out. */
export const sealState = (sealed: Sealed): SealState => read(sealed)?.state ?? 'unreadable';
