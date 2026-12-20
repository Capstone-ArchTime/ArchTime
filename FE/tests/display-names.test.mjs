import test from 'node:test';
import assert from 'node:assert/strict';
import { displayNames } from '../src/features/architecture/display-names.ts';

const view = (components, classes, classEdges = []) => ({ components, classes, classEdges });
const comp = (id, name, memberIds) => ({ id, name, role: 'other', label: 'INFERENCE', description: '', memberIds });
const cls = (id, name, componentId) => ({ id, name, componentId, path: `src/${name}` });

test('a numbered cluster is shown with the member the others depend on most; the unnumbered one keeps its name', () => {
  const names = displayNames(view(
    [comp('a', 'Commons / Cli', ['p']), comp('b', 'Commons / Cli 2', ['o', 'g']), comp('c', 'Commons / Cli 3', ['h', 'f'])],
    [cls('p', 'Parser.java', 'a'), cls('o', 'Option.java', 'b'), cls('g', 'OptionGroup.java', 'b'), cls('h', 'HelpFormatter.java', 'c'), cls('f', 'Format.java', 'c')],
    [{ source: 'p', target: 'o', kind: 'imports', path: 'x' }, { source: 'g', target: 'o', kind: 'imports', path: 'x' }, { source: 'p', target: 'h', kind: 'imports', path: 'x' }],
  ));
  assert.equal(names.get('a'), undefined);
  assert.equal(names.get('b'), 'Commons / Cli · Option');
  assert.equal(names.get('c'), 'Commons / Cli · HelpFormatter');
});

test('a lone numbered name, or two clusters with the same central name, keep their numbers', () => {
  assert.equal(displayNames(view([comp('a', 'Api 2', ['x'])], [cls('x', 'X.ts', 'a')])).size, 0);
  const same = displayNames(view(
    [comp('a', 'Ui', ['x']), comp('b', 'Ui 2', ['y']), comp('c', 'Ui 3', ['z'])],
    [cls('x', 'App.tsx', 'a'), cls('y', 'src/a/index.ts', 'b'), cls('z', 'src/b/index.ts', 'c')],
  ));
  assert.equal(same.size, 0);
});
