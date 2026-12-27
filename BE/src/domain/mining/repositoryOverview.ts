/**
 * The repository at a glance: what it is written in, what it is built with, who writes it and how it is released. Read at
 * scan time from the tree, the manifests, the README and the history of the default branch; nothing in it is executed.
 * Unlike the suitability (suitability.ts, what ArchTime can show), nothing here decides what the product does.
 */

export interface RepositoryLanguage { language: string; bytes: number; files: number }
export type TechnologyKind = "framework" | "data" | "testing" | "tooling";
export interface Technology { name: string; kind: TechnologyKind }
export interface RepositoryContributor { name: string; commits: number }

export interface RepositoryOverview {
  /** Largest first, by the size of the files. Documents, data and configuration are not counted. */
  languages: RepositoryLanguage[];
  /** Every file on the default branch, and their size. */
  files: number;
  bytes: number;
  technologies: Technology[];
  /** SPDX id of a licence recognised in the licence file or a manifest; "other" for a licence file not recognised. */
  license: string | null;
  /** What the repository says it is: the description in its manifest, else the first paragraph of its README, as plain text. */
  about: { text: string; from: "package.json" | "README" } | null;
  /** By the author names in Git: one person who used two names counts twice. Bots are left out. */
  contributors: { count: number; top: RepositoryContributor[] };
  tags: number;
  latestTag: { name: string; date: string | null } | null;
  branch: string | null;
  checkedAt: Date;
}

export interface TreeFile { path: string; bytes: number }

/** Reads `git ls-tree -r -l -z`; links and submodules are left out. */
export function parseTree(raw: string): TreeFile[] {
  const files: TreeFile[] = [];
  for (const line of raw.split("\0")) {
    const m = /^(\d{6}) blob [0-9a-f]+ +(\d+)\t([\s\S]+)$/.exec(line);
    if (m && m[1] !== "120000") files.push({ path: m[3], bytes: Number(m[2]) });
  }
  return files;
}

/** Reads `git shortlog -s -n`. Accounts of robots are not people, and an address used as a name loses its domain. */
export function parseContributors(raw: string, top = 5): RepositoryOverview["contributors"] {
  const people = raw.split("\n").map(line => /^\s*(\d+)\t(.+)$/.exec(line)).filter(m => m !== null)
    .map(m => ({ name: m[2].trim().replace(/@\S+$/, ""), commits: Number(m[1]) })).filter(p => p.name && !/\[bot\]$/i.test(p.name));
  return { count: people.length, top: people.slice(0, top) };
}

const LANGUAGE_OF: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  java: "Java", kt: "Kotlin", kts: "Kotlin", scala: "Scala", groovy: "Groovy", gradle: "Gradle",
  cs: "C#", vb: "Visual Basic", fs: "F#", py: "Python", go: "Go", rb: "Ruby", php: "PHP", rs: "Rust", swift: "Swift", dart: "Dart",
  c: "C", h: "C", cpp: "C++", cc: "C++", cxx: "C++", hpp: "C++", m: "Objective-C", lua: "Lua", r: "R", ex: "Elixir", exs: "Elixir",
  html: "HTML", htm: "HTML", css: "CSS", scss: "SCSS", sass: "Sass", less: "Less", vue: "Vue", svelte: "Svelte", astro: "Astro",
  sh: "Shell", bash: "Shell", ps1: "PowerShell", bat: "Batchfile", cmd: "Batchfile", sql: "SQL", tf: "HCL",
};
/** Folders with nothing written for the project (generated or copied in), and documentation. */
const NOT_OURS = /(^|\/)(node_modules|bower_components|dist|build|out|coverage|vendor|third_party|\.git|\.next|target|bin|obj)\//;
const DOCUMENTATION = /^docs?\//i;
const GENERATED = /(\.min\.(js|css)|\.d\.ts|\.bundle\.js)$/;

export function languageOf(path: string): string | null {
  if (NOT_OURS.test(path) || DOCUMENTATION.test(path) || GENERATED.test(path)) return null;
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/^Dockerfile(\.|$)/.test(name)) return "Dockerfile";
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return Object.hasOwn(LANGUAGE_OF, ext) ? LANGUAGE_OF[ext] : null;
}

export function languagesOf(files: readonly TreeFile[]): RepositoryLanguage[] {
  const by = new Map<string, RepositoryLanguage>();
  for (const f of files) {
    const language = f.bytes > 0 ? languageOf(f.path) : null;
    if (!language) continue;
    const row = by.get(language) ?? { language, bytes: 0, files: 0 };
    row.bytes += f.bytes; row.files += 1;
    by.set(language, row);
  }
  return [...by.values()].sort((a, b) => b.bytes - a.bytes || a.language.localeCompare(b.language));
}

/** npm packages by exact name; the first name found for a technology is enough. */
const NPM: [string, string, TechnologyKind][] = [
  ["react", "React", "framework"], ["next", "Next.js", "framework"], ["vue", "Vue", "framework"], ["nuxt", "Nuxt", "framework"], ["@angular/core", "Angular", "framework"],
  ["svelte", "Svelte", "framework"], ["express", "Express", "framework"], ["@nestjs/core", "NestJS", "framework"], ["fastify", "Fastify", "framework"], ["koa", "Koa", "framework"],
  ["electron", "Electron", "framework"], ["react-native", "React Native", "framework"], ["antd", "Ant Design", "framework"], ["tailwindcss", "Tailwind CSS", "framework"],
  ["mongoose", "MongoDB", "data"], ["mongodb", "MongoDB", "data"], ["pg", "PostgreSQL", "data"], ["mysql2", "MySQL", "data"], ["mysql", "MySQL", "data"], ["sqlite3", "SQLite", "data"], ["better-sqlite3", "SQLite", "data"],
  ["redis", "Redis", "data"], ["ioredis", "Redis", "data"], ["prisma", "Prisma", "data"], ["@prisma/client", "Prisma", "data"], ["typeorm", "TypeORM", "data"], ["sequelize", "Sequelize", "data"], ["drizzle-orm", "Drizzle", "data"],
  ["jest", "Jest", "testing"], ["vitest", "Vitest", "testing"], ["mocha", "Mocha", "testing"], ["cypress", "Cypress", "testing"], ["@playwright/test", "Playwright", "testing"],
  ["vite", "Vite", "tooling"], ["webpack", "webpack", "tooling"], ["rollup", "Rollup", "tooling"], ["turbo", "Turborepo", "tooling"], ["nx", "Nx", "tooling"],
];
/** Used while building, so projects list them among their development packages; any other framework found there only serves the tests. */
const BUILD_TIME = new Set(["svelte", "tailwindcss", "electron", "prisma"]);
/** Parts of a repository that show or check the product rather than being it: what they use is not what it is built with. */
const BESIDE = /(^|\/)(docs?|examples?|samples?|demos?|sandbox|playground|website|tests?|__tests__|fixtures?|benchmarks?|templates?)\//i;
/** Words looked for in the manifests of other ecosystems (Maven, Gradle, pip, Go, .NET, Composer, Bundler). */
const OTHER: [RegExp, string, TechnologyKind][] = [
  [/spring-boot/, "Spring Boot", "framework"], [/quarkus/, "Quarkus", "framework"], [/hibernate|spring-boot-starter-data-jpa/, "JPA / Hibernate", "data"],
  [/\bdjango\b/i, "Django", "framework"], [/\bflask\b/i, "Flask", "framework"], [/\bfastapi\b/i, "FastAPI", "framework"], [/\bsqlalchemy\b/i, "SQLAlchemy", "data"], [/\bpytest\b/i, "pytest", "testing"],
  [/gin-gonic\/gin/, "Gin", "framework"], [/Microsoft\.NET\.Sdk\.Web|Microsoft\.AspNetCore/, "ASP.NET Core", "framework"], [/Microsoft\.EntityFrameworkCore/, "Entity Framework Core", "data"],
  [/laravel\/framework/, "Laravel", "framework"], [/gem ['"]rails['"]/, "Ruby on Rails", "framework"],
  [/junit/i, "JUnit", "testing"], [/postgresql|psycopg|jackc\/pgx/i, "PostgreSQL", "data"], [/mysql-connector|pymysql/i, "MySQL", "data"], [/mongodb|pymongo/i, "MongoDB", "data"],
];
const PATHS: [RegExp, string, TechnologyKind][] = [
  [/(^|\/)Dockerfile(\.[^/]+)?$/, "Docker", "tooling"], [/(^|\/)(docker-)?compose(\.[\w-]+)?\.ya?ml$/, "Docker Compose", "tooling"], [/^\.github\/workflows\/[^/]+\.ya?ml$/, "GitHub Actions", "tooling"],
  [/^\.gitlab-ci\.yml$/, "GitLab CI", "tooling"], [/^Jenkinsfile$/, "Jenkins", "tooling"], [/\.tf$/, "Terraform", "tooling"], [/(^|\/)pom\.xml$/, "Maven", "tooling"], [/(^|\/)build\.gradle(\.kts)?$/, "Gradle", "tooling"],
];
const KINDS: TechnologyKind[] = ["framework", "data", "testing", "tooling"];
const MANIFEST = /^(package\.json|pom\.xml|build\.gradle(\.kts)?|requirements\.txt|pyproject\.toml|go\.mod|composer\.json|Gemfile|[^/]+\.csproj)$/;
const MAX_MANIFESTS = 20, MAX_MANIFEST_BYTES = 512_000;

/** The files whose text is needed: manifests near the root, the licence and the README, none of them too large to read. */
export function filesToRead(files: readonly TreeFile[]): { manifests: string[]; license: string | null; readme: string | null } {
  const small = files.filter(f => f.bytes > 0 && f.bytes <= MAX_MANIFEST_BYTES && !NOT_OURS.test(f.path));
  const depth = (p: string) => p.split("/").length;
  const root = (re: RegExp) => small.map(f => f.path).filter(p => re.test(p)).sort()[0] ?? null;
  return {
    manifests: small.map(f => f.path).filter(p => depth(p) <= 4 && !BESIDE.test(p) && MANIFEST.test(p.slice(p.lastIndexOf("/") + 1)))
      .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b)).slice(0, MAX_MANIFESTS),
    license: root(/^(licen[cs]e|copying)(\.(md|txt|rst))?$/i),
    readme: root(/^readme(\.(md|markdown|txt))?$/i),
  };
}

function parsedJson(text: string): Record<string, unknown> | null {
  try { const v = JSON.parse(text) as unknown; return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null; } catch { return null; }
}

export function technologiesOf(paths: readonly string[], manifests: ReadonlyMap<string, string>): Technology[] {
  const found = new Map<string, Technology>();
  const add = (name: string, kind: TechnologyKind) => { if (!found.has(name)) found.set(name, { name, kind }); };
  for (const [path, text] of manifests) {
    if (path.endsWith("package.json")) {
      const pkg = parsedJson(text);
      const runtime = { ...(pkg?.dependencies as object | undefined), ...(pkg?.peerDependencies as object | undefined) };
      const development = { ...(pkg?.devDependencies as object | undefined) };
      for (const [name, label, kind] of NPM) {
        const counts = kind === "testing" || kind === "tooling" || BUILD_TIME.has(name);
        if (Object.hasOwn(runtime, name) || (counts && Object.hasOwn(development, name))) add(label, kind);
      }
    } else for (const [re, label, kind] of OTHER) if (re.test(text)) add(label, kind);
  }
  const ours = paths.filter(p => !NOT_OURS.test(p));
  for (const [re, label, kind] of PATHS) if (ours.some(p => re.test(p))) add(label, kind);
  return [...found.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** Recognises the usual licences by their own title or wording; the order matters (LGPL and AGPL also name the GPL). */
const LICENSES: [RegExp, string][] = [
  [/apache license\s+version 2\.0/i, "Apache-2.0"], [/gnu affero general public license/i, "AGPL-3.0"], [/gnu lesser general public license/i, "LGPL"],
  [/gnu general public license\s+version 3/i, "GPL-3.0"], [/gnu general public license\s+version 2/i, "GPL-2.0"], [/mozilla public license,? version 2\.0/i, "MPL-2.0"],
  [/this is free and unencumbered software released into the public domain/i, "Unlicense"],
  [/permission is hereby granted, free of charge, to any person obtaining a copy/i, "MIT"],
  [/permission to use, copy, modify, and(\/or)? distribute this software for any purpose/i, "ISC"],
  [/redistribution and use in source and binary forms[\s\S]*neither the name/i, "BSD-3-Clause"], [/redistribution and use in source and binary forms/i, "BSD-2-Clause"],
];

export function licenseOf(text: string | null, manifests: ReadonlyMap<string, string>): string | null {
  if (text?.trim()) {
    const flat = text.replace(/\s+/g, " ");
    return LICENSES.find(([re]) => re.test(flat))?.[1] ?? "other";
  }
  const declared = parsedJson(manifests.get("package.json") ?? "")?.license;
  return typeof declared === "string" && /^[\w.+-]{2,40}$/.test(declared) && declared !== "UNLICENSED" ? declared : null;
}

/** The first paragraph of prose of a README: no title, badges, pictures, tables, lists, code, notices or advertisements (quotes, or mostly a link). */
export function readmeAbout(readme: string | null, max = 280): string | null {
  if (!readme) return null;
  const text = readme.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, "\n");
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split("\n").map(l => l.trim()).filter(l => l && !/^(#|>|={3,}|-{3,}|[|]|[-*+] |\d+\. |\[[^\]]+\]:)/.test(l));
    const joined = lines.join(" "), links = [...joined.matchAll(/(?<!!)\[([^\]]*)\]\([^)]*\)|<a\s[^>]*>([\s\S]*?)<\/a>/g)].reduce((sum, m) => sum + (m[1] ?? m[2] ?? "").length, 0);
    const prose = joined.replace(/!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])/g, "").replace(/\[([^\]]*)\](\([^)]*\)|\[[^\]]*\])/g, "$1")
      .replace(/<[^>]+>/g, "").replace(/[*`]|__|(^|\s)>\s?/g, " ").replace(/\s+/g, " ").trim();
    if (prose.length < 30 || links > prose.length / 2 || !/\p{L}{2,}\s+\p{L}/u.test(prose)) continue;
    if (prose.length <= max) return prose;
    const cut = prose.slice(0, max);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).replace(/[\s,;:.–—-]+$/, "")}…`;
  }
  return null;
}

export function aboutOf(readme: string | null, manifests: ReadonlyMap<string, string>): RepositoryOverview["about"] {
  const described = parsedJson(manifests.get("package.json") ?? "")?.description;
  if (typeof described === "string" && described.trim().length >= 15) return { text: described.replace(/\s+/g, " ").trim().slice(0, 280), from: "package.json" };
  const text = readmeAbout(readme);
  return text ? { text, from: "README" } : null;
}

export interface RepositoryOverviewInput {
  files: readonly TreeFile[];
  /** The text of the files filesToRead asked for, those that could be read. */
  manifests: ReadonlyMap<string, string>;
  license: string | null;
  readme: string | null;
  contributors: RepositoryOverview["contributors"];
  tags: number;
  latestTag: RepositoryOverview["latestTag"];
  branch: string | null;
  checkedAt?: Date;
}

export function repositoryOverview(input: RepositoryOverviewInput): RepositoryOverview {
  return {
    languages: languagesOf(input.files),
    files: input.files.length,
    bytes: input.files.reduce((sum, f) => sum + f.bytes, 0),
    technologies: technologiesOf(input.files.map(f => f.path), input.manifests),
    license: licenseOf(input.license, input.manifests),
    about: aboutOf(input.readme, input.manifests),
    contributors: input.contributors, tags: input.tags, latestTag: input.latestTag, branch: input.branch,
    checkedAt: input.checkedAt ?? new Date(),
  };
}
