/** Makes, hashes and checks the six-digit codes e-mailed to confirm an address. */
export interface IOtpCodeService {
  generate(): string;
  /** The value stored for a code; tied to the e-mail address. */
  hash(email: string, code: string): string;
  /** Whether the submitted code matches the stored hash. */
  matches(email: string, code: string, storedHash: string): boolean;
}
