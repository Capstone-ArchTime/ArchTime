import ts from 'typescript';
import type { ReferenceKind } from '../../domain/architecture/moduleReference.js';

// Every way a JavaScript/TypeScript file names another module that can be read without running it. Mining's current
// extractor uses it (config/method.ts); the frozen v1 extractor and the evaluation's 'all-static' profile keep their own
// reading in DependencyExtractor.moduleSpecifiers.
//
// Read from the syntax tree, so a comment or a string that looks like an import is none. Node's loader is followed under
// every name a file gives it: `require`, `module.require`, `createRequire(...)`, `const load = require`. Not read, but counted
// as `computed` so that nothing is called gone because of it: a path worked out while running, `require.resolve` of a file,
// and the loader handed to other code. Not read at all: AMD `define([...])`, `/// <reference path>`, `eval` and JSDoc types. A
// named import of something that is only a type, written without `type`, needs the type checker: it counts as used while running.

export interface ModuleReference {
  specifier: string;
  /** Absent for `import ... from` and `import "x"`. */
  via?: ReferenceKind;
  /** Gone after compiling: the file needs only the types of the other one. */
  typeOnly?: true;
}
export interface ModuleReferences {
  references: ModuleReference[];
  /** `require(name)`, `import(name)` and the like: a dependency may be there that this reading cannot see. */
  computed: number;
}

const literal = (node: ts.Node | undefined): string | null =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;

const everyTypeOnly = (elements: readonly { isTypeOnly: boolean }[]) => elements.length > 0 && elements.every(e => e.isTypeOnly);

function importsTypesOnly(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  return !clause.name && !!clause.namedBindings && ts.isNamedImports(clause.namedBindings) && everyTypeOnly(clause.namedBindings.elements);
}

/** What a name stands for: Node's `require` function, or the `module` object that carries it. */
type Loader = 'require' | 'module' | 'createRequire';
type Names = ReadonlyMap<string, Loader | null>;
const GLOBALS: Names = new Map([['require', 'require'], ['module', 'module'], ['createRequire', 'createRequire']]);

const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node) ? bare(node.expression) : node;

/** `a.b` and `a["b"]`. */
function member(node: ts.Expression): { of: ts.Expression; name: string } | null {
  if (ts.isPropertyAccessExpression(node)) return { of: node.expression, name: node.name.text };
  const name = ts.isElementAccessExpression(node) ? literal(node.argumentExpression) : null;
  return name === null ? null : { of: (node as ts.ElementAccessExpression).expression, name };
}

function loaderOf(expression: ts.Expression | undefined, names: Names): Loader | null {
  if (!expression) return null;
  const node = bare(expression);
  if (ts.isIdentifier(node)) return names.get(node.text) ?? null;
  const at = member(node);
  if (at) {
    if (at.name === 'createRequire') return 'createRequire';
    const of = loaderOf(at.of, names);
    if (of === 'module' && at.name === 'require') return 'require';
    if (of === 'require' && at.name === 'main') return 'module';
    return at.name === 'mainModule' && ts.isIdentifier(at.of) && at.of.text === 'process' ? 'module' : null;
  }
  if (ts.isCallExpression(node)) {
    if (loaderOf(node.expression, names) === 'createRequire') return 'require';
    const bound = member(bare(node.expression));
    return bound?.name === 'bind' && loaderOf(bound.of, names) === 'require' ? 'require' : null;
  }
  if (ts.isConditionalExpression(node)) return loaderOf(node.whenTrue, names) ?? loaderOf(node.whenFalse, names);
  if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind;
    if (kind === ts.SyntaxKind.CommaToken) return loaderOf(node.right, names);
    if (kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken || kind === ts.SyntaxKind.AmpersandAmpersandToken) return loaderOf(node.right, names) ?? loaderOf(node.left, names);
  }
  return null;
}

/** The names inside `scope`: those it gives to a loader, and those of a loader it gives to something of its own. */
function namesIn(scope: ts.Node, outer: Names): Names {
  let names: Map<string, Loader | null> | null = null;
  const set = (name: string, what: Loader | null) => {
    if ((names ?? outer).get(name) === what || (!what && !(names ?? outer).has(name))) return;
    (names ??= new Map(outer)).set(name, what);
  };
  const bind = (name: ts.BindingName, value: Loader | null) => {
    if (ts.isIdentifier(name)) { set(name.text, value); return; }
    for (const e of name.elements) {
      if (!ts.isBindingElement(e)) continue;
      const key = e.propertyName ?? e.name;
      bind(e.name, value === 'module' && ts.isIdentifier(key) && key.text === 'require' ? 'require' : null);
    }
  };
  if (ts.isFunctionLike(scope)) for (const p of scope.parameters) bind(p.name, null);
  if (ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope)) {
    for (const s of scope.statements) {
      if (ts.isFunctionDeclaration(s) && s.name && s.body) set(s.name.text, null);
      else if (ts.isVariableStatement(s) && !s.modifiers?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword)) {
        for (const d of s.declarationList.declarations) bind(d.name, loaderOf(d.initializer, names ?? outer));
      } else if (ts.isImportDeclaration(s) && s.importClause) {
        const { name, namedBindings: b } = s.importClause;
        if (name) set(name.text, null);
        if (b && ts.isNamespaceImport(b)) set(b.name.text, null);
        else if (b) for (const e of b.elements) set(e.name.text, (e.propertyName ?? e.name).text === 'createRequire' ? 'createRequire' : null);
      }
    }
  }
  return names ?? outer;
}

/** Whether `parent` hands the value of `node`, one of its parts, to code this reading does not follow. */
function passes(parent: ts.Node, node: ts.Node): boolean {
  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) return !!parent.arguments?.some(a => a === node);
  if (ts.isBinaryExpression(parent)) return parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node;
  if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) return parent.initializer === node;
  return ts.isReturnStatement(parent) || ts.isArrayLiteralExpression(parent) || (ts.isArrowFunction(parent) && parent.body === node);
}

/** The modules a file names, in source order. */
export function moduleReferences(sourceFile: ts.SourceFile): ModuleReferences {
  const references: ModuleReference[] = [];
  let computed = 0;
  const add = (specifier: string | null, via?: ReferenceKind, typeOnly = false) => {
    if (specifier !== null) references.push({ specifier, ...(via ? { via } : {}), ...(typeOnly ? { typeOnly: true as const } : {}) });
  };
  /** A path this file gives to a loader. */
  const load = (path: ts.Node | undefined, via: ReferenceKind) => {
    if (!path) return;
    const specifier = literal(path);
    if (specifier === null) computed++;
    else add(specifier, via);
  };
  const call = (node: ts.CallExpression, names: Names) => {
    if (node.expression.kind === ts.SyntaxKind.ImportKeyword) { load(node.arguments[0], 'dynamic'); return; }
    if (loaderOf(node.expression, names) === 'require') { load(node.arguments[0], 'require'); return; }
    const at = member(bare(node.expression));
    if (!at || loaderOf(at.of, names) !== 'require') return;
    if (at.name === 'call') load(node.arguments[1], 'require');
    else if (at.name === 'apply') computed++;
    // A file named to be loaded by something else (a worker, a child process); the name of a package says nothing about one.
    else if (at.name === 'resolve' && node.arguments.length && !/^[^./]/.test(literal(node.arguments[0]) ?? '.')) computed++;
  };
  const visit = (node: ts.Node, outer: Names): void => {
    const names = namesIn(node, outer);
    if (ts.isImportDeclaration(node)) add(literal(node.moduleSpecifier), undefined, importsTypesOnly(node));
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const clause = node.exportClause;
      add(literal(node.moduleSpecifier), 'reexport', node.isTypeOnly || (!!clause && ts.isNamedExports(clause) && everyTypeOnly(clause.elements)));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(literal(node.moduleReference.expression), 'require', node.isTypeOnly);
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument)) add(literal(node.argument.literal), 'import-type', true);
    } else if (ts.isCallExpression(node)) call(node, names);
    ts.forEachChild(node, child => {
      const value = ts.isShorthandPropertyAssignment(node) ? names.get(node.name.text) === 'require' && child === node.name
        : (ts.isIdentifier(child) || ts.isPropertyAccessExpression(child)) && loaderOf(child, names) === 'require' && passes(node, child);
      if (value) computed++;
      visit(child, names);
    });
  };
  visit(sourceFile, GLOBALS);
  return { references, computed };
}
