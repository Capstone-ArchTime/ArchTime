import type { IAiModelAccess } from "../../domain/interfaces/IAiModelAccess.js";
import type { IArchitectureAiReading } from "../../domain/interfaces/IArchitectureAiReading.js";
import type { IArchitectureReviews } from "../../domain/interfaces/IArchitectureReviews.js";
import type { IArchitectureViews } from "../../domain/interfaces/IArchitectureViews.js";
import { LlmModelRegistry } from "../llm/registry.js";
import { MongoProjectLookup } from "../repositories/MongoProjectLookup.js";
import { ArchitectureAiReadingService } from "./ArchitectureAiReadingService.js";
import { ArchitectureReviewService } from "./ArchitectureReviewService.js";
import { ArchitectureService } from "./ArchitectureService.js";
import { aiRunLog } from "./llmPorts.js";
import { miningJobQueue } from "./MiningService.js";

// The services behind the architecture pages, as the application layer sees them. Every call goes to the service when it
// is made, so a test that replaces a service method is still used.

export const architectureViews: IArchitectureViews = {
  get: (projectId, snapshotId) => ArchitectureService.get(projectId, snapshotId),
  refinePreview: (projectId, snapshotId, modelId) => ArchitectureService.refinePreview(projectId, snapshotId, modelId),
  refinements: (projectId, snapshotId, limit) => ArchitectureService.refinements(projectId, snapshotId, limit),
  refinement: (projectId, id) => ArchitectureService.refinement(projectId, id),
  applyRefinement: (projectId, id, input, userId) => ArchitectureService.applyRefinement(projectId, id, input, userId),
  discardRefinement: (projectId, id, userId) => ArchitectureService.discardRefinement(projectId, id, userId),
  overview: (projectId, snapshotId, depth) => ArchitectureService.overview(projectId, snapshotId, depth),
  generate: (projectId, snapshotId, options) => ArchitectureService.generate(projectId, snapshotId, options),
  getReference: (projectId) => ArchitectureService.getReference(projectId),
  saveReference: (projectId, components, userId) => ArchitectureService.saveReference(projectId, components, userId),
  match: (projectId, firstId, secondId) => ArchitectureService.match(projectId, firstId, secondId),
  packageChanges: (projectId, firstId, secondId) => ArchitectureService.packageChanges(projectId, firstId, secondId),
  evidenceImpact: (projectId, evidenceId) => ArchitectureService.evidenceImpact(projectId, evidenceId),
  commitImpacts: (projectId, snapshotId, limit) => ArchitectureService.commitImpacts(projectId, snapshotId, limit),
  lineage: (projectId) => ArchitectureService.lineage(projectId),
  evaluation: (projectId, options) => ArchitectureService.evaluation(projectId, options),
};

export const architectureAiReading: IArchitectureAiReading = {
  get: (projectId, snapshotId) => ArchitectureAiReadingService.get(projectId, snapshotId),
  read: (projectId, userId, input) => ArchitectureAiReadingService.read(projectId, userId, input),
};

export const architectureReviews: IArchitectureReviews = {
  versions: (projectId) => ArchitectureReviewService.versions(projectId),
  setVersion: (projectId, input, userId) => ArchitectureReviewService.setVersion(projectId, input, userId),
  reviews: (projectId, before, after) => ArchitectureReviewService.reviews(projectId, before, after),
  review: (projectId, input, userId) => ArchitectureReviewService.review(projectId, input, userId),
};

export const aiModelAccess: IAiModelAccess = {
  resolveForProject: (projectId, modelId, options) => LlmModelRegistry.resolveForProject(projectId, modelId, options),
};

/** Everything ArchitectureUseCase needs besides the system settings. */
export function architectureDependencies() {
  return {
    projects: new MongoProjectLookup(), mining: miningJobQueue, views: architectureViews, aiReading: architectureAiReading,
    reviews: architectureReviews, runs: aiRunLog, models: aiModelAccess,
  };
}
