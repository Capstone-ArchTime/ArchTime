import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { resolveSpecifier } from '../../domain/architecture/buildView.js';
import { mergeReference, type ReferenceNote } from '../../domain/architecture/moduleReference.js';
import { javaDependencies } from './javaDependencies.js';
import { isManifestFile, packageImportResolver } from './packageImports.js';
import { moduleReferences } from './moduleReferences.js';
import { isAliasConfig } from './tsPathAliases.js';

// The dependency extractor mining runs on every commit: the files of a checkout and the imports between them.
// Moved out of MiningService unchanged so the extractor-accuracy evaluation (scripts/extractor-eval.ts, T33) measures
// exactly the code mining uses. Behaviour changes here change both, on purpose.

/** `computed`: how many `require(...)` and `import(...)` of the file name a path worked out while running (staticModules only). */
export type GraphNode = { id: string; name: string; type: string; computed?: number };
/** The note says how the module is named (staticModules only). */
export type GraphEdge = { source: string; target: string; type: string } & ReferenceNote;
/** `packageLinks`: how many imports only `packageImports` could link; absent without that option. */
export type Graph = {
  nodes: GraphNode[]; edges: GraphEdge[]; packageLinks?: number;
  /** What only `staticModules` could read: edges no plain import gives, .mjs/.cjs/.mts/.cts files, and files with a computed path. Absent without it. */
  staticLinks?: number;
};

export const edgeKey = (e: { source: string; target: string }) => `${e.source}\u0000${e.target}`;

/** Folders never analyzed: dependencies, build output, VCS and IDE data. */
const SKIPPED_DIRS = ['node_modules', '.git', 'bin', 'obj', 'target', '__pycache__', 'dist', 'build', '.vs', '.idea'];

export function getAllFiles(dirPath: string, exts: string[], arrayOfFiles: string[] = []): string[] {
  const base = path.basename(dirPath);
  if (SKIPPED_DIRS.includes(base)) return arrayOfFiles;

  const files = fs.readdirSync(dirPath);

  files.forEach(file => {
    const fullPath = path.join(dirPath, file);
    let isDir = false;
    try { isDir = fs.statSync(fullPath).isDirectory(); } catch { return; } // broken symlink
    if (isDir) {
      arrayOfFiles = getAllFiles(fullPath, exts, arrayOfFiles);
    } else {
      if (exts.some(ext => fullPath.endsWith(ext))) {
        arrayOfFiles.push(fullPath);
      }
    }
  });

  return arrayOfFiles;
}

/**
 * Which JavaScript/TypeScript module syntax becomes an edge.
 *  - 'es-import' (default): top-level `import ... from '<literal>'` declarations only (including `import type` and
 *    side-effect `import '<literal>'`). This is the extractor the frozen test-set method was mined with (BE commit
 *    0c5e1f8, docs/rq1-protocol.md §1). Mining with ARCHTIME_EXTRACTOR=v1 uses it; changing the default changes every RQ1 result and requires a
 *    full re-run of the test set. The product reads more: see `staticModules` below.
 *  - 'all-static': additionally `export ... from '<literal>'`, `import x = require('<literal>')`, `require('<literal>')`
 *    and `import('<literal>')` anywhere in the file (a template literal without substitutions counts as a literal), and
 *    the `.mjs`, `.cjs`, `.mts`, `.cts` extensions. Computed specifiers (`require(name)`, `import(\`./${x}\`)`) are never
 *    guessed. Used by the extractor evaluation to measure what the extended syntax would add; not used by mining.
 */
export type ModuleSyntax = 'es-import' | 'all-static';
export interface ExtractOptions {
  moduleSyntax?: ModuleSyntax;
  /**
   * Resolve Go imports through the module paths of the checkout's go.mod files (`module/x/y` is the package in the folder
   * x/y below that go.mod). Off (the frozen v1 extractor) Go imports are matched against package names, which an import
   * path almost never equals, so a Go repository has almost no edges. Mining turns it on unless ARCHTIME_EXTRACTOR=v1
   * (config/method.ts, decision Q-28).
   */
  goModules?: boolean;
  /**
   * Link a Java import to the file declaring the imported type, and add the types of the same package the code mentions
   * (javaDependencies.ts). Off (the frozen v1 extractor) an import links to every file of the type's package and of its
   * parent packages. Kotlin files are read the same way, together with the Java ones; without the option they are not
   * read at all. Mining turns it on unless ARCHTIME_EXTRACTOR=v1 (config/method.ts).
   */
  javaTypes?: boolean;
  /**
   * Link JavaScript/TypeScript imports that name a file of the repository through a path alias or the name of one of its
   * own packages (packageImports.ts). Off (the frozen v1 extractor) they stay as written, like imports of npm packages,
   * and give no dependency except `@/x` and `~/x` under `src` (buildView.ts). Mining turns it on unless
   * ARCHTIME_EXTRACTOR=v1 (config/method.ts).
   */
  packageImports?: boolean;
  /**
   * Read every way a JavaScript/TypeScript file names a module by a written path (moduleReferences.ts): re-exports,
   * `require`, `import x = require`, `import()` and `import("...")` types, in .mjs/.cjs/.mts/.cts files too, and tell imports
   * of types only apart. Off (the frozen v1 extractor) `moduleSyntax` decides. Mining turns it on unless
   * ARCHTIME_EXTRACTOR=v1 (config/method.ts).
   */
  staticModules?: boolean;
}

/** The import paths of a Go file: `import "x"`, `import alias "x"` and every line of `import ( ... )` blocks. */
export function goImports(content: string): string[] {
  const code = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const paths: string[] = [];
  for (const block of code.matchAll(/^\s*import\s*\(([\s\S]*?)\)/gm)) {
    for (const m of block[1].matchAll(/^\s*(?:[\w.]+\s+)?"([^"]+)"/gm)) paths.push(m[1]);
  }
  for (const m of code.matchAll(/^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/gm)) paths.push(m[1]);
  return paths;
}

/**
 * The Go files of each package, by import path: every go.mod gives its folder's module path, and a folder below it is the
 * package `<module>/<folder>`. A file belongs to the nearest go.mod above it. Test files are not part of what an import gets.
 */
export function goPackages(goFiles: string[], modules: { dir: string; path: string }[]): Map<string, string[]> {
  const byDepth = [...modules].sort((a, b) => b.dir.length - a.dir.length);
  const packages = new Map<string, string[]>();
  for (const file of goFiles) {
    if (file.endsWith('_test.go')) continue;
    const dir = path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
    const owner = byDepth.find(m => m.dir === '' || dir === m.dir || dir.startsWith(`${m.dir}/`));
    if (!owner) continue;
    const rest = owner.dir === '' ? dir : dir.slice(owner.dir.length).replace(/^\//, '');
    const importPath = rest ? `${owner.path}/${rest}` : owner.path;
    packages.set(importPath, [...(packages.get(importPath) ?? []), file]);
  }
  return packages;
}

const JS_EXTENSIONS: Record<ModuleSyntax, string[]> = {
  'es-import': ['.ts', '.tsx', '.js', '.jsx'],
  'all-static': ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'],
};

/** A string literal or a template literal without substitutions; null for anything computed. */
function literalText(node: ts.Node | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

/**
 * The module specifiers a JS/TS source file names, in source order, for the given syntax profile. Pure (AST only), so the
 * syntax coverage is unit-testable without a checkout.
 */
export function moduleSpecifiers(sourceFile: ts.SourceFile, moduleSyntax: ModuleSyntax = 'es-import'): string[] {
  const out: string[] = [];
  if (moduleSyntax === 'es-import') {
    ts.forEachChild(sourceFile, node => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) out.push(node.moduleSpecifier.text);
    });
    return out;
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) out.push(node.moduleSpecifier.text);
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) out.push(node.moduleSpecifier.text);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const text = literalText(node.moduleReference.expression);
      if (text !== null) out.push(text);
    } else if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require' && node.arguments.length === 1;
      if (isDynamicImport || isRequire) {
        const text = literalText(node.arguments[0]);
        if (text !== null) out.push(text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out;
}

/**
 * Files and import edges of the checkout at `dirPath`. TypeScript/JavaScript is read with the TypeScript parser
 * (see ModuleSyntax for which declarations count); C#, Java, Python, Go, Ruby and C/C++ with regular expressions. Edge
 * targets are import specifiers joined with the importer's folder, or package names; fileDependencies
 * (domain/architecture/buildView.ts) resolves them to files.
 */
export function extractDependencies(dirPath: string, options: ExtractOptions = {}): Graph {
  const moduleSyntax = options.moduleSyntax ?? 'es-import';
  const goModules = options.goModules ?? false;
  const javaTypes = options.javaTypes ?? false;
  const staticModules = options.staticModules ?? false;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  /** Edges not written as a relative path: linked below once every file is known (packageImports only). */
  const named: GraphEdge[] = [];

  // --- TypeScript / JavaScript (AST-based) ---
  // Each file is parsed on its own and dropped before the next: only its syntax is read, so a ts.Program, which keeps
  // every file of the checkout plus the default lib in memory at once (~200 MB for this repository), is not needed.
  for (const absPath of getAllFiles(dirPath, JS_EXTENSIONS[staticModules ? 'all-static' : moduleSyntax])) {
    const text = ts.sys.readFile(absPath);
    if (text === undefined) continue;
    const sourceFile = ts.createSourceFile(absPath, text, ts.ScriptTarget.Latest);
    if (sourceFile.isDeclarationFile) continue;
    const fileId = path.relative(dirPath, absPath).replace(/\\/g, '/');
    const read = staticModules ? moduleReferences(sourceFile) : null;
    nodes.push({ id: fileId, name: path.basename(fileId), type: 'module', ...(read?.computed ? { computed: read.computed } : {}) });
    const written = read ? read.references : moduleSpecifiers(sourceFile, moduleSyntax).map(specifier => ({ specifier, via: undefined, typeOnly: undefined }));
    for (const { specifier: target, via, typeOnly } of written) {
      const how = { ...(typeOnly ? { typeOnly } : {}), ...(via ? { via: [via] } : {}) };
      if (target.startsWith('.')) {
        const resolved = path.join(path.dirname(fileId), target).replace(/\\/g, '/');
        edges.push({ source: fileId, target: resolved, type: 'imports', ...how });
      } else {
        const edge: GraphEdge = { source: fileId, target, type: 'imports', ...how };
        edges.push(edge);
        named.push(edge);
      }
    }
  }

  let packageLinks = 0;
  if (options.packageImports && named.length) {
    const read = (files: string[]) => new Map(files.flatMap((f): [string, string][] => {
      try { return [[path.relative(dirPath, f).replace(/\\/g, '/'), fs.readFileSync(f, 'utf-8')]]; } catch { return []; }
    }));
    const data = getAllFiles(dirPath, ['.json', 'pnpm-workspace.yaml']);
    const known = new Set(nodes.map(n => n.id));
    const resolve = packageImportResolver(known, read(data.filter(f => isManifestFile(path.basename(f)))), read(data.filter(f => isAliasConfig(path.basename(f)))));
    for (const edge of named) {
      const file = resolve(edge.source, edge.target);
      // An import the views resolve as written (`@/x` under src) is kept as written, like in the snapshots mined before.
      if (file && file !== edge.source && file !== resolveSpecifier(known, edge.source, edge.target)) { edge.target = file; packageLinks++; }
    }
  }

  // --- C# / Java / Kotlin / Python / Go / Ruby / C/C++ (regex-based) ---
  const otherFiles = getAllFiles(dirPath, [...(javaTypes ? ['.kt'] : []), '.cs', '.java', '.py', '.go', '.rb', '.c', '.cpp', '.h', '.hpp']);
  // Build a lookup: namespace/package → list of file ids that define it
  const nsToFiles = new Map<string, string[]>();
  const fileContents = new Map<string, string>();

  for (const absPath of otherFiles) {
    const fileId = path.relative(dirPath, absPath).replace(/\\/g, '/');
    nodes.push({ id: fileId, name: path.basename(fileId), type: 'module' });
    let content: string;
    try { content = fs.readFileSync(absPath, 'utf-8'); } catch { continue; }
    fileContents.set(fileId, content);

    // Extract the namespace / package this file belongs to
    const ext = path.extname(absPath);
    let ns: string | null = null;
    if (ext === '.cs') {
      const m = content.match(/^namespace\s+([\w.]+)/m);
      ns = m?.[1] ?? null;
    } else if (ext === '.java') {
      const m = content.match(/^package\s+([\w.]+)/m);
      ns = m?.[1] ?? null;
    } else if (ext === '.py') {
      // Use directory-based module path: Services/Auth/views.py → Services.Auth.views
      ns = fileId.replace(/\//g, '.').replace(/\.py$/, '');
    } else if (ext === '.go') {
      const m = content.match(/^package\s+(\w+)/m);
      ns = m?.[1] ?? null;
    } else if (ext === '.rb') {
      // Ruby: use directory-based module path like Python
      ns = fileId.replace(/\//g, '::').replace(/\.rb$/, '');
    } else if (['.c', '.cpp', '.h', '.hpp'].includes(ext)) {
      // C/C++: use directory-based path
      ns = fileId;
    }
    if (ns) {
      const arr = nsToFiles.get(ns) ?? [];
      arr.push(fileId);
      nsToFiles.set(ns, arr);
    }
  }

  // Go packages by import path, from the checkout's go.mod files (goModules only, and only when there is Go code).
  const goFiles = [...fileContents.keys()].filter(f => f.endsWith('.go'));
  const goByImport = goModules && goFiles.length > 0 ? goPackages(
    goFiles,
    getAllFiles(dirPath, ['go.mod']).filter(f => path.basename(f) === 'go.mod').flatMap(f => {
      let text = '';
      try { text = fs.readFileSync(f, 'utf-8'); } catch { return []; }
      const m = text.match(/^\s*module\s+"?([^"\s]+)"?/m);
      const dir = path.relative(dirPath, path.dirname(f)).replace(/\\/g, '/');
      return m ? [{ dir, path: m[1] }] : [];
    }),
  ) : null;

  // Java and Kotlin files by the types they use (javaTypes only).
  const javaByType = javaTypes ? javaDependencies(fileContents) : null;

  // Now extract imports and resolve them to file-ids via the namespace lookup
  for (const [fileId, content] of fileContents.entries()) {
    const ext = path.extname(fileId);
    const importedNamespaces: string[] = [];

    if (ext === '.cs') {
      for (const m of content.matchAll(/^using\s+(?:static\s+)?([\w.]+)\s*;/gm)) importedNamespaces.push(m[1]);
    } else if ((ext === '.java' || ext === '.kt') && javaByType) {
      for (const t of javaByType.get(fileId) ?? []) edges.push({ source: fileId, target: t, type: 'imports' });
    } else if (ext === '.java') {
      for (const m of content.matchAll(/^import\s+(?:static\s+)?([\w.]+(?:\.\*)?)\s*;/gm)) {
        const imp = m[1].replace(/\.\*$/, '');
        importedNamespaces.push(imp);
      }
    } else if (ext === '.py') {
      for (const m of content.matchAll(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
        importedNamespaces.push(m[1] ?? m[2]);
      }
    } else if (ext === '.go' && goByImport) {
      // An import path names a package (a folder): an edge to each of its files. Standard library and third-party paths
      // are not in the checkout and give no edge.
      for (const importPath of goImports(content)) {
        for (const t of goByImport.get(importPath) ?? []) if (t !== fileId) edges.push({ source: fileId, target: t, type: 'imports' });
      }
    } else if (ext === '.go') {
      // Go imports are paths like "project/pkg/auth"
      for (const m of content.matchAll(/^\s*"([^"]+)"/gm)) importedNamespaces.push(m[1]);
    } else if (ext === '.rb') {
      // Ruby: require 'lib/foo' or require_relative '../bar'
      for (const m of content.matchAll(/^\s*require(?:_relative)?\s+['"]([^'"]+)['"]/gm)) {
        let target = m[1];
        if (m[0].includes('require_relative')) {
          target = path.join(path.dirname(fileId), target).replace(/\\/g, '/');
        }
        // Push as edge directly; normalization will try adding .rb extension
        const resolved = target.endsWith('.rb') ? target : target;
        edges.push({ source: fileId, target: resolved, type: 'imports' });
        // Also track as namespace for prefix matching
        importedNamespaces.push(target.replace(/\//g, '::').replace(/\.rb$/, ''));
      }
    } else if (['.c', '.cpp', '.h', '.hpp'].includes(ext)) {
      // C/C++: #include "local/header.h" (skip <system> includes)
      for (const m of content.matchAll(/^\s*#include\s+"([^"]+)"/gm)) {
        let target = m[1];
        // Resolve relative to the current file's directory
        const resolved = path.join(path.dirname(fileId), target).replace(/\\/g, '/');
        edges.push({ source: fileId, target: resolved, type: 'includes' });
        // Also try from repo root
        if (resolved !== target) {
          edges.push({ source: fileId, target: target, type: 'includes' });
        }
      }
    }

    for (const ns of importedNamespaces) {
      // Exact match
      const targets = nsToFiles.get(ns);
      if (targets) {
        for (const t of targets) {
          if (t !== fileId) edges.push({ source: fileId, target: t, type: 'imports' });
        }
        continue;
      }
      // Prefix match: using Services.Auth → find all files whose namespace starts with that
      for (const [key, files] of nsToFiles.entries()) {
        if (key.startsWith(ns + '.') || ns.startsWith(key + '.')) {
          for (const t of files) {
            if (t !== fileId) edges.push({ source: fileId, target: t, type: 'imports' });
          }
        }
      }
    }
  }

  // Normalize edge targets to map to actual fileIds if they exist
  const nodeIds = new Set(nodes.map(n => n.id));
  edges.forEach(e => {
    const possibleExts = ['.ts', '.tsx', '.js', '.jsx', ...(staticModules ? ['.mts', '.cts', '.mjs', '.cjs'] : []), '/index.ts', '/index.js', '.cs', '.java', '.py', '.go', '.rb', '.c', '.cpp', '.h', '.hpp'];
    for (const ext of possibleExts) {
      if (nodeIds.has(e.target + ext)) {
        e.target = e.target + ext;
        break;
      }
    }
  });

  // Deduplicate edges
  const seen = new Map<string, GraphEdge>(), plain = new Set<string>();
  const deduped = edges.filter(e => {
    const k = edgeKey(e), first = seen.get(k);
    if (!e.via) plain.add(k);
    if (first) { mergeReference(first, e); return false; }
    seen.set(k, e);
    return true;
  });

  const staticLinks = deduped.filter(e => !plain.has(edgeKey(e))).length + nodes.filter(n => n.computed || /\.[cm][jt]s$/.test(n.id)).length;
  return { nodes, edges: deduped, ...(options.packageImports ? { packageLinks } : {}), ...(staticModules ? { staticLinks } : {}) };
}
