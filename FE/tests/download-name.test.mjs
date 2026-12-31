import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadName } from '../src/api/client.ts';

test('a download keeps its real name, Vietnamese included', () => {
  assert.equal(downloadName(`attachment; filename="H__ng d_n.docx"; filename*=UTF-8''H%C6%B0%E1%BB%9Bng%20d%E1%BA%ABn.docx`), 'Hướng dẫn.docx');
  assert.equal(downloadName('attachment; filename="report.pdf"'), 'report.pdf');
  assert.equal(downloadName(`attachment; filename="a.pdf"; filename*=UTF-8''%E0%A4%A`), 'a.pdf', 'a malformed name falls back');
  assert.equal(downloadName(null), null);
});
