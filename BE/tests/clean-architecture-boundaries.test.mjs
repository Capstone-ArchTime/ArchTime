// Clean Architecture dependency rule for the back end: source code only depends inwards.
// - domain imports nothing from application, infrastructure or presentation;
// - application imports nothing from infrastructure or presentation; it uses the interfaces in domain/interfaces, and
//   container.ts hands it the implementations.
// The application files that still import infrastructure are listed below, with exactly what they import. The list only
// shrinks: a new import fails the test, and so does a listed one that is gone (remove it from the list when it is fixed).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

/** Application file (below application/) -> infrastructure modules (below infrastructure/) it still imports. */
const KNOWN_APPLICATION_TO_INFRASTRUCTURE = {
  "use-cases/admin/CancelAdminJobUseCase.ts": ["database/models/MiningJobModel", "services/MiningService"],
  "use-cases/admin/CreateAdminApiKeyUseCase.ts": ["database/models/SystemSettingsModel"],
  "use-cases/admin/GetAdminAuditLogsUseCase.ts": ["database/models/AuditLogModel"],
  "use-cases/admin/GetAdminJobsUseCase.ts": ["database/models/MiningJobModel", "database/models/ProjectModel", "database/models/UserModel"],
  "use-cases/admin/GetAdminLogsUseCase.ts": ["database/models/AuditLogModel"],
  "use-cases/admin/GetAdminMetricsUseCase.ts": ["database/models/MiningJobModel", "database/models/ProjectModel", "database/models/SnapshotModel", "database/models/UserModel"],
  "use-cases/admin/GetAdminServicesStatusUseCase.ts": ["database/models/LlmModelModel", "llm/runtime"],
  "use-cases/admin/GetAdminSettingsUseCase.ts": ["database/models/SystemSettingsModel"],
  "use-cases/admin/RevokeAdminApiKeyUseCase.ts": ["database/models/SystemSettingsModel"],
  "use-cases/admin/UpdateAdminSettingsUseCase.ts": ["database/models/SystemSettingsModel"],
  "use-cases/GitHubLoginUseCase.ts": ["database/models/UserModel"],
  "use-cases/llm/ChatHistoryUseCases.ts": ["database/models/ChatConversationModel"],
  "use-cases/llm/LlmUseCases.ts": ["database/models/LlmModelModel", "database/models/LlmRunModel", "database/models/ProjectModel", "database/models/SnapshotModel", "database/models/SystemSettingsModel", "llm/discover", "llm/registry", "llm/runtime", "llm/secrets", "services/LlmHealthService", "services/LlmRunService", "services/MiningService"],
  "use-cases/llm/ProjectChatUseCase.ts": ["database/models/ArchitectureMappingModel", "database/models/EvidenceModel", "database/models/LlmRunModel", "database/models/SnapshotModel", "llm/registry", "services/AiCreditService", "services/LlmRunService"],
  "use-cases/onboarding/OnboardingGuideUseCase.ts": ["services/OnboardingGuideService"],
  "use-cases/organizations/OrganizationAiModelUseCases.ts": ["database/models/LlmModelModel", "database/models/OrganizationAiPolicyModel", "llm/registry"],
  "use-cases/pm/ApprovalQueueUseCases.ts": ["database/models/ApprovalRequestModel"],
  "use-cases/pm/GetProjectDashboardUseCase.ts": ["database/models/ApprovalRequestModel", "database/models/SnapshotModel"],
  "use-cases/pm/ProjectInvitationUseCases.ts": ["database/models/ProjectInvitationModel"],
  "use-cases/pm/ProjectReportUseCases.ts": ["database/models/ProjectReportModel", "database/models/SnapshotModel"],
  "use-cases/projects/ArchitectureUseCase.ts": ["database/models/SystemSettingsModel", "llm/registry", "services/ArchitectureAiReadingService", "services/ArchitectureReviewService", "services/ArchitectureService", "services/LlmRunService", "services/MiningService"],
  "use-cases/projects/CompareSnapshotsUseCase.ts": ["database/models/SnapshotModel"],
  "use-cases/projects/DeleteProjectUseCase.ts": ["services/MiningService"],
  "use-cases/projects/GetEvidencesUseCase.ts": ["database/models/EvidenceModel"],
  "use-cases/projects/GetMiningJobsUseCase.ts": ["database/models/MiningJobModel"],
  "use-cases/projects/GetSnapshotsUseCase.ts": ["database/models/SnapshotModel"],
  "use-cases/projects/loadOwnedProject.ts": ["database/models/ProjectModel"],
  "use-cases/projects/MineProjectUseCase.ts": ["services/MiningService"],
  "use-cases/projects/MiningWorkflowUseCase.ts": ["database/models/MiningJobModel", "services/MiningService"],
};

const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []));

/** Modules below src/ that a file imports with a relative path: static, type-only, side-effect, re-export and dynamic imports. */
function importsOf(file) {
  const rel = path.relative(SRC, file).replace(/\\/g, "/");
  const text = readFileSync(file, "utf8");
  const targets = new Set();
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    targets.add(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])).replace(/\.(js|ts)$/, ""));
  }
  return { rel, targets: [...targets].sort() };
}

const layerFiles = (layer) => walk(path.join(SRC, layer)).map(importsOf);

test("the domain depends on no outer layer", () => {
  const offending = layerFiles("domain").flatMap(({ rel, targets }) =>
    targets.filter((t) => /^(application|infrastructure|presentation)\//.test(t)).map((t) => `${rel} -> ${t}`));
  assert.deepEqual(offending, []);
});

test("the application layer never imports presentation", () => {
  const offending = layerFiles("application").flatMap(({ rel, targets }) =>
    targets.filter((t) => t.startsWith("presentation/")).map((t) => `${rel} -> ${t}`));
  assert.deepEqual(offending, []);
});

test("the application layer imports infrastructure only where already listed, and the list holds nothing that is fixed", () => {
  const actual = {};
  for (const { rel, targets } of layerFiles("application")) {
    const infra = targets.filter((t) => t.startsWith("infrastructure/")).map((t) => t.slice("infrastructure/".length));
    if (infra.length) actual[rel.slice("application/".length)] = infra;
  }
  const added = [], fixed = [];
  for (const [file, modules] of Object.entries(actual)) {
    for (const m of modules) if (!(KNOWN_APPLICATION_TO_INFRASTRUCTURE[file] ?? []).includes(m)) added.push(`${file} -> ${m}`);
  }
  for (const [file, modules] of Object.entries(KNOWN_APPLICATION_TO_INFRASTRUCTURE)) {
    for (const m of modules) if (!(actual[file] ?? []).includes(m)) fixed.push(`${file} -> ${m}`);
  }
  assert.deepEqual(added, [], "New imports of infrastructure from the application layer: depend on an interface in domain/interfaces instead.");
  assert.deepEqual(fixed, [], "These imports are gone: remove them from KNOWN_APPLICATION_TO_INFRASTRUCTURE.");
});
