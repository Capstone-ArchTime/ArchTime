/** What a snapshot keeps about how it was read; config/method.ts extractorLabel says what each one means. */
export const EXTRACTOR_LABELS = ["v1", "current", "java-types", "package-links", "no-package-links", "static-links", "no-static-package-links", "no-static-links"] as const;
export type ExtractorLabel = (typeof EXTRACTOR_LABELS)[number];
