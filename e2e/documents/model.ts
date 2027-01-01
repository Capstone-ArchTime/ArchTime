import http from 'node:http';
import { MODEL_PORT } from '../playwright.documents.config';

/** The two documents say different things about the same subject. */
export const FILES = { 'team-a.pdf': ['Leave rules of team A', 'Employees get 14 days of leave each year.'], 'team-b.pdf': ['Leave rules of team B', 'Employees get 30 days of leave each year.'] } as const;

/** What the model was given for each question, all of it. */
export const prompts: string[] = [];

/** Stands in for a local model: it answers with every number of days it was given, so a wrong document shows in the answer. */
export function startModel(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', part => { body += part; }).on('end', () => {
      const prompt = JSON.stringify(JSON.parse(body).messages);
      prompts.push(prompt);
      const days = ['14', '30'].filter(n => prompt.includes(`Employees get ${n} days`));
      const content = days.length ? days.map(n => `Employees get ${n} days of leave each year.`).join('\n') : 'The document does not say.';
      res.setHeader('Content-Type', 'application/json').end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    });
  });
  return new Promise((resolve, reject) => server.once('error', reject).listen(MODEL_PORT, '127.0.0.1', () => resolve(server)));
}

/** A one-page PDF with these lines. */
export function pdf(lines: readonly string[]): Buffer {
  const text = `BT /F1 14 Tf 60 740 Td 24 TL ${lines.map(l => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; }), xref = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
