/** How many stored keys and tokens of one kind can still be read. Counts only: nothing says which, whose, or what they hold. */
export interface StoredSecretCount {
  kind: "aiModels" | "gitTokens" | "organizationCredentials" | "jiraTokens" | "agentTokens";
  total: number;
  /** How many were tried: the newest ones, up to a limit. The three counts below are about these. */
  checked: number;
  current: number;
  /** Readable, with an encryption key used before. */
  older: number;
  unreadable: number;
}

export interface IStoredSecrets { counts(): Promise<StoredSecretCount[]> }
