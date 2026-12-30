// What an uploaded learning document may be. The type is read from the file's own bytes, never from its name or from what
// the browser says. Pure, so it is unit-testable.

import type { MaterialType } from "../entities/OnboardingPath.js";

export const MAX_MATERIAL_BYTES = process.env.MENTOR_LARGE_MATERIALS === "1" ? 60_000_000 : 10_000_000;
/** All the documents of one project together. */
export const MAX_PROJECT_MATERIAL_BYTES = 200_000_000;

export type UploadedMaterialType = Exclude<MaterialType, "link">;

export const MATERIAL_MIME: Record<UploadedMaterialType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** The type of the file, or null for anything but a PDF or a Word or PowerPoint file without macros. */
export function materialTypeOf(bytes: Buffer): UploadedMaterialType | null {
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  // Office files are zip archives; the names of the parts are plain text in the archive's directory.
  if (bytes.length < 4 || bytes.readUInt32BE(0) !== 0x504b0304 || !bytes.includes("[Content_Types].xml")) return null;
  if (bytes.includes("vbaProject.bin")) return null;
  if (bytes.includes("word/document.xml")) return "docx";
  if (bytes.includes("ppt/presentation.xml")) return "pptx";
  return null;
}

/** A name safe to show and to save under: the last part of a path, without control or reserved characters, ending in the type. */
export function materialFileName(raw: string, type: UploadedMaterialType): string {
  // eslint-disable-next-line no-control-regex
  const last = (raw.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, " ").replace(/\s+/g, " ").trim();
  const base = last.replace(new RegExp(`\\.${type}$`, "i"), "").slice(0, 150).trim();
  return `${base || "document"}.${type}`;
}
