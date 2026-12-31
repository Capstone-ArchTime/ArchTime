import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { notFoundHandler } from "./presentation/middlewares/notFoundHandler.js";
import { errorHandler } from "./presentation/middlewares/errorHandler.js";
import healthRouter from "./presentation/routes/health.routes.js";
import { createAuthRouter } from "./presentation/routes/auth.routes.js";
import { createProjectRouter } from "./presentation/routes/project.routes.js";
import { setupSwagger } from "./presentation/swagger/swagger.js";
import { createAdminRouter } from "./presentation/routes/admin.routes.js";
import {
  authController,
  projectController,
  jwtTokenService,
  memberController,
  projectRoleMiddleware,
  workspaceController,
  adminControllersConfig,
  projectMaintainerController,
  llmController,
  projectChatController,
  conformanceController,
  notificationController,
  meController,
  agentController,
  transferProjectUseCase,
  organizationController,
  orgUnitController,
  onboardingController,
  onboardingMaterials,
  c4Controller,
  rateLimiter,
  taskUseCases,
  billingController,
} from "./container.js";
import { createAdminBillingRouter, createBillingRouter } from "./presentation/routes/billing.routes.js";
import { createTaskRouter } from "./presentation/routes/task.routes.js";
import { createOrganizationRouter } from "./presentation/routes/organization.routes.js";
import { createRevisionRouter } from "./presentation/routes/revision.routes.js";
import { createLearningRouter, createOnboardingRouter } from "./presentation/routes/onboarding.routes.js";
import { createMaterialRouter } from "./presentation/routes/material.routes.js";
import { createC4Router } from "./presentation/routes/c4.routes.js";
import { createLlmRouter } from "./presentation/routes/llm.routes.js";
import { createProjectChatRouter } from "./presentation/routes/projectChat.routes.js";
import { createConformanceInboxRouter, createConformanceRouter } from "./presentation/routes/conformance.routes.js";
import { createNotificationRouter } from "./presentation/routes/notification.routes.js";
import { createMeRouter } from "./presentation/routes/me.routes.js";
import { createAgentRouter, createAgentTokenRouter } from "./presentation/routes/agent.routes.js";
import { createProjectTransferRouter } from "./presentation/routes/projectTransfer.routes.js";
import { githubStartAllowed } from './presentation/middlewares/authRateLimits.js';
import { createGitHubRouter, signInOptions } from './presentation/routes/github.routes.js';
import { GitHubIdentityService } from './infrastructure/services/GitHubIdentityService.js';
import { MongoOAuthFlowStore } from './infrastructure/repositories/MongoOAuthFlowStore.js';
import { GitHubLoginUseCase } from './application/use-cases/GitHubLoginUseCase.js';
import { GitHubLinkUseCase } from './application/use-cases/GitHubLinkUseCase.js';
import { AuditService } from './infrastructure/services/AuditService.js';
import { MongoUserRepository } from './infrastructure/repositories/MongoUserRepository.js';
import { createAuthenticateMiddleware } from "./presentation/middlewares/authenticate.js";
import { createInvitationRouter } from "./presentation/routes/invitation.routes.js";

export const app = express();
// Needed for req.ip to be the real client address behind a reverse proxy (see TRUST_PROXY in .env.example).
app.set("trust proxy", env.trustProxy);

// ── Core Middleware ──
// Content-Disposition carries the name of downloaded files (report PDFs), Retry-After how long a busy service needs: the page reads both.
app.use(cors({ origin: env.corsOrigin, credentials: true, exposedHeaders: ["Content-Disposition", "Retry-After"] }));
// A Jira export of a large project is several MB (F-13): only its import route reads bodies up to 25 MB (a 20 MB file,
// plus the escaping of its text inside the JSON body). A body read here is not read again by the parser below.
app.use("/api/projects/:id/tasks/import", express.json({ limit: "25mb" }));
// A learning path can hold 50 steps of up to 4000 characters each (Vietnamese text takes up to 3 bytes a character), more than the 100 KB default.
app.use(express.json({ limit: "2mb" }));

// ── Swagger UI ──
setupSwagger(app);

// ── Routes ──
app.use("/api/health", healthRouter);
app.use('/api/auth/github', createGitHubRouter(env, new GitHubIdentityService(env.githubClientId, env.githubClientSecret, env.githubCallbackUrl, fetch, { web: env.githubWebUrl, api: env.githubApiUrl }), new GitHubLoginUseCase(new MongoUserRepository()), new MongoUserRepository(), jwtTokenService,
  new GitHubLinkUseCase(new MongoUserRepository(), entry => AuditService.log({ ...entry, targetType: 'user', targetId: entry.userId })), new MongoOAuthFlowStore(), githubStartAllowed(rateLimiter)));
app.get("/api/auth/options", signInOptions(env));
app.use("/api/auth", createAuthRouter(authController, jwtTokenService, rateLimiter));
app.use("/api/projects", createProjectChatRouter(projectChatController, jwtTokenService, projectRoleMiddleware));
app.use("/api/projects", createConformanceRouter(conformanceController, jwtTokenService, projectRoleMiddleware));
app.use("/api/conformance", createConformanceInboxRouter(conformanceController, jwtTokenService));
app.use("/api/notifications", createNotificationRouter(notificationController, jwtTokenService));
app.use("/api/me", createMeRouter(meController, jwtTokenService));
app.use("/api/agent", createAgentRouter(agentController));
app.use("/api/projects", createAgentTokenRouter(agentController, jwtTokenService, projectRoleMiddleware));
app.use("/api/projects", createTaskRouter(taskUseCases, jwtTokenService, projectRoleMiddleware));
app.use("/api/projects", createProjectTransferRouter(transferProjectUseCase, jwtTokenService, projectRoleMiddleware));
app.use("/api/projects", createRevisionRouter(jwtTokenService, projectRoleMiddleware));
app.use("/api/projects", createOnboardingRouter(onboardingController, jwtTokenService, projectRoleMiddleware));
app.use("/api/projects", createMaterialRouter(onboardingMaterials, jwtTokenService, projectRoleMiddleware));
app.use("/api/onboarding", createLearningRouter(onboardingController, jwtTokenService));
app.use("/api/projects", createC4Router(c4Controller, jwtTokenService, projectRoleMiddleware));
app.use(
  "/api/projects",
  createProjectRouter(
    projectController,
    jwtTokenService,
    memberController,
    projectRoleMiddleware,
    workspaceController,
    projectMaintainerController,
  ),
);
app.use("/api/invitations", createInvitationRouter(projectMaintainerController, jwtTokenService));
app.get(
  "/api/team/members",
  createAuthenticateMiddleware(jwtTokenService),
  memberController.getTeamMembers,
);
app.use("/api/llm", createLlmRouter(llmController, jwtTokenService));
app.use("/api/organizations", createOrganizationRouter(organizationController, jwtTokenService, orgUnitController));
app.use("/api/billing", createBillingRouter(billingController, jwtTokenService));
app.use("/api/admin/billing", createAdminBillingRouter(billingController, jwtTokenService));
app.use("/api/admin", createAdminRouter(adminControllersConfig, jwtTokenService));

// ── Error Handling ──
app.use(notFoundHandler);
app.use(errorHandler);
