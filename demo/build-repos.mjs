// Builds the two local git repositories of the ArchTime demo (docs/demo-script.md), always with the same content and dates:
//   C:\archtime-demo\acme-shop  — Trường (WF-02, WF-07) and Bảo (WF-04): 9 components, releases v1.0 … v1.3, commits that
//                                 name the tasks of docs/samples/jira-export-sample.json (ARCH-12, ARCH-13, T22).
//   C:\archtime-demo\shop-demo  — Đức (WF-08, WF-09): the 3-commit repository of docs/demo-manual-guide.md §0.2.
// Usage: node demo/build-repos.mjs [--root C:\archtime-demo]     (rebuilds both from scratch)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootArg = process.argv.indexOf("--root");
const ROOT = rootArg > 0 ? process.argv[rootArg + 1] : "C:\\archtime-demo";

function repo(name, commits) {
  const dir = path.join(ROOT, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const git = (args, env = {}) => execFileSync("git", args, { cwd: dir, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.email", "demo@example.com"]);
  git(["config", "user.name", "Demo"]);
  git(["config", "core.autocrlf", "false"]);
  for (const c of commits) {
    for (const [file, content] of Object.entries(c.files ?? {})) {
      const full = path.join(dir, file);
      if (content === null) { fs.rmSync(full, { force: true }); continue; }
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content.endsWith("\n") ? content : content + "\n");
    }
    const when = `${c.date}T10:00:00Z`;
    git(["add", "-A"]);
    git(["commit", "-q", "-m", c.message], { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when, GIT_AUTHOR_NAME: c.author ?? "Demo", GIT_COMMITTER_NAME: c.author ?? "Demo" });
    if (c.tag) git(["tag", "-a", c.tag, "-m", `Release ${c.tag}`], { GIT_COMMITTER_DATE: when });
  }
  console.log(`${name}: ${git(["rev-list", "--count", "HEAD"])} commits, tags ${git(["tag"]).split("\n").join(" ") || "-"} -> ${dir}`);
  return dir;
}

const imp = (names, from) => `import { ${names} } from '${from}';`;

// ── acme-shop ──
repo("acme-shop", [
  { date: "2026-03-02", author: "Cong", message: "Initial structure: api, catalog, users, db", files: {
    "src/shared/logger.ts": "export const log = (msg: string) => console.log(msg);",
    "src/shared/config.ts": "export const config = { db: 'mongodb://localhost/shop', mailFrom: 'shop@example.com' };",
    "src/db/client.ts": [imp("config", "../shared/config"), "export const db = { url: config.db, query: (q: string) => [q] };"].join("\n"),
    "src/db/migrations.ts": [imp("db", "./client"), "export const migrate = () => db.query('migrate');"].join("\n"),
    "src/users/model.ts": "export interface User { id: string; email: string; name: string }",
    "src/users/repository.ts": [imp("db", "../db/client"), imp("User", "./model"), "export const findUser = (id: string): User[] => db.query(id) as never;"].join("\n"),
    "src/users/service.ts": [imp("findUser", "./repository"), imp("log", "../shared/logger"), "export const getUser = (id: string) => { log('user ' + id); return findUser(id)[0]; };"].join("\n"),
    "src/catalog/model.ts": "export interface Product { sku: string; name: string; price: number }",
    "src/catalog/repository.ts": [imp("db", "../db/client"), imp("Product", "./model"), "export const findProduct = (sku: string): Product[] => db.query(sku) as never;"].join("\n"),
    "src/catalog/service.ts": [imp("findProduct", "./repository"), imp("log", "../shared/logger"), "export const getProduct = (sku: string) => { log('product ' + sku); return findProduct(sku)[0]; };"].join("\n"),
    "src/api/routes/users.ts": [imp("getUser", "../../users/service"), "export const usersRoute = (id: string) => getUser(id);"].join("\n"),
    "src/api/routes/catalog.ts": [imp("getProduct", "../../catalog/service"), "export const catalogRoute = (sku: string) => getProduct(sku);"].join("\n"),
    "src/api/server.ts": [imp("usersRoute", "./routes/users"), imp("catalogRoute", "./routes/catalog"), "export const routes = { usersRoute, catalogRoute };"].join("\n"),
  } },
  { date: "2026-03-09", author: "Cong", message: "Orders: place an order for products", files: {
    "src/orders/model.ts": "export interface Order { id: string; userId: string; lines: { sku: string; qty: number }[] }",
    "src/orders/repository.ts": [imp("db", "../db/client"), imp("Order", "./model"), "export const saveOrder = (o: Order) => db.query(o.id);", "export const findOrder = (id: string): Order[] => db.query(id) as never;"].join("\n"),
    "src/orders/service.ts": [imp("getProduct", "../catalog/service"), imp("saveOrder, findOrder", "./repository"), imp("Order", "./model"), "export const placeOrder = (o: Order) => { o.lines.forEach(l => getProduct(l.sku)); return saveOrder(o); };", "export const getOrder = (id: string) => findOrder(id)[0];"].join("\n"),
    "src/api/routes/orders.ts": [imp("placeOrder", "../../orders/service"), "export const ordersRoute = placeOrder;"].join("\n"),
  } },
  { date: "2026-03-16", author: "Duc", message: "Inventory keeps the stock of each product", files: {
    "src/inventory/model.ts": [imp("Product", "../catalog/model"), "export interface Stock { product: Product['sku']; qty: number }"].join("\n"),
    "src/inventory/repository.ts": [imp("db", "../db/client"), imp("Stock", "./model"), "export const findStock = (sku: string): Stock[] => db.query(sku) as never;"].join("\n"),
    "src/inventory/service.ts": [imp("findStock", "./repository"), "export const reserve = (sku: string, qty: number) => (findStock(sku)[0]?.qty ?? 0) >= qty;"].join("\n"),
  } },
  { date: "2026-03-23", author: "Duc", message: "Orders reserve stock before saving", files: {
    "src/orders/service.ts": [imp("getProduct", "../catalog/service"), imp("reserve", "../inventory/service"), imp("saveOrder, findOrder", "./repository"), imp("Order", "./model"), "export const placeOrder = (o: Order) => { o.lines.forEach(l => { getProduct(l.sku); reserve(l.sku, l.qty); }); return saveOrder(o); };", "export const getOrder = (id: string) => findOrder(id)[0];"].join("\n"),
  } },
  { date: "2026-03-30", author: "Bao", message: "Billing: invoices for users", tag: "v1.0", files: {
    "src/billing/invoice.ts": "export interface Invoice { id: string; userId: string; total: number }",
    "src/billing/repository.ts": [imp("db", "../db/client"), imp("Invoice", "./invoice"), "export const saveInvoice = (i: Invoice) => db.query(i.id);"].join("\n"),
    "src/billing/service.ts": [imp("getUser", "../users/service"), imp("saveInvoice", "./repository"), "export const bill = (userId: string, total: number) => { getUser(userId); return saveInvoice({ id: userId + total, userId, total }); };"].join("\n"),
    "src/api/routes/billing.ts": [imp("bill", "../../billing/service"), "export const billingRoute = bill;"].join("\n"),
  } },
  { date: "2026-04-13", author: "Truong", message: "ARCH-12 import the catalog from a CSV file", files: {
    "src/catalog/importer.ts": [imp("findProduct", "./repository"), imp("log", "../shared/logger"), "export const importCsv = (rows: string[]) => rows.map(r => { log('import ' + r); return findProduct(r.split(',')[0]); });"].join("\n"),
  } },
  { date: "2026-04-20", author: "Truong", message: "Invoices read the order lines\n\nThe invoice total is the sum of the order lines.\n\nTask: ARCH-13", files: {
    "src/billing/service.ts": [imp("getUser", "../users/service"), imp("getOrder", "../orders/service"), imp("saveInvoice", "./repository"), "export const bill = (userId: string, orderId: string) => { getUser(userId); const order = getOrder(orderId); const total = order.lines.reduce((s, l) => s + l.qty, 0); return saveInvoice({ id: orderId, userId, total }); };"].join("\n"),
  } },
  { date: "2026-04-27", author: "Bao", message: "Notifications: e-mail sender", files: {
    "src/notifications/email.ts": [imp("config", "../shared/config"), "export const sendMail = (to: string, body: string) => ({ from: config.mailFrom, to, body });"].join("\n"),
    "src/notifications/service.ts": [imp("sendMail", "./email"), imp("User", "../users/model"), "export const notify = (user: User, body: string) => sendMail(user.email, body);"].join("\n"),
  } },
  { date: "2026-05-04", author: "Cong", message: "Send a mail when an order is placed", tag: "v1.1", files: {
    "src/orders/service.ts": [imp("getProduct", "../catalog/service"), imp("reserve", "../inventory/service"), imp("notify", "../notifications/service"), imp("saveOrder, findOrder", "./repository"), imp("Order", "./model"), "export const placeOrder = (o: Order) => { o.lines.forEach(l => { getProduct(l.sku); reserve(l.sku, l.qty); }); notify({ id: o.userId, email: '', name: '' }, 'Order ' + o.id); return saveOrder(o); };", "export const getOrder = (id: string) => findOrder(id)[0];"].join("\n"),
  } },
  { date: "2026-06-08", author: "Duc", message: "T22 commit convention check", files: {
    "src/shared/commitConvention.ts": "export const hasTask = (message: string) => /^Task: [A-Z][A-Z0-9_]*-?\\d+$/m.test(message);",
  } },
  { date: "2026-06-15", author: "Bao", message: "Payments: card gateway adapter", files: {
    "src/payments/gateway.ts": "export const charge = (amount: number) => ({ ok: amount > 0 });",
    "src/payments/service.ts": [imp("charge", "./gateway"), imp("Invoice", "../billing/invoice"), "export const pay = (invoice: Invoice) => charge(invoice.total);"].join("\n"),
  } },
  { date: "2026-06-22", author: "Bao", message: "Billing charges through payments", files: {
    "src/billing/service.ts": [imp("getUser", "../users/service"), imp("getOrder", "../orders/service"), imp("pay", "../payments/service"), imp("saveInvoice", "./repository"), "export const bill = (userId: string, orderId: string) => { getUser(userId); const order = getOrder(orderId); const total = order.lines.reduce((s, l) => s + l.qty, 0); const invoice = { id: orderId, userId, total }; pay(invoice); return saveInvoice(invoice); };"].join("\n"),
  } },
  { date: "2026-06-29", author: "Cong", message: "Users repository caches lookups", tag: "v1.2", files: {
    "src/users/repository.ts": [imp("db", "../db/client"), imp("User", "./model"), "const cache = new Map<string, User[]>();", "export const findUser = (id: string): User[] => cache.get(id) ?? (cache.set(id, db.query(id) as never), cache.get(id)!);"].join("\n"),
  } },
  { date: "2026-08-10", author: "Truong", message: "Reports: sales summary per month", files: {
    "src/reports/sales.ts": [imp("findOrder", "../orders/repository"), imp("saveInvoice", "../billing/repository"), "export const salesSummary = (ids: string[]) => ids.map(id => findOrder(id)).length;", "export const touch = saveInvoice;"].join("\n"),
  } },
  { date: "2026-08-17", author: "Duc", message: "Catalog search by name", files: {
    "src/catalog/search.ts": [imp("findProduct", "./repository"), "export const search = (q: string) => findProduct(q).filter(p => p.name.includes(q));"].join("\n"),
  } },
  { date: "2026-08-24", author: "Duc", message: "Low-stock alerts through notifications", tag: "v1.3", files: {
    "src/inventory/service.ts": [imp("findStock", "./repository"), imp("notify", "../notifications/service"), "export const reserve = (sku: string, qty: number) => { const left = findStock(sku)[0]?.qty ?? 0; if (left - qty < 5) notify({ id: 'ops', email: 'ops@example.com', name: 'Ops' }, 'Low stock ' + sku); return left >= qty; };"].join("\n"),
  } },
  { date: "2026-09-14", author: "Cong", message: "Remove the legacy migrations", files: { "src/db/migrations.ts": null } },
]);

// ── shop-demo (docs/demo-manual-guide.md §0.2) ──
repo("shop-demo", [
  { date: "2026-10-01", message: "Baseline: orders, billing, db", files: {
    "src/orders/model.ts": "export const order = 1;",
    "src/orders/service.ts": "import { order } from '../orders/model';\nexport const invoice = order;",
    "src/billing/invoice.ts": "export const bill = 2;",
    "src/db/client.ts": "export const db = 3;",
  } },
  { date: "2026-10-05", message: "Billing reads orders directly", files: {
    "src/billing/invoice.ts": "import { order } from '../orders/model';\nexport const bill = order;",
  } },
  { date: "2026-10-09", message: "Orders writes to the db", files: {
    "src/orders/service.ts": "import { order } from './model';\nimport { db } from '../db/client';\nexport const invoice = order + db;",
  } },
]);
