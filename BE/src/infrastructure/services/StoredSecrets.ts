import type { Model } from "mongoose";
import type { IStoredSecrets, StoredSecretCount } from "../../domain/interfaces/IStoredSecrets.js";
import { JiraConnectionModel } from "../database/models/JiraConnectionModel.js";
import { LlmModelModel } from "../database/models/LlmModelModel.js";
import { OrganizationCredentialModel } from "../database/models/OrganizationCredentialModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { sealState, type SealedSecret } from "../llm/secrets.js";
import { AgentTokenModel } from "../repositories/MongoAgentTokenRepository.js";

/** Enough to see whether an encryption key was changed, and cheap on any database. */
const LIMIT = 200;
const KEEP_MS = 5 * 60_000;

const KINDS: { kind: StoredSecretCount["kind"]; model: Model<any>; field: string; only?: Record<string, unknown> }[] = [
  { kind: "aiModels", model: LlmModelModel, field: "apiKey" },
  { kind: "gitTokens", model: ProjectModel, field: "tokenSecret" },
  { kind: "organizationCredentials", model: OrganizationCredentialModel, field: "secret" },
  { kind: "jiraTokens", model: JiraConnectionModel, field: "tokenSecret" },
  // A token works without being readable (it is checked by its hash); it only cannot be shown again.
  { kind: "agentTokens", model: AgentTokenModel, field: "secret", only: { revokedAt: null } },
];

/** Counts for the administrator's page. It reads and never writes: nothing is encrypted again and no key is changed. */
export class StoredSecrets implements IStoredSecrets {
  private kept: { at: number; counts: Promise<StoredSecretCount[]> } | null = null;

  counts(): Promise<StoredSecretCount[]> {
    if (!this.kept || Date.now() - this.kept.at > KEEP_MS) {
      const counts = Promise.all(KINDS.map(k => this.count(k)));
      this.kept = { at: Date.now(), counts };
      counts.catch(() => { this.kept = null; });
    }
    return this.kept.counts;
  }

  private async count({ kind, model, field, only }: (typeof KINDS)[number]): Promise<StoredSecretCount> {
    const where = { ...only, [`${field}.ciphertext`]: { $type: "string" } };
    const [total, rows] = await Promise.all([
      model.countDocuments(where),
      // Straight from the collection: the sealed parts are hidden from ordinary reads, and nothing else is needed.
      model.collection.find(where, { projection: { _id: 0, [field]: 1 } }).sort({ _id: -1 }).limit(LIMIT).toArray(),
    ]);
    const states = rows.map(row => sealState(row[field] as SealedSecret));
    const of = (state: string) => states.filter(s => s === state).length;
    return { kind, total, checked: rows.length, current: of("current"), older: of("older"), unreadable: of("unreadable") };
  }
}
