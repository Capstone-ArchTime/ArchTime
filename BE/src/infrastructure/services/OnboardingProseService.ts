import { ConflictError, BadRequestError } from "../../shared/errors/AppError.js";
import type { DraftLanguage } from "../../domain/onboarding/draft.js";
import type { OnboardingAiDraft } from "../../domain/onboarding/guideView.js";
import { applyProse, writeProse, type ProseFacts } from "../../domain/onboarding/prose.js";
import { LlmModelRegistry } from "../llm/registry.js";
import { AiCreditService, type Release } from "./AiCreditService.js";
import { LlmRunService } from "./LlmRunService.js";
import { aiFailure } from "../../application/services/aiFailure.js";
import { OnboardingGuideService } from "./OnboardingGuideService.js";

/** Drafts being written, so a second click does not ask the same model the same thing while the first is running. */
const running = new Set<string>();

/**
 * J2: the learning-path draft with an AI's explanation of each component and a suggested check question, each sentence
 * labelled FACT / INFERENCE / UNKNOWN and checked against the workspace (domain/onboarding/prose.ts). The model is the one
 * the project may use (LlmModelRegistry.resolveForProject), the request is accounted and charged to the AI credit like
 * every other, and nothing is saved: the mentor edits the draft, then saves it as a path.
 */
export class OnboardingProseService {
  static async write(projectId: string, userId: string, input: { language: DraftLanguage; modelId?: string; signal?: AbortSignal }): Promise<OnboardingAiDraft> {
    await AiCreditService.assertAvailable(projectId);
    const model = await LlmModelRegistry.resolveForProject(projectId, input.modelId, { forUser: true });
    const facts = await OnboardingGuideService.draftFacts(projectId);
    const draft = OnboardingGuideService.draftFrom(facts, input.language);
    const prose = proseFacts(facts, draft.steps.flatMap(s => (s.kind === "component" && s.componentId ? [s.componentId] : [])));
    if (!prose.components.length) throw new BadRequestError("No component of the draft has files to explain yet.");

    if (running.has(projectId)) throw new ConflictError("The AI is already writing a draft for this workspace; wait for it to finish.");
    running.add(projectId);
    let release: Release | undefined;
    try {
      release = await AiCreditService.holdRun(projectId, model);
      const started = Date.now();
      const result = await writeProse({ client: model.client, facts: prose, language: input.language, signal: input.signal });
      const last = result.attempts.at(-1);
      await LlmRunService.recordChat({
        projectId, userId, mode: "path-draft", snapshotId: facts.snapshot.id, model,
        status: result.accepted ? "accepted" : "failed", ...(last?.errorKind ? { errorKind: last.errorKind } : {}),
        usage: { ...result.usage }, latencyMs: result.latencyMs, wallMs: Date.now() - started,
      });
      if (!result.accepted && last?.errorKind) throw aiFailure(last.errorKind, { detail: result.failure });
      if (!result.accepted || !result.value) throw new BadRequestError(`The model gave no usable answer: ${result.failure ?? "unknown reason"}`);
      const modelName = model.capability.displayName ?? model.client.info.model;
      const names = new Map(facts.components.map(c => [c.id, c.name]));
      const labels = { FACT: 0, INFERENCE: 0, UNKNOWN: 0 };
      for (const c of result.value.components) for (const s of c.sentences) labels[s.label]++;
      return {
        ...draft,
        ...applyProse(draft, result.value, names, input.language, modelName),
        ai: {
          model: modelName, external: model.client.info.external, labels,
          questions: result.value.components.filter(c => c.question).length,
          dropped: result.value.dropped.map(d => ({ code: d.code, componentId: d.componentId ?? null, text: d.text ?? null, reason: d.message })),
        },
      };
    } finally {
      running.delete(projectId);
      await release?.();
    }
  }
}

/** What the model is told: the components the draft has a step for, in its order, with metadata only. */
export function proseFacts(facts: Awaited<ReturnType<typeof OnboardingGuideService.draftFacts>>, order: string[]): ProseFacts {
  const byId = new Map(facts.components.map(c => [c.id, c]));
  const name = (id: string) => byId.get(id)?.name ?? id;
  const hot = new Map((facts.hotspots?.components ?? []).map(h => [h.componentId, h]));
  const days = facts.hotspots?.window.days ?? 0;
  const components = order.flatMap(id => {
    const c = byId.get(id);
    if (!c || !c.files.length) return [];
    const h = hot.get(id);
    return [{
      id, name: c.name, fileCount: c.files.length, files: c.files.slice(0, 20),
      dependsOn: facts.dependencies.filter(d => d.from === id).map(d => ({ name: name(d.to), imports: d.imports })),
      usedBy: facts.dependencies.filter(d => d.to === id).map(d => ({ name: name(d.from), imports: d.imports })),
      ...(h ? { hotspot: { commits: h.commits, level: h.level, days } } : {}),
      decisions: facts.decisions.filter(d => d.componentIds.includes(id)).map(d => d.title),
      changes: facts.changes.filter(ch => ch.componentIds.includes(id)).map(ch => ({ hash: ch.commit.hash, title: ch.commit.title })),
    }];
  });
  return {
    workspaceName: facts.workspaceName,
    components,
    allFiles: facts.components.flatMap(c => c.files),
    commits: [...new Set([...facts.changes.map(ch => ch.commit.fullHash), facts.snapshot.hash])],
  };
}
