import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { aliasConfigFrom, resolveGraphAliases, workspacePackageDirs } from '../../domain/architecture/aliasResolver.js';
import { isAnalyzable } from '../../domain/architecture/buildView.js';

// The dependency extractor mining runs on every commit: the files of a checkout and the imports between them.
// Moved out of MiningService unchanged so the extractor-accuracy evaluation (scripts/extractor-eval.ts, T33) measures
// exactly the code mining uses. Behaviour changes here change both, on purpose.

export type GraphNode = { id: string; name: string; type: string };
export type GraphEdge = { source: string; target: string; type: string };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };
/** What extractDependencies returns: the graph, plus the workspace package folders when aliases were resolved. */
export type ExtractedGraph = Graph & { packageDirs?: string[]; aliasesResolved?: number };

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
 *    0c5e1f8, docs/rq1-protocol.md §1). Mining uses it; changing the default changes every RQ1 result and requires a
 *    full re-run of the test set.
 *  - 'all-static': additionally `export ... from '<literal>'`, `import x = require('<literal>')`, `require('<literal>')`
 *    and `import('<literal>')` anywhere in the file (a template literal without substitutions counts as a literal), and
 *    the `.mjs`, `.cjs`, `.mts`, `.cts` extensions. Computed specifiers (`require(name)`, `import(\`./${x}\`)`) are never
 *    guessed. Used by the extractor evaluation to measure what the extended syntax would add; not used by mining.
 */
export type ModuleSyntax = 'es-import' | 'all-static';
export interface ExtractOptions {
  moduleSyntax?: ModuleSyntax;
  /** Extractor v2: rewrite imports through tsconfig paths, package.json imports/exports and workspace package names to the files they name. */
  resolveAliases?: boolean;
}

/** The extractor options of a method version (config/method.ts): v1 is the frozen 'es-import' extractor. */
export function extractorOptions(version: 'v1' | 'v2'): ExtractOptions {
  return version === 'v2' ? { moduleSyntax: 'all-static', resolveAliases: true } : {};
}

/** tsconfig.json and package.json files of a checkout, relative to it, skipping the folders the extractor skips. */
function configFiles(dirPath: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIPPED_DIRS.includes(e.name)) walk(full); }
      else if (e.name === 'tsconfig.json' || e.name === 'package.json') out.push(path.relative(dirPath, full).split(path.sep).join('/'));
    }
  };
  walk(dirPath);
  return out;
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
export function extractDependencies(dirPath: string, options: ExtractOptions = {}): ExtractedGraph {
  const moduleSyntax = options.moduleSyntax ?? 'es-import';
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  // --- TypeScript / JavaScript (AST-based) ---
  const tsFiles = getAllFiles(dirPath, JS_EXTENSIONS[moduleSyntax]);
  if (tsFiles.length > 0) {
    const program = ts.createProgram(tsFiles, { allowJs: true });
    for (const sourceFile of program.getSourceFiles()) {
      if (!sourceFile.isDeclarationFile && !sourceFile.fileName.includes('node_modules')) {
        const fileId = path.relative(dirPath, sourceFile.fileName).replace(/\\/g, '/');
        nodes.push({ id: fileId, name: path.basename(fileId), type: 'module' });
        for (const target of moduleSpecifiers(sourceFile, moduleSyntax)) {
          if (target.startsWith('.')) {
            const resolved = path.join(path.dirname(fileId), target).replace(/\\/g, '/');
            edges.push({ source: fileId, target: resolved, type: 'imports' });
          } else {
            edges.push({ source: fileId, target, type: 'imports' });
          }
        }
      }
    }
  }

  // --- C# / Java / Python / Go / Ruby / C/C++ (regex-based) ---
  const otherFiles = getAllFiles(dirPath, ['.cs', '.java', '.py', '.go', '.rb', '.c', '.cpp', '.h', '.hpp']);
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

  // Now extract imports and resolve them to file-ids via the namespace lookup
  for (const [fileId, content] of fileContents.entries()) {
    const ext = path.extname(fileId);
    const importedNamespaces: string[] = [];

    if (ext === '.cs') {
      for (const m of content.matchAll(/^using\s+(?:static\s+)?([\w.]+)\s*;/gm)) importedNamespaces.push(m[1]);
    } else if (ext === '.java') {
      for (const m of content.matchAll(/^import\s+(?:static\s+)?([\w.]+(?:\.\*)?)\s*;/gm)) {
        const imp = m[1].replace(/\.\*$/, '');
        importedNamespaces.push(imp);
      }
    } else if (ext === '.py') {
      for (const m of content.matchAll(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
        importedNamespaces.push(m[1] ?? m[2]);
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
    const possibleExts = ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.js', '.cs', '.java', '.py', '.go', '.rb', '.c', '.cpp', '.h', '.hpp'];
    for (const ext of possibleExts) {
      if (nodeIds.has(e.target + ext)) {
        e.target = e.target + ext;
        break;
      }
    }
  });

  // Deduplicate edges
  const seen = new Set<string>();
  const deduped = edges.filter(e => {
    const k = edgeKey(e);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (!options.resolveAliases) return { nodes, edges: deduped };

  // Extractor v2: imports through aliases become edges to the files they name (domain/architecture/aliasResolver.ts).
  const config = aliasConfigFrom(configFiles(dirPath), rel => {
    try { return fs.readFileSync(path.join(dirPath, rel), 'utf-8'); } catch { return null; }
  });
  const files = new Set(nodes.map(n => n.id).filter(isAnalyzable));
  const { edges: resolved, resolved: aliasesResolved } = resolveGraphAliases(files, config, deduped);
  const again = new Set<string>();
  const unique = resolved.filter(e => { const k = edgeKey(e); if (again.has(k) || e.source === e.target) return false; again.add(k); return true; });
  return { nodes, edges: unique, packageDirs: workspacePackageDirs(config), aliasesResolved };
}
