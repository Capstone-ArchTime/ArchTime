import type { Readable } from "node:stream";
import { AppError, BadRequestError, ConflictError, NotFoundError } from "../../../shared/errors/AppError.js";
import type { OnboardingMaterial } from "../../../domain/entities/OnboardingPath.js";
import { MATERIAL_MIME, MAX_MATERIAL_BYTES, MAX_PROJECT_MATERIAL_BYTES, materialFileName, materialTypeOf, type UploadedMaterialType } from "../../../domain/onboarding/materialFile.js";

interface StoredFile { fileId: string; name: string; type: UploadedMaterialType; size: number }

export interface MaterialStore {
  save(projectId: string, by: string, file: { name: string; type: UploadedMaterialType; bytes: Buffer }): Promise<StoredFile>;
  open(projectId: string, fileId: string): Promise<{ file: StoredFile; stream: Readable } | null>;
  usedBytes(projectId: string): Promise<number>;
  removeUnused(projectId: string, now: Date): Promise<number>;
}

/** Turns a Word or PowerPoint file into a PDF (infrastructure/services/materialPreview.ts). */
export interface PreviewMaker {
  open(type: Exclude<UploadedMaterialType, "pdf">, bytes: Buffer): Promise<{ size: number; stream: Readable }>;
  warm(type: UploadedMaterialType, bytes: Buffer): void;
}

/** The documents of learning paths: uploaded by those who write the paths, read by the members of the project. */
export class OnboardingMaterialUseCases {
  constructor(private readonly files: MaterialStore, private readonly now: () => Date = () => new Date(), private readonly previews?: PreviewMaker) {}

  /** `name` is the file's name as the browser sent it, URI-encoded because a header holds no Vietnamese. */
  async upload(projectId: string, userId: string, name: unknown, bytes: unknown): Promise<OnboardingMaterial> {
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw new BadRequestError("Send the file as the body of the request, with its own Content-Type.");
    if (bytes.length > MAX_MATERIAL_BYTES) throw new BadRequestError(`A file can be at most ${MAX_MATERIAL_BYTES / 1_000_000} MB.`);
    const type = materialTypeOf(bytes);
    if (!type) throw new BadRequestError("Only PDF, Word (.docx) and PowerPoint (.pptx) files without macros can be uploaded.", "VALIDATION_ERROR");
    let decoded = "";
    try { decoded = decodeURIComponent(typeof name === "string" ? name : ""); } catch { throw new BadRequestError("The X-File-Name header must be URI-encoded."); }
    await this.files.removeUnused(projectId, this.now());
    if (await this.files.usedBytes(projectId) + bytes.length > MAX_PROJECT_MATERIAL_BYTES) {
      throw new ConflictError(`The documents of a workspace can take at most ${MAX_PROJECT_MATERIAL_BYTES / 1_000_000} MB. Remove some from its learning paths, or give a link.`, "CONFLICT");
    }
    const saved = await this.files.save(projectId, userId, { name: materialFileName(decoded, type), type, bytes });
    this.previews?.warm(type, bytes);
    return { source: "upload", ...saved };
  }

  async open(projectId: string, fileId: string): Promise<{ name: string; mime: string; size: number; stream: Readable }> {
    const found = await this.files.open(projectId, fileId);
    if (!found) throw new NotFoundError("This workspace has no such file.");
    return { name: found.file.name, mime: MATERIAL_MIME[found.file.type], size: found.file.size, stream: found.stream };
  }

  /** The file as a PDF: itself, or converted. It is found through its project first, whether or not a preview exists. */
  async preview(projectId: string, fileId: string): Promise<{ name: string; size: number; stream: Readable }> {
    const found = await this.files.open(projectId, fileId);
    if (!found) throw new NotFoundError("This workspace has no such file.");
    const { file, stream } = found;
    if (file.type === "pdf") return { name: file.name, size: file.size, stream };
    if (!this.previews) { stream.destroy(); throw new AppError(503, "SERVICE_UNAVAILABLE", "Document preview is not available on this server."); }
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return { name: file.name.replace(/\.(?:docx|pptx)$/i, "") + ".pdf", ...(await this.previews.open(file.type, Buffer.concat(chunks))) };
  }
}
