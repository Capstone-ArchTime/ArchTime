import { execFile } from "node:child_process";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { env } from "../../../config/env.js";
import type { IStoredSecrets } from "../../../domain/interfaces/IStoredSecrets.js";
import type { IAiModelCatalog } from "../../../domain/interfaces/IAiModelCatalog.js";

export interface ServiceStatusItem {
  name: string;
  /** "unknown": still being checked. */
  status: "healthy" | "degraded" | "unhealthy" | "unknown";
  details?: Record<string, unknown>;
  latencyMs?: number;
  /** False: never set up here, which is a choice and not a failure. */
  configured?: boolean;
  /** What is wrong, as a code. The error itself goes to the server log: it can name hosts, accounts and paths. */
  errorCode?: "not_connected" | "ping_failed" | "not_found" | "not_configured" | "default_model_down" | "no_default_model" | "model_down" | "unreadable"
    | "price_unset" | "secrets_unreadable" | "secrets_old_key" | "converter_missing" | "converter_failed";
}
const PREVIEW_WAIT_MS = 1_000;
const run = promisify(execFile);
const logged = (what: string, error: unknown) => console.warn(`[admin] ${what}:`, error instanceof Error ? error.message : error);

export class GetAdminServicesStatusUseCase {
  constructor(
    private readonly models: Pick<IAiModelCatalog, "enabledWithHealth" | "environmentModel">,
    private readonly secrets?: IStoredSecrets,
    private readonly previews?: { check(): Promise<"ready" | "missing" | "failed" | "checking"> },
  ) {}

  async execute(): Promise<Record<string, unknown>> {
    const services: Record<string, ServiceStatusItem> = {};

    // 1. Database (MongoDB)
    const dbStart = Date.now();
    try {
      const isConnected = mongoose.connection.readyState === 1;
      if (isConnected && mongoose.connection.db) {
        await mongoose.connection.db.admin().ping();
        const latencyMs = Date.now() - dbStart;
        services.database = {
          name: "MongoDB",
          status: "healthy",
          latencyMs,
          details: { readyState: mongoose.connection.readyState },
        };
      } else {
        services.database = {
          name: "MongoDB",
          status: "unhealthy",
          errorCode: "not_connected",
          details: { readyState: mongoose.connection.readyState },
        };
      }
    } catch (error) {
      logged("the database did not answer", error);
      services.database = { name: "MongoDB", status: "unhealthy", errorCode: "ping_failed" };
    }

    // 2. Git CLI
    try {
      const gitVersion = (await run("git", ["--version"], { timeout: 3000, encoding: "utf8" })).stdout.trim();
      services.git = {
        name: "Git CLI",
        status: "healthy",
        details: { version: gitVersion },
      };
    } catch (error) {
      logged("git could not be run", error);
      services.git = { name: "Git CLI", status: "degraded", errorCode: "not_found" };
    }

    // 3. Email (SMTP)
    const hasSmtp = Boolean(env.smtpHost && env.smtpPort && env.smtpUser && env.smtpPass);
    services.email = {
      name: "SMTP Mailer",
      status: hasSmtp ? "healthy" : "degraded",
      configured: hasSmtp,
      ...(hasSmtp ? {} : { errorCode: "not_configured" as const }),
      details: { configured: hasSmtp },
    };

    // 4. AI models: the registry's last health checks (see /api/admin/llm-models/:id/test), else the server's configured model.
    try {
      const models = await this.models.enabledWithHealth();
      const env = this.models.environmentModel();
      const down = models.filter(m => m.health?.status === "down");
      const degraded = models.filter(m => m.health?.status === "degraded");
      const defaultModel = models.find(m => m.isDefault);
      const available = models.length > 0 || env.enabled;
      // Requests that name no model (the mentor's do not) fail although models are enabled.
      const noDefault = models.length > 0 && !defaultModel && !env.enabled;
      const priceUnset = models.filter(m => m.priceUnset).length;
      services.aiProviders = {
        name: "AI Models",
        status: !available ? "degraded" : noDefault || defaultModel?.health?.status === "down" ? "unhealthy" : down.length || degraded.length ? "degraded" : "healthy",
        configured: available,
        ...(!available ? { errorCode: "not_configured" as const } : noDefault ? { errorCode: "no_default_model" as const } : defaultModel?.health?.status === "down" ? { errorCode: "default_model_down" as const } : down.length || degraded.length ? { errorCode: "model_down" as const } : priceUnset ? { errorCode: "price_unset" as const } : {}),
        ...(defaultModel?.health?.latencyMs !== undefined ? { latencyMs: defaultModel.health.latencyMs } : {}),
        details: {
          available,
          enabledModels: models.length,
          configuredProviders: [...new Set(models.map(m => m.provider))],
          defaultModel: defaultModel?.displayName ?? (env.enabled ? `${env.model} (server config)` : null),
          down: down.map(m => m.displayName),
          degraded: degraded.map(m => m.displayName),
          priceUnset,
          unchecked: models.filter(m => !m.health || m.health.status === "unknown").length,
        },
      };
    } catch (error) {
      logged("the AI models could not be read", error);
      services.aiProviders = { name: "AI Models", status: "degraded", errorCode: "unreadable" };
    }

    // 5. Stored keys and tokens: whether the server can still decrypt them. Counts only.
    if (this.secrets) {
      try {
        const kinds = await this.secrets.counts();
        // An agent token that cannot be shown again still works, so it is no fault.
        const lost = kinds.some(k => k.unreadable > 0 && k.kind !== "agentTokens"), old = kinds.some(k => k.older > 0);
        services.secrets = {
          name: "Stored keys and tokens", status: lost ? "degraded" : "healthy",
          ...(lost ? { errorCode: "secrets_unreadable" as const } : old ? { errorCode: "secrets_old_key" as const } : {}), details: { kinds },
        };
      } catch (error) {
        logged("the stored keys could not be counted", error);
        services.secrets = { name: "Stored keys and tokens", status: "degraded", errorCode: "unreadable" };
      }
    }

    // 6. Preview of Word and PowerPoint documents
    if (this.previews) {
      // The first check converts a page, which can take a minute: the other services are not kept waiting for it.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const state = await Promise.race([this.previews.check(), new Promise<"checking">(resolve => { timer = setTimeout(resolve, PREVIEW_WAIT_MS, "checking"); })]);
      clearTimeout(timer);
      services.documentPreview = {
        name: "Document preview", status: state === "ready" ? "healthy" : state === "checking" ? "unknown" : "degraded", configured: state !== "missing",
        ...(state === "missing" ? { errorCode: "converter_missing" as const } : state === "failed" ? { errorCode: "converter_failed" as const } : {}),
      };
    }

    // Overall status
    const allHealthy = Object.values(services).every((s) => s.status === "healthy" || s.status === "unknown");
    const anyUnhealthy = Object.values(services).some((s) => s.status === "unhealthy");
    const overallStatus = anyUnhealthy ? "unhealthy" : allHealthy ? "healthy" : "degraded";

    return {
      status: overallStatus,
      services,
      checkedAt: new Date(),
    };
  }
}
