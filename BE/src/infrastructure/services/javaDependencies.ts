// Which files of a checkout each Java file depends on, from the source text alone (no compiler, no class path).
// A Java import names a type, so it links to the file that declares that type and to no other file of its package. Types
// of the same package are used without an import: those links come from the type names the code mentions.
// Not seen: types reached only through inference or inheritance, and secondary top-level types declared in a file named
// after another type.

interface JavaFile { id: string; code: string; pkg: string; key: string }

const NOT_CODE = /"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const blank = (text: string) => text.replace(/[^\n]/g, ' ');

/**
 * Comments, text blocks, strings and character literals become spaces, so nothing inside them reads as code. The length
 * and the line breaks are kept: an offset or a line of the result is that of the source.
 */
export const javaCode = (content: string): string => content.replace(NOT_CODE, blank);

/** Only the comments become spaces: what javaCode hides in strings can be read here at the same offset. */
export const javaText = (content: string): string => content.replace(NOT_CODE, m => (m[0] === '/' ? blank(m) : m));

export interface JavaImport { name: string; isStatic: boolean; wildcard: boolean }

const IMPORT = /(?:^|;)[ \t]*import\s+(static\s+)?([\w$]+(?:\.[\w$]+)*)(\.\*)?\s*(?=;)/gm;

/** The import declarations of comment-free code (javaCode). */
export function javaImports(code: string): JavaImport[] {
  return [...code.matchAll(IMPORT)].map(m => ({ name: m[2], isStatic: !!m[1], wildcard: !!m[3] }));
}

const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));
const typeOf = (file: string) => file.slice(file.lastIndexOf('/') + 1).replace(/\.java$/, '');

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

/** File id -> the Java files it depends on, sorted; files with no dependency are left out. */
export function javaDependencies(contents: ReadonlyMap<string, string>): Map<string, string[]> {
  const files: JavaFile[] = [...contents].filter(([id]) => id.endsWith('.java')).map(([id, content]) => {
    const code = javaCode(content);
    const pkg = /^[ \t]*(?:@[^;]*?\s)?package\s+([\w$.]+)\s*;/m.exec(code)?.[1] ?? '';
    // Files without a package see each other only inside their own folder.
    return { id, code, pkg, key: pkg || `folder:${folderOf(id)}` };
  });

  // package -> type name -> files declaring it
  const packages = new Map<string, Map<string, string[]>>();
  for (const f of files) {
    const types = packages.get(f.key) ?? new Map<string, string[]>();
    types.set(typeOf(f.id), [...(types.get(typeOf(f.id)) ?? []), f.id]);
    packages.set(f.key, types);
  }

  /** `a.b.Outer.Inner` or `a.b.Type.member` -> the files declaring a.b.Outer / a.b.Type; none for types outside the checkout. */
  const declaring = (name: string): string[] => {
    const parts = name.split('.');
    for (let i = parts.length - 1; i > 0; i--) {
      const found = packages.get(parts.slice(0, i).join('.'))?.get(parts[i]);
      if (found) return found;
    }
    return [];
  };

  const out = new Map<string, string[]>();
  for (const f of files) {
    const targets = new Set<string>();
    const link = (declared: readonly string[]) => { for (const t of nearest(f.id, declared)) if (t !== f.id) targets.add(t); };
    const imports = javaImports(f.code);
    const body = f.code.replace(IMPORT, ' ').replace(/^[ \t]*package\s+[\w$.]+\s*;/m, ' ');
    // Simple names the code mentions; a name after a dot is a member or part of a longer name, not a type of its own.
    const mentioned = new Set([...body.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)].map(m => m[0]));

    // Java's own order: a type imported by name hides one of the same package, which hides one imported with `.*`.
    const taken = new Set<string>();
    for (const i of imports) {
      if (i.wildcard) continue;
      link(declaring(i.name));
      if (!i.isStatic) taken.add(i.name.slice(i.name.lastIndexOf('.') + 1));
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
    // Types written with their full name in the code.
    for (const m of body.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g)) link(declaring(m[0]));

    if (targets.size) out.set(f.id, [...targets].sort());
  }
  return out;
}
