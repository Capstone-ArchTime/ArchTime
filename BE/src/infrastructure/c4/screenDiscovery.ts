import ts from "typescript";
import { createHash } from "node:crypto";
import { entryIdOf, redactCode } from "../../domain/c4/flow.js";
import type { ScreenView, BrowserEvidence, ScreenSite, ScreenAction, ScreenCall, Screen } from "../../domain/c4/screens.js";
import type { FlowProgram } from "./flowTrace.js";

import { SCREEN_VERSION } from "../../domain/c4/screens.js";
type Fn = ts.FunctionLikeDeclaration;
type Bindings = Map<ts.Node, ts.Node>;
type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
const tag = (n: ts.Node): n is Tag => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n);
const file = (n: ts.Node) => n.getSourceFile().fileName.replace(/^\/repo\//, "");
const line = (n: ts.Node) => n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1;
const site = (n: ts.Node, name: string): ScreenSite => ({ file: file(n), line: line(n), name: redactCode(name).slice(0, 100) });
const key = (...parts: (number | string)[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
const prop = (n: ts.ObjectLiteralExpression, k: string) => n.properties.find((p): p is ts.PropertyAssignment =>
  ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, "") === k)?.initializer;
const attr = (n: Tag, k: string) => {
  const a = n.attributes.properties.find((x): x is ts.JsxAttribute => ts.isJsxAttribute(x) && x.name.getText() === k);
  return a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : a?.initializer;
};
const literal = (n?: ts.Node) => n && ts.isStringLiteralLike(n) ? n.text : undefined;
const pathJoin = (base: string, path: string) => (path.startsWith("/") ? path : base + "/" + path).replace(/\/+/g, "/") || "/";
const nameOf = (n: ts.Node) => n.getText().replace(/\s+/g, " ").slice(0, 70);
const unbox = (n: ts.Node) => {
  while (ts.isAsExpression(n) || ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAwaitExpression(n)) n = n.expression;
  return n;
};

/** Read route declarations, then only JSX reachable through each routed component. Browser
 * calls are linked by source position to C2, never by a guessed path or by file membership. */
export function discoverScreens(fp: FlowProgram, browser: BrowserEvidence, scope: Pick<ScreenView, "containerId" | "snapshotId" | "fullHash">): ScreenView {
  const { program, checker } = fp;
  const screens: Screen[] = [];
  const limitations = new Set<string>(["static-only", "conditional-ui"]);
  if (browser.truncated) limitations.add("partial-http-evidence");
  const sources = program.getSourceFiles().filter(s => s.fileName.startsWith("/repo/") && !s.isDeclarationFile);
  const bySite = new Map<string, BrowserEvidence["items"]>();
  for (const item of browser.items) {
    const s = item.evidence.source;
    if (s.offset === undefined) { limitations.add("missing-call-position"); continue; }
    const k = s.file + ":" + s.offset;
    const bucket = bySite.get(k) ?? [];
    bucket.push(item);
    bySite.set(k, bucket);
  }
  // Match only exact candidate labels emitted by C2. Duplicate labels across
  // servers cannot be resolved by the screen detector.
  const routeChoices = new Map<string, { label: string; container: string; entry: string } | null>();
  for (const [container, routes] of browser.routes ?? []) for (const r of routes) {
    const label = r.method + " " + r.path;
    for (const k of [label, label + " (" + container + ")"]) {
      routeChoices.set(k, routeChoices.has(k) ? null : { container, label: k, entry: entryIdOf(r) });
    }
  }
  const declaration = (n: ts.Node) => {
    let symbol = checker.getSymbolAtLocation(n);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const d = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    return d?.getSourceFile().fileName.startsWith("/repo/") ? d : undefined;
  };
  function resolve(node: ts.Node | undefined, env: Bindings, depth = 0): Fn | undefined {
    if (!node || depth > 12) return;
    const n = unbox(node);
    const next = (x?: ts.Node) => resolve(x, env, depth + 1);
    if (env.has(n)) return next(env.get(n));
    if (ts.isFunctionLike(n) && "body" in n && n.body) return n as Fn;
    if (ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n) || ts.isPropertyDeclaration(n)) return next(n.initializer);
    if (ts.isExportAssignment(n)) return next(n.expression);
    if (ts.isCallExpression(n)) {
      const method = nameOf(n.expression).split(".").pop();
      if (method === "lazy") {
        const loader = n.arguments[0];
        if (!loader) return;
        const spec = /import\(\s*['"]([^'"]+)['"]\s*\)/.exec(loader.getText())?.[1];
        if (!spec) return;
        const module = ts.resolveModuleName(spec, n.getSourceFile().fileName, program.getCompilerOptions(), {
          fileExists: p => !!program.getSourceFile(p), readFile: p => program.getSourceFile(p)?.text,
        }).resolvedModule;
        const mod = module && program.getSourceFile(module.resolvedFileName);
        const sym = mod && checker.getSymbolAtLocation(mod);
        const exported = loader.getText().match(/\.then\([\s\S]*?default:\s*\w+\.(\w+)/)?.[1] ?? "default";
        const target = sym && checker.getExportsOfModule(sym).find(s => s.name === exported);
        return next(target?.valueDeclaration ?? target?.declarations?.[0]);
      }
      if (/^(memo|forwardRef|useCallback)$/.test(method ?? "")) return next(n.arguments[0]);
      if (method === "handleSubmit") return next(n.arguments[0]);
    }
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression)) {
      const owner = declaration(n.expression);
      const source = owner && env.get(owner);
      if (source && tag(source)) return next(attr(source, n.name.text));
    }
    if (ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) {
      const dec = declaration(n);
      if (dec && ts.isBindingElement(dec) && ts.isVariableDeclaration(dec.parent.parent)) {
        const init = dec.parent.parent.initializer;
        const hook = init && ts.isCallExpression(init) ? next(init.expression) : undefined;
        if (hook?.body && ts.isBlock(hook.body)) {
          const result = hook.body.statements.find(ts.isReturnStatement)?.expression;
          if (result && ts.isObjectLiteralExpression(result)) {
            const k = (dec.propertyName ?? dec.name).getText();
            const short = result.properties.find((x): x is ts.ShorthandPropertyAssignment => ts.isShorthandPropertyAssignment(x) && x.name.text === k);
            return next(prop(result, k) ?? (short && checker.getShorthandAssignmentValueSymbol(short)?.valueDeclaration));
          }
        }
      }
      return next(dec);
    }
  }
  let budget = 2_000_000;
  const seenRoutes = new Set<string>();
  function readScreen(route: ts.Node, path: string, component: ts.Node, wrappers: string[]) {
    const id = key(scope.containerId, path, file(route), route.getStart());
    if (seenRoutes.has(id)) return;
    seenRoutes.add(id);
    if (screens.length >= 300 || budget <= 0) { limitations.add("screen-limit"); return; }
    const root = resolve(component, new Map());
    const screen: Screen = { ...site(root ?? component, nameOf(component)), id, path, wrappers, declaration: site(route, path),
      actions: [], confidence: root ? "resolved" : "unresolved", incomplete: !root };
    screens.push(screen);
    if (!root) return;
    let screenSteps = 0;
    const visited = new Set<string>();
    function inspect(fn: Fn, env: Bindings, depth: number, origin: string) {
      if (!fn.body) return;
      const componentKey = file(fn) + ":" + fn.pos + ":" + origin;
      if (visited.has(componentKey)) return;
      if (depth > 8 || visited.size >= 80 || budget <= 0) { screen.incomplete = true; return; }
      visited.add(componentKey);
      function action(n: ts.Node, event: string, expr: ts.Node | undefined, el?: Tag) {
        const actionId = key(id, file(n), n.getStart(), origin);
        const body: readonly ts.JsxChild[] = el && ts.isJsxOpeningElement(el) && ts.isJsxElement(el.parent) ? el.parent.children : [];
        const text = (el && (literal(attr(el, "aria-label")) || literal(attr(el, "title"))))
          || body.filter(ts.isJsxText).map(x => x.text.trim()).join(" ").trim();
        const i18n = body.filter(ts.isJsxExpression).map(x => x.expression).find(x => x && ts.isCallExpression(x) && /^(t|m|msg|translate)$/.test(nameOf(x.expression)));
        const labelKey = i18n && ts.isCallExpression(i18n) ? literal(i18n.arguments[0]) : undefined;
        const symbol = expr && (ts.isIdentifier(expr) || ts.isPropertyAccessExpression(expr)) ? nameOf(expr) : event;
        const a: ScreenAction = { ...site(n, text || labelKey || symbol), id: actionId, event,
          kind: event === "useEffect" ? "effect" : event === "to" ? "navigation" : "action",
          labelSource: text ? "text" : labelKey ? "key" : "symbol", calls: [], incomplete: false };
        if (screen.actions.length >= 200) { screen.incomplete = true; return; }
        screen.actions.push(a);
        if (event === "to") { a.name = literal(expr)?.split(/[?#]/)[0] || "Link"; return; }
        const handler = resolve(expr, env);
        if (!handler) { a.incomplete = true; return; }
        const stack = new Set<Fn>();
        const found = new Set<string>();
        let stepsLeft = 48;
        function walk(target: Fn, bindings: Bindings, steps: ScreenSite[]) {
          if (!target.body || stack.has(target)) return;
          if (steps.length > 10 || --stepsLeft < 0 || budget <= 0) { a.incomplete = true; return; }
          stack.add(target);
          function visit(node: ts.Node) {
            if (--budget < 0) { a.incomplete = true; return; }
            if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
            if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
              const callee = node.expression;
              const step = site(node, nameOf(callee));
              const matches = bySite.get(file(node) + ":" + node.getStart());
              if (matches) {
                for (const { server, evidence: e } of matches) {
                  if (found.has(e.id)) continue;
                  if (++screenSteps > 250 || a.calls.length >= 25) { a.incomplete = true; screen.incomplete = true; break; }
                  found.add(e.id);
                  const r = e.target;
                  const link = server && r?.route && r.line && ["unique", "order", "specific"].includes(e.status)
                    && e.targetFit?.agreement !== "differs" && matches.length === 1
                    ? { container: server, entry: entryIdOf({ ...r.route, line: r.line, file: r.file }) } : undefined;
                  const call: ScreenCall = { id: key(actionId, e.id), status: matches.length > 1 ? "ambiguous" : e.status,
                    method: e.method ?? "?", endpoint: r?.route?.path ?? (e.endpoint ?? "?").split(/[?#]/)[0]!,
                    agreement: e.targetFit?.agreement, candidates: e.candidates?.slice(0, 12), steps: [...steps, step], target: link };
                  if (["weak", "ambiguous"].includes(call.status) && e.targetFit?.agreement !== "differs") {
                    call.choices = call.candidates?.flatMap(k => routeChoices.get(k) ?? []);
                  }
                  a.calls.push(call);
                }
              } else {
                const called = resolve(callee, bindings);
                if (called) {
                  const bound = new Map(bindings);
                  called.parameters.forEach((p, i) => { const val = node.arguments?.[i]; if (val) bound.set(p, val); });
                  walk(called, bound, [...steps, step]);
                } else if (/^(fetch|axios|request|apiRequest|.*\.(get|post|patch|put|delete))$/.test(step.name)) a.incomplete = true;
                else if (/\.(then|catch|finally|forEach|map)$|^(setTimeout|setInterval)$/.test(step.name)) {
                  for (const x of node.arguments ?? []) {
                    const cb = resolve(x, bindings);
                    if (cb) walk(cb, bindings, [...steps, step]);
                  }
                }
                if (/^(navigate|router\.push|history\.push)$/.test(step.name) && a.kind === "action") a.kind = "navigation";
              }
            }
            ts.forEachChild(node, visit);
          }
          visit(target.body);
          stack.delete(target);
        }
        walk(handler, env, [site(handler, symbol)]);
        // Redirecting after a request does not turn a form submission into a navigation link.
        if (a.calls.length && a.kind === "navigation") a.kind = "action";
      }
      function jsx(n: ts.Node) {
        if (--budget < 0) { screen.incomplete = true; return; }
        if (tag(n)) {
          const child = /^[A-Z]/.test(n.tagName.getText()) ? resolve(n.tagName, env) : undefined;
          if (child && child !== fn) {
            const bindings = new Map(env);
            const props = child.parameters[0];
            if (props) {
              bindings.set(props, n);
              if (ts.isObjectBindingPattern(props.name)) for (const p of props.name.elements) {
                const x = attr(n, (p.propertyName ?? p.name).getText());
                if (x) bindings.set(p, x);
              }
            }
            inspect(child, bindings, depth + 1, props && n.attributes.properties.some(p => ts.isJsxAttribute(p) && /^on[A-Z]/.test(p.name.getText())) ? file(n) + n.pos : "");
          }
          if (!child) for (const p of n.attributes.properties) {
            if (!ts.isJsxAttribute(p)) continue;
            const event = p.name.getText();
            if (/^(onClick|onSubmit|onFinish|onConfirm|onOk|onSelect|onMenuClick|onPress|onSave|onDelete|onSearch)$/.test(event)
                || event === "to" && /^(NavLink|Link)$/.test(n.tagName.getText())) action(p, event, attr(n, event), n);
          }
        }
        if (ts.isCallExpression(n) && /^(React\.)?useEffect$/.test(n.expression.getText())) action(n, "useEffect", n.arguments[0]);
        ts.forEachChild(n, jsx);
      }
      jsx(fn.body);
    }
    inspect(root, new Map(), 0, "");
  }
  function routeTree(n: ts.Node, base: string, parents: string[]) {
    let path = base, wrappers = parents;
    const jsxRoute = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : undefined;
    const jsx = jsxRoute && /(^|\.)Route$/.test(jsxRoute.tagName.getText()) ? jsxRoute : undefined;
    const obj = ts.isObjectLiteralExpression(n) && (prop(n, "element") || prop(n, "Component") || prop(n, "children")) ? n : undefined;
    if (jsx || obj) {
      const field = (k: string) => jsx ? attr(jsx, k) : prop(obj!, k);
      const raw = field("path");
      const index = jsx ? jsx.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText() === "index") : field("index")?.kind === ts.SyntaxKind.TrueKeyword;
      const hasChildren = !!field("children") || ts.isJsxElement(n) && n.children.some(c => ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c));
      if (raw && literal(raw) === undefined) { limitations.add("dynamic-route"); return; }
      if (raw) path = pathJoin(base, literal(raw)!);
      const element = field("element") ?? field("Component");
      if (element) {
        const tags: ts.Node[] = [];
        function collect(x: ts.Node) {
          if (tag(x)) { tags.push(x.tagName); return; }
          ts.forEachChild(x, collect);
        }
        collect(element);
        const comp = tags.at(-1) ?? (ts.isIdentifier(element) ? element : undefined);
        const chain = [...parents, ...tags.slice(0, -1).map(nameOf)];
        if (comp && (raw || index) && !hasChildren && !/^(Outlet|Navigate|Redirect)$/.test(comp.getText())) {
          readScreen(n, path || "/", comp, chain);
        } else if (comp && hasChildren) wrappers = [...chain, nameOf(comp)];
      }
    }
    ts.forEachChild(n, x => routeTree(x, path, wrappers));
  }
  for (const sf of sources) if (/\bRoute\b|\b(?:element|Component)\s*:/.test(sf.text)) routeTree(sf, "", []);
  if (budget <= 0) limitations.add("analysis-limit");
  return { ...scope, version: SCREEN_VERSION, screens: screens.sort((a, b) => a.path.localeCompare(b.path)), limitations: [...limitations] };
}
