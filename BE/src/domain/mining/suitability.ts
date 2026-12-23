/**
 * Repository suitability (CF-04, design 06 §6): before anything is mined, what ArchTime can show for this repository and
 * why. Read at scan time from the files at HEAD, the tags and the root manifests; refined once a snapshot exists by its
 * dependency coverage (design 06 §6.1). The levels and thresholds are product guidance, not research results:
 * TS/JS ≥ 70 % of source files, at most SOURCE_FILE_LIMIT source files and coverage ≥ 60 % for "supported" (ASSUMPTION).
 */

export type SuitabilityLevel = "supported" | "partial" | "limited" | "unsupported";

export interface LanguageShare {
  language: string;
  files: number;
}

export interface RepositorySuitability {
  level: SuitabilityLevel;
  /** One sentence per reason, in English; the client translates by `code`. */
  reasons: { code: string; text: string }[];
  primaryLanguage: string | null;
  /** Share of source files ArchTime reads with its TypeScript/JavaScript parser (0–1). */
  tsJsShare: number;
  sourceFiles: number;
  languages: LanguageShare[];
  tags: number;
  monorepo: boolean;
  frameworks: string[];
  checkedAt: Date;
}

/** Source files by extension. TS/JS are parsed (AST); the others are read with patterns (regex), never evaluated. */
const LANGUAGE_OF: Record<string, string> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".mts": "TypeScript", ".cts": "TypeScript",
  ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
  ".java": "Java", ".kt": "Kotlin", ".cs": "C#", ".py": "Python", ".go": "Go", ".rb": "Ruby",
  ".c": "C/C++", ".h": "C/C++", ".cpp": "C/C++", ".hpp": "C/C++",
};
const PARSED = new Set(["TypeScript", "JavaScript"]);
/** Folders that hold no source of the project itself. */
const IGNORED = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.git|\.next|target|bin|obj)\//;
/** Above this many source files, mining every commit is slow: mining by tag is advised (ASSUMPTION, design 15). */
export const SOURCE_FILE_LIMIT = 5_000;
const TS_JS_SUPPORTED = 0.7;

const FRAMEWORKS: [string, string][] = [
  ["react", "React"], ["next", "Next.js"], ["vue", "Vue"], ["@angular/core", "Angular"], ["svelte", "Svelte"],
  ["express", "Express"], ["@nestjs/core", "NestJS"], ["fastify", "Fastify"], ["koa", "Koa"], ["electron", "Electron"],
];

export interface SuitabilityInput {
  /** Every path at HEAD, relative to the repository root. */
  files: readonly string[];
  tags: number;
  /** Root package.json, parsed; null when there is none or it is not JSON. */
  packageJson: Record<string, unknown> | null;
  checkedAt?: Date;
}

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

export function assessSuitability(input: SuitabilityInput): RepositorySuitability {
  const counts = new Map<string, number>();
  for (const path of input.files) {
    if (IGNORED.test(path) || /\.d\.ts$/.test(path)) continue;
    const language = LANGUAGE_OF[extensionOf(path)];
    if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  const languages = [...counts].map(([language, files]) => ({ language, files })).sort((a, b) => b.files - a.files || a.language.localeCompare(b.language));
  const sourceFiles = languages.reduce((sum, l) => sum + l.files, 0);
  const parsed = languages.filter(l => PARSED.has(l.language)).reduce((sum, l) => sum + l.files, 0);
  const tsJsShare = sourceFiles ? parsed / sourceFiles : 0;

  const pkg = input.packageJson;
  const deps = { ...(pkg?.dependencies as object | undefined), ...(pkg?.devDependencies as object | undefined) } as Record<string, unknown>;
  const frameworks = FRAMEWORKS.filter(([name]) => name in deps).map(([, label]) => label);
  const monorepo = !!pkg?.workspaces || input.files.some(f => f === "pnpm-workspace.yaml" || f === "lerna.json" || f === "nx.json" || f === "turbo.json");

  const reasons: RepositorySuitability["reasons"] = [];
  let level: SuitabilityLevel;
  if (!sourceFiles) {
    level = "unsupported";
    reasons.push({ code: "no-source", text: "No source file ArchTime can read was found at HEAD." });
  } else if (tsJsShare < TS_JS_SUPPORTED) {
    level = "limited";
    reasons.push({ code: "regex-language", text: `${languages[0].language} is the main language: its dependencies are read with patterns, not parsed, and this has not been evaluated.` });
  } else {
    level = "supported";
    if (sourceFiles > SOURCE_FILE_LIMIT) {
      level = "partial";
      reasons.push({ code: "large", text: `${sourceFiles} source files: mine by tag (milestones) rather than every commit.` });
    }
    if (monorepo) {
      level = "partial";
      reasons.push({ code: "monorepo", text: "A monorepo: the folder view shows one group per package; components may span packages." });
    }
  }
  if (sourceFiles && input.tags === 0) {
    if (level === "supported") level = "partial";
    reasons.push({ code: "no-tags", text: "No tags: Compare works commit by commit instead of release by release." });
  }
  if (level === "supported") reasons.push({ code: "ts-js", text: "TypeScript/JavaScript: dependencies are parsed from the source (the evaluated extractor)." });
  return {
    level, reasons, primaryLanguage: languages[0]?.language ?? null, tsJsShare: Math.round(tsJsShare * 1000) / 1000,
    sourceFiles, languages, tags: input.tags, monorepo, frameworks, checkedAt: input.checkedAt ?? new Date(),
  };
}

/**
 * The level once a snapshot's dependency coverage is known (design 06 §6.2): coverage below 40 % makes it limited,
 * 40–60 % at most partial. Coverage is the share of files with at least one internal dependency (0–1).
 */
export function refineWithCoverage(level: SuitabilityLevel, coverage: number | null): SuitabilityLevel {
  if (coverage === null || level === "unsupported" || level === "limited") return level;
  if (coverage < 0.4) return "limited";
  if (coverage < 0.6) return "partial";
  return level;
}
