// Run inside the image of BE/Dockerfile (see .github/workflows/ci.yml): converts the named documents with the code and the
// LibreOffice of the image, and fails when one of them gives no readable PDF.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { materialPreviews } from "./dist/infrastructure/services/materialPreview.js";

const state = await materialPreviews.check();
if (state !== "ready") throw new Error(`the converter is ${state}`);
for (const file of process.argv.slice(2)) {
  const started = Date.now(), { stream } = await materialPreviews.open(extname(file).slice(1), readFileSync(file));
  const pdf = Buffer.concat(await stream.toArray());
  if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error(`${file}: not a PDF`);
  console.log(`${file}: ${pdf.length} bytes in ${Date.now() - started} ms`);
}
