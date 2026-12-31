// Small Office files for the tests: uncompressed zip archives, made from parts or by changing the parts of a fixture.
import { crc32 } from "node:zlib";
import yauzl from "yauzl";

export function zip(parts) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of parts) {
    const file = Buffer.from(name), data = Buffer.from(content), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(file.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(offset, 42);
    local.push(head, file, data); central.push(entry, file);
    offset += 30 + file.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** A Word file with one run per paragraph. `body` goes in as XML; `rels` are [type, target, mode?] of the document. */
export function word(texts, { body = "", rels = [], extra = [] } = {}) {
  const relation = ([type, target, mode], i) => `<Relationship Id="r${i}" Type="${REL}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ""}/>`;
  return zip([
    ["[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ["_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relation(["officeDocument", "word/document.xml"], 1)}</Relationships>`],
    ["word/document.xml", `<w:document ${W}><w:body>${texts.map(t => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join("")}${body}</w:body></w:document>`],
    ["word/_rels/document.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(relation).join("")}</Relationships>`],
    ...extra,
  ]);
}

/** The same archive with `change(name, bytes)` applied to every part. */
export const changed = (bytes, change) => new Promise((resolve, reject) => yauzl.fromBuffer(bytes, { lazyEntries: true }, (error, archive) => {
  if (error) return reject(error);
  const parts = [];
  archive.on("error", reject).on("end", () => resolve(zip(parts))).on("entry", entry => archive.openReadStream(entry, async (err, stream) => {
    if (err) return reject(err);
    parts.push([entry.fileName, change(entry.fileName, Buffer.concat(await stream.toArray()))]);
    archive.readEntry();
  }));
  archive.readEntry();
}));
