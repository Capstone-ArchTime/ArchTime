import ts from "typescript";
import type { ResponsibilitySignal, SourceSignals, SignalKind } from "../../domain/c4/responsibility.js";
import { modelOperationReader, type FlowProgram } from "./flowTrace.js";

/** Index declarations and direct operations once per source version. Do not infer
 * execution order or attribute an operation to an importing component. */
export function responsibilitySignals(fp: FlowProgram): SourceSignals {
  const read = modelOperationReader(fp);
  const signals: ResponsibilitySignal[] = [];
  const limit = 12_000;
  for (const sf of fp.program.getSourceFiles()) {
    if (sf.isDeclarationFile || !sf.fileName.startsWith("/repo/")) continue;
    const file = sf.fileName.slice("/repo/".length);
    const add = (n: ts.Node, kind: SignalKind, name: string, detail?: string) => {
      if (!name || signals.length >= limit) return;
      signals.push({ kind, name: name.slice(0,100), detail, file, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1 });
    };
    const visit = (n: ts.Node) => {
      if (signals.length >= limit) return;
      if (ts.isClassDeclaration(n) && n.name) {
        const name = n.name.text;
        const kind = /UseCase$/.test(name) ? "useCase" : /Service$/.test(name) ? "service"
          : /Repository$/.test(name) ? "repository" : /Controller$/.test(name) ? "handler" : "symbol";
        if (n.members.some(m => ts.isMethodDeclaration(m) && m.body || ts.isPropertyDeclaration(m) && m.initializer)) add(n.name,kind,name);
      }
      if (ts.isFunctionDeclaration(n) && n.body && n.name && ts.isSourceFile(n.parent)) add(n.name,"symbol",n.name.text);
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer
        && ts.isVariableStatement(n.parent.parent) && ts.isSourceFile(n.parent.parent.parent)
        && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) add(n.name,"symbol",n.name.text);
      if ((ts.isMethodDeclaration(n) || ts.isPropertyDeclaration(n)) && ts.isClassDeclaration(n.parent) && n.parent.name
        && ts.isIdentifier(n.name) && !n.modifiers?.some(m=>m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword)
        && (ts.isMethodDeclaration(n) ? !!n.body : n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)))) {
        const cls = n.parent.name.text;
        if (/(Service|Controller|Repository|UseCase)$/.test(cls) && !/^(execute|run|handle|constructor|init|start|stop)$/.test(n.name.text))
          add(n.name, "operation", n.name.text, cls);
      }
      if (ts.isCallExpression(n)) {
        const op = read(n);
        if (op && /^[\w.$-]{1,80}$/.test(op.name)) add(n, op.write ? "write" : "read", op.name, op.orm + " · " + op.member + "()");
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { signals, partial: signals.length >= limit };
}
