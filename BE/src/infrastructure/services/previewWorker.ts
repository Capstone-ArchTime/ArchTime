// Runs in a process of its own, for one document: checks an Office file before LibreOffice may open it, or reads where the
// text and pictures of a finished preview are. A malformed file can then neither stop nor crash the server.
import { readFileSync } from "node:fs";
import yauzl from "yauzl";
import { SaxesParser } from "saxes";
import type { PreviewIndex } from "./documentSources.js";
import { compact } from "./documentSources.js";

const MAX_ENTRIES = 6000, MAX_UNPACKED = 400_000_000, MAX_XML = 150_000_000, MAX_PAGES = 3000;
const ACTIVE_PART = /vbaproject|vbadata|activex|\.(?:bin|exe|dll|js|vbs|hta|html?|mht|rtf|docm|dotm|pptm|potm|ppsm|xlsm|xlam|xll)$/i;
const ACTIVE_RELATION = /\/(?:oleObject|control|activeX\w*|aFChunk|vbaProject|attachedToolbars|externalLink\w*|frame|subDocument|ctrlProp)$/i;
const ACTIVE_FIELD = /^[\s\\]*(?:DDE|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|INCLUDE|IMPORT|LINK|DATABASE|RD)(?=[\s"\\]|$)/i;

class Unsafe extends Error {}

/** Everything in the file that could run, or be fetched from elsewhere, refuses it. Ordinary hyperlinks are only text to click. */
function checkXml(name: string, xml: string) {
  const parser = new SaxesParser();
  const fields: string[] = [];
  let inField = false;
  parser.on("doctype", () => { throw new Unsafe("doctype"); });
  parser.on("opentag", ({ name: tag, attributes: a }) => {
    if (name.endsWith(".rels")) {
      if (tag.split(":").pop() !== "Relationship") return;
      const type = String(a.Type ?? "");
      if (ACTIVE_RELATION.test(type)) throw new Unsafe("embedded object");
      if (String(a.TargetMode).toLowerCase() === "external" && !/\/hyperlink$/.test(type)) throw new Unsafe("external content");
      return;
    }
    if (name === "[Content_Types].xml") { if (/macroEnabled|vbaProject|activeX/i.test(String(a.ContentType ?? ""))) throw new Unsafe("macro"); return; }
    if (tag === "w:fldChar") {
      const kind = a["w:fldCharType"];
      if (kind === "begin") fields.push("");
      else if (ACTIVE_FIELD.test(fields.at(-1) ?? "")) throw new Unsafe("field");
      if (kind === "end") fields.pop();
    }
    if (tag === "w:fldSimple" && ACTIVE_FIELD.test(String(a["w:instr"] ?? ""))) throw new Unsafe("field");
    if (tag === "w:instrText") inField = true;
    if (/^ppaction:\/\/(?:program|macro|ole)/i.test(String(a.action ?? ""))) throw new Unsafe("action");
  });
  parser.on("text", text => { if (inField && fields.length) fields[fields.length - 1] += text; });
  parser.on("closetag", ({ name: tag }) => { if (tag === "w:instrText") inField = false; });
  parser.write(xml).close();
}

function inspect(path: string): Promise<void> {
  return new Promise((resolve, reject) => yauzl.open(path, { lazyEntries: true }, (error, zip) => {
    if (error || !zip) return reject(error ?? Error("zip"));
    const seen = new Set<string>();
    let unpacked = 0, xmlBytes = 0;
    if (zip.entryCount > MAX_ENTRIES) return reject(new Unsafe("size"));
    zip.on("error", reject).on("end", resolve);
    zip.on("entry", (entry: yauzl.Entry) => {
      const name = entry.fileName, key = name.toLowerCase();
      const isXml = /\.(?:xml|rels|vml)$/.test(key);
      if (seen.has(key) || entry.generalPurposeBitFlag & 1) return reject(new Unsafe("zip"));
      seen.add(key);
      if (ACTIVE_PART.test(key) && !key.startsWith("docprops/") && !/\/printersettings\d*\.bin$/.test(key)) return reject(new Unsafe("active part"));
      if (unpacked + entry.uncompressedSize > MAX_UNPACKED) return reject(new Unsafe("size"));
      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return reject(err ?? Error("zip"));
        const chunks: Buffer[] = [];
        stream.on("error", reject).on("data", (chunk: Buffer) => {
          unpacked += chunk.length;
          if (isXml) { xmlBytes += chunk.length; chunks.push(chunk); }
          if (unpacked > MAX_UNPACKED || xmlBytes > MAX_XML) { stream.destroy(); reject(new Unsafe("size")); }
        }).on("end", () => {
          try {
            const bytes = Buffer.concat(chunks);
            // UTF-16 parts are legal; decode them, so that nothing is hidden from the check.
            if (isXml && !key.endsWith(".vml")) checkXml(name, bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString("utf16le") : bytes[0] === 0xfe && bytes[1] === 0xff ? Buffer.from(bytes).swap16().toString("utf16le") : bytes.toString("utf8"));
            zip.readEntry();
          } catch (e) { reject(e); }
        });
      });
    });
    zip.readEntry();
  }));
}

type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

async function index(path: string): Promise<PreviewIndex> {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(readFileSync(path)), useSystemFonts: false, useWorkerFetch: false, disableFontFace: true, verbosity: 0 });
  const pdf = await task.promise;
  if (pdf.numPages > MAX_PAGES) throw Error("pages");
  const out: PreviewIndex = { pages: [], images: [] };
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    out.pages.push(compact((await page.getTextContent()).items.map(item => "str" in item ? item.str : "").join(" ")));
    const { fnArray, argsArray } = await page.getOperatorList();
    const view = page.getViewport({ scale: 1 });
    let matrix = view.transform as Matrix;
    const saved: Matrix[] = [];
    fnArray.forEach((op, i) => {
      const args = argsArray[i];
      if (op === OPS.save) saved.push(matrix);
      else if (op === OPS.restore) matrix = saved.pop() ?? matrix;
      else if (op === OPS.transform) matrix = times(matrix, args);
      else if (op === OPS.paintFormXObjectBegin) { saved.push(matrix); if (args?.[0]) matrix = times(matrix, args[0]); }
      else if (op === OPS.paintFormXObjectEnd) matrix = saved.pop() ?? matrix;
      else if (op === OPS.paintImageXObject) {
        const xs = [matrix[4], matrix[4] + matrix[0], matrix[4] + matrix[2], matrix[4] + matrix[0] + matrix[2]].map(x => Math.min(1, Math.max(0, x / view.width)));
        const ys = [matrix[5], matrix[5] + matrix[1], matrix[5] + matrix[3], matrix[5] + matrix[1] + matrix[3]].map(y => Math.min(1, Math.max(0, y / view.height)));
        const x = Math.min(...xs), y = Math.min(...ys);
        out.images.push({ page: number, w: args[1], h: args[2], rect: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y } });
      }
    });
    page.cleanup();
    if (number % 10 === 0) await pdf.cleanup();
  }
  await task.destroy();
  return out;
}

process.once("message", async ({ kind, path }: { kind: "inspect" | "index"; path: string }) => {
  let result: unknown;
  try { result = { ok: true, value: kind === "inspect" ? await inspect(path) : await index(path) }; }
  catch (error) { result = { ok: false, unsafe: error instanceof Unsafe }; }
  process.send?.(result, () => process.exit(0));
});
