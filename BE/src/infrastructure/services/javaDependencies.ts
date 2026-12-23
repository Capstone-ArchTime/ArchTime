// Which files of a checkout each Java or Kotlin file depends on, from the source text alone (no compiler, no class path).
// A Java import names a type, so it links to the file that declares that type and to no other file of its package. Types
// of the same package are used without an import: those links come from the type names the code mentions. Kotlin files
// also declare functions and several types each; both languages of one repository are read together.
// Not seen: types reached only through inference or inheritance, secondary top-level types declared in a Java file named
// after another type, and extension functions of the same package (value.name()).

interface JavaFile { id: string; code: string; pkg: string; key: string }

export const isJvmSource = (file: string): boolean => /\.(java|kt)$/.test(file);
const isKotlin = (file: string) => file.endsWith('.kt');

const NOT_CODE = /"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const blank = (text: string) => text.replace(/[^\n]/g, ' ');

/**
 * Comments, text blocks, strings and character literals become spaces, so nothing inside them reads as code. The length
 * and the line breaks are kept: an offset or a line of the result is that of the source.
 */
export const javaCode = (content: string): string => content.replace(NOT_CODE, blank);

/** Only the comments become spaces: what javaCode hides in strings can be read here at the same offset. */
export const javaText = (content: string): string => content.replace(NOT_CODE, m => (m[0] === '/' ? blank(m) : m));

/**
 * The same for Kotlin, whose block comments nest and whose strings hold code ("${names["a"]}"): a string is hidden whole.
 */
function kotlinMask(s: string, hideStrings: boolean): string {
  const out: string[] = [];
  let kept = 0;
  const hide = (from: number, to: number) => { out.push(s.slice(kept, from), blank(s.slice(from, to))); kept = to; };
  /** The end of the string that starts at i: strings and the code in them, innermost last. */
  const stringEnd = (i: number): number => {
    const open: ('"' | '"""' | '{')[] = [];
    for (let j = i; j < s.length;) {
      const top = open[open.length - 1];
      if (top === undefined || top === '{') {
        if (s[j] === '"') { const raw = s.startsWith('"""', j); open.push(raw ? '"""' : '"'); j += raw ? 3 : 1; continue; }
        if (s[j] === '{') open.push('{');
        else if (s[j] === '}') open.pop();
        j++;
      } else if (s.startsWith('${', j)) { open.push('{'); j += 2; }
      else if (top === '"' && s[j] === '\\') j += 2;
      else if (top === '"' && s[j] === '\n') return j; // never closed
      else if (s.startsWith(top, j)) {
        open.pop();
        j += top.length;
        if (top === '"""') while (s[j] === '"') j++; // """a"""" ends with a quote of its own
        if (!open.length) return j;
      } else j++;
    }
    return s.length;
  };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { let e = s.indexOf('\n', i); if (e < 0) e = s.length; hide(i, e); i = e; }
    else if (c === '/' && s[i + 1] === '*') {
      let depth = 1, j = i + 2;
      while (j < s.length && depth) { if (s.startsWith('/*', j)) { depth++; j += 2; } else if (s.startsWith('*/', j)) { depth--; j += 2; } else j++; }
      hide(i, j); i = j;
    } else if (c === '"') { const e = stringEnd(i); if (hideStrings) hide(i, e); i = e; }
    else if (c === "'") { const m = /^'(?:\\u[0-9a-fA-F]{4}|\\.|[^'\\\n])'/.exec(s.slice(i, i + 9)); const e = i + (m ? m[0].length : 1); if (hideStrings && m) hide(i, e); i = e; }
    else i++;
  }
  out.push(s.slice(kept));
  return out.join('');
}

/** javaCode and javaText of a file in its own language. */
export const jvmCode = (file: string, content: string): string => (isKotlin(file) ? kotlinMask(content, true) : javaCode(content));
export const jvmText = (file: string, content: string): string => (isKotlin(file) ? kotlinMask(content, false) : javaText(content));

/** The package a file declares, read from its code (jvmCode); "" for none. */
export const packageOf = (file: string, code: string): string =>
  ((isKotlin(file) ? /^[ \t]*package[ \t]+([\w$.`]+)/m : /^[ \t]*(?:@[^;]*?\s)?package\s+([\w$.]+)\s*;/m).exec(code)?.[1] ?? '').replace(/`/g, '');

export interface JavaImport { name: string; isStatic: boolean; wildcard: boolean }

const KOTLIN_IMPORT = /^[ \t]*import[ \t]+([\w$`]+(?:\.[\w$`]+)*)(\.\*)?(?:[ \t]+as[ \t]+([\w$]+))?/gm;
const IMPORT = /(?:^|;)[ \t]*import\s+(static\s+)?([\w$]+(?:\.[\w$]+)*)(\.\*)?\s*(?=;)/gm;

/** The import declarations of comment-free code (javaCode). */
export function javaImports(code: string): JavaImport[] {
  return [...code.matchAll(IMPORT)].map(m => ({ name: m[2], isStatic: !!m[1], wildcard: !!m[3] }));
}

/** Every import of a file, in either language, with its place in the code. `as`: the name Kotlin gives it here. */
export function jvmImports(file: string, code: string): (JavaImport & { as?: string; at: number; end: number })[] {
  if (isKotlin(file)) return [...code.matchAll(KOTLIN_IMPORT)].map(m => ({ name: m[1].replace(/`/g, ''), isStatic: false, wildcard: !!m[2], ...(m[3] ? { as: m[3] } : {}), at: m.index + m[0].indexOf('import'), end: m.index + m[0].length }));
  return [...code.matchAll(IMPORT)].map(m => ({ name: m[2], isStatic: !!m[1], wildcard: !!m[3], at: m.index + m[0].indexOf('import'), end: m.index + m[0].length }));
}

/**
 * What a file declares at its top, by simple name. Java: the type the file is named after. Kotlin: every type, and the
 * functions and properties outside them (`functions`), which Java code reaches through the class "<File>Kt".
 */
export function declaredIn(file: string, code: string): { types: string[]; functions: string[] } {
  if (!isKotlin(file)) return { types: [typeOf(file)], functions: [] };
  const types = new Set<string>(), functions = new Set<string>();
  // The code outside every block and parameter list.
  let depth = 0, top = '', kept = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '{' || c === '(' || c === '[') { if (depth++ === 0) top += `${code.slice(kept, i)}${c}`; }
    else if (c === '}' || c === ')' || c === ']') { depth = Math.max(0, depth - 1); if (!depth) kept = i; }
  }
  if (!depth) top += code.slice(kept);
  for (const m of top.matchAll(/(?<![\w$:.])(class|interface|object|typealias)\s+`?([A-Za-z_$][\w$]*)/g)) types.add(m[2]);
  for (const m of top.matchAll(/(?<![\w$:.])(?:fun|val|var)\s+(?:<[^(]*?>\s*)?(?:[\w$.<>?, *]*\.)?`?([A-Za-z_$][\w$]*)`?/g)) functions.add(m[1]);
  if (functions.size) types.add(`${typeOf(file)}Kt`);
  return { types: [...types], functions: [...functions] };
}

const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));
const typeOf = (file: string) => file.slice(file.lastIndexOf('/') + 1).replace(/\.(java|kt)$/, '');

/** How many leading folders two files share. */
function sharedFolders(a: string, b: string): number {
  const x = folderOf(a).split('/'), y = folderOf(b).split('/');
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

/** Of several files declaring the same type (modules of one repository), those nearest to the file that uses it. */
function nearest(from: string, files: readonly string[]): string[] {
  if (files.length < 2) return [...files];
  const best = Math.max(...files.map(f => sharedFolders(from, f)));
  return files.filter(f => sharedFolders(from, f) === best);
}

/** File id -> the Java and Kotlin files it depends on, sorted; files with no dependency are left out. */
export function javaDependencies(contents: ReadonlyMap<string, string>): Map<string, string[]> {
  const files: JavaFile[] = [...contents].filter(([id]) => isJvmSource(id)).map(([id, content]) => {
    const code = jvmCode(id, content);
    const pkg = packageOf(id, code);
    // Files without a package see each other only inside their own folder.
    return { id, code, pkg, key: pkg || `folder:${folderOf(id)}` };
  });

  // package -> type name -> files declaring it
  const packages = new Map<string, Map<string, string[]>>();
  // package -> Kotlin function or property name -> files declaring it
  const functions = new Map<string, Map<string, string[]>>();
  const declare = (into: typeof packages, key: string, name: string, id: string) => {
    const names = into.get(key) ?? new Map<string, string[]>();
    names.set(name, [...(names.get(name) ?? []), id]);
    into.set(key, names);
  };
  for (const f of files) {
    const declared = declaredIn(f.id, f.code);
    if (!packages.has(f.key)) packages.set(f.key, new Map());
    for (const name of declared.types) declare(packages, f.key, name, f.id);
    for (const name of declared.functions) declare(functions, f.key, name, f.id);
  }

  /** `a.b.Outer.Inner` or `a.b.Type.member` -> the files declaring a.b.Outer / a.b.Type; none for types outside the checkout. */
  const declaring = (name: string): string[] => {
    const parts = name.split('.');
    for (let i = parts.length - 1; i > 0; i--) {
      const pkg = parts.slice(0, i).join('.');
      const found = packages.get(pkg)?.get(parts[i]) ?? (i === parts.length - 1 ? functions.get(pkg)?.get(parts[i]) : undefined);
      if (found) return found;
    }
    return [];
  };

  const out = new Map<string, string[]>();
  for (const f of files) {
    const targets = new Set<string>();
    const link = (declared: readonly string[]) => { for (const t of nearest(f.id, declared)) if (t !== f.id) targets.add(t); };
    const kotlin = isKotlin(f.id);
    const imports = jvmImports(f.id, f.code);
    const body = kotlin ? f.code.replace(KOTLIN_IMPORT, ' ').replace(/^[ \t]*package[ \t]+[\w$.`]+/m, ' ') : f.code.replace(IMPORT, ' ').replace(/^[ \t]*package\s+[\w$.]+\s*;/m, ' ');
    // Simple names the code mentions; a name after a dot is a member or part of a longer name, not a type of its own.
    const mentioned = new Set([...body.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)].map(m => m[0]));

    // Java's own order: a type imported by name hides one of the same package, which hides one imported with `.*`.
    const taken = new Set<string>();
    for (const i of imports) {
      if (i.wildcard) continue;
      link(declaring(i.name));
      if (!i.isStatic) taken.add(i.as ?? i.name.slice(i.name.lastIndexOf('.') + 1));
    }
    const own = packages.get(f.key)!;
    for (const name of mentioned) {
      const declared = own.get(name);
      if (!declared || taken.has(name)) continue;
      link(declared);
      taken.add(name);
    }
    for (const i of imports) {
      if (!i.wildcard) continue;
      const types = i.isStatic ? undefined : packages.get(i.name);
      if (!types) { link(declaring(i.name)); continue; } // `import static a.b.Type.*`, `import a.b.Outer.*`
      for (const name of mentioned) if (!taken.has(name)) link(types.get(name) ?? []);
    }
    // Kotlin functions outside a class, of the same package or a package imported whole: called by name, or a constant.
    if (kotlin) {
      const called = new Set([...body.matchAll(/(?<![\w$.])(?<!\bfun\s+)([A-Za-z_$][\w$]*)\s*(?:<[\w$., ?]*>\s*)?[({]/g)].map(m => m[1]));
      for (const key of [f.key, ...imports.filter(i => i.wildcard).map(i => i.name)]) for (const [name, declared] of functions.get(key) ?? []) {
        if (!taken.has(name) && !declared.includes(f.id) && (called.has(name) || (/^[A-Z][A-Z0-9_]+$/.test(name) && mentioned.has(name)))) link(declared);
      }
    }
    // Types written with their full name in the code.
    for (const m of body.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g)) link(declaring(m[0]));

    if (targets.size) out.set(f.id, [...targets].sort());
  }
  return out;
}
