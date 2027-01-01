import type { ResolvedModel } from "../../../domain/architecture/llm/models.js";
import type { IAiModelAccess } from "../../../domain/interfaces/IAiModelAccess.js";
import { ReasonedError } from "../../../shared/errors/AppError.js";

export const LOOPBACK = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;

/** Learning documents only go to a model on this computer that an administrator allowed to read source, or named here. */
export function allowDocument(info: { external: boolean; host: string; provider: string }, access: string, localHost = process.env.MENTOR_DOCUMENT_HOST) {
  return !info.external && info.provider === "openai-compatible" && LOOPBACK.test(info.host) && (access === "source" || info.host === localHost);
}

export const localModelRequired = () => new ReasonedError(403, "FORBIDDEN",
  "Tài liệu học chỉ dùng với mô hình cục bộ được cho phép. Hãy chọn mô hình nội bộ hoặc mở cuộc trò chuyện mới không kèm tài liệu.", "local_model_required");

/**
 * The model a question about a learning document goes to: MENTOR_DOCUMENT_MODEL_ID when the server names one, so that the
 * documents stay on this computer while other questions use the usual model; else the usual model when it is a local one.
 * It must be allowed by the project's organization like any other.
 */
export async function documentModel(models: Pick<IAiModelAccess, "resolveForProject">, projectId: string): Promise<ResolvedModel> {
  const model = await models.resolveForProject(projectId, process.env.MENTOR_DOCUMENT_MODEL_ID || undefined);
  if (!allowDocument(model.client.info, model.access)) throw localModelRequired();
  return model;
}
