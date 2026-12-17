// Data stores and external systems a container uses, read from its own runtime files: the driver or SDK it imports, the
// client it creates or the function it calls, and the URLs of well-known services written in its code. A package in a
// manifest alone never makes a data store or an external system (it may be unused); a URL of an unknown host makes
// nothing either. The registry names services by their public signatures (package, constructor, host, REST path), never
// by a repository's file or folder names. Whether an integration is enabled in a deployment cannot be read from code.

/** A call the source analysis looks for (infrastructure/c4/sourceSignals.ts reads them; names are "module.member"). */
export interface CallSignature {
  name: string;
  /** The module the binding comes from ("mongoose", "@anthropic-ai/sdk"); a subpath ("mysql2/promise") counts. */
  module: string;
  /** Called as a member of the module's default or namespace binding (mongoose.connect) or as a named import (connect). */
  members?: string[];
  /** Constructed with `new` ("default" for the default export). */
  constructors?: string[];
  /** Called as a method of any value in a file that imports the module (git.clone(...) on a simple-git instance). */
  anyReceiver?: string[];
  /** child_process call whose first argument is this command ("git"). */
  command?: string;
  /** Called as a static member of a named import (TypeOrmModule.forRoot from @nestjs/typeorm). */
  staticOf?: { name: string; members: string[] };
}

/** Database dialects an ORM can be configured with (type / dialect / client), and the data store each one is. */
export const DIALECTS: Record<string, string> = {
  postgres: "postgresql", postgresql: "postgresql", pg: "postgresql", cockroachdb: "postgresql",
  mysql: "mysql", mysql2: "mysql", mariadb: "mysql",
  sqlite: "sqlite", sqlite3: "sqlite", "better-sqlite3": "sqlite",
  mongodb: "mongodb", mssql: "sql", oracle: "sql",
};
/** The ORM a configured call belongs to, for the technology shown. */
export const ORM_OF: Record<string, string> = { "typeorm.source": "TypeORM", "sequelize.client": "Sequelize", "knex.client": "Knex", "mongoose.connect": "Mongoose" };

export const CALL_SIGNATURES: CallSignature[] = [
  { name: "mongoose.connect", module: "mongoose", members: ["connect", "createConnection"] },
  { name: "mongodb.client", module: "mongodb", constructors: ["MongoClient"] },
  { name: "pg.client", module: "pg", constructors: ["Pool", "Client"] },
  { name: "mysql.connect", module: "mysql2", members: ["createConnection", "createPool"] },
  { name: "mysql.connect", module: "mysql", members: ["createConnection", "createPool"] },
  { name: "redis.client", module: "redis", members: ["createClient"] },
  { name: "redis.client", module: "ioredis", constructors: ["default", "Redis"] },
  { name: "sqlite.open", module: "better-sqlite3", constructors: ["default"] },
  { name: "sqlite.open", module: "sqlite3", constructors: ["Database"] },
  { name: "prisma.client", module: "@prisma/client", constructors: ["PrismaClient"] },
  { name: "sequelize.client", module: "sequelize", constructors: ["Sequelize"] },
  { name: "typeorm.source", module: "typeorm", constructors: ["DataSource"], members: ["createConnection"] },
  { name: "typeorm.source", module: "@nestjs/typeorm", staticOf: { name: "TypeOrmModule", members: ["forRoot", "forRootAsync"] } },
  { name: "sequelize.client", module: "@nestjs/sequelize", staticOf: { name: "SequelizeModule", members: ["forRoot", "forRootAsync"] } },
  { name: "mongoose.connect", module: "@nestjs/mongoose", staticOf: { name: "MongooseModule", members: ["forRoot", "forRootAsync"] } },
  { name: "knex.client", module: "knex", members: ["default", "knex"] },
  { name: "nodemailer.transport", module: "nodemailer", members: ["createTransport"] },
  { name: "sendgrid.send", module: "@sendgrid/mail", members: ["send", "setApiKey"] },
  { name: "resend.client", module: "resend", constructors: ["Resend"] },
  { name: "anthropic.client", module: "@anthropic-ai/sdk", constructors: ["default", "Anthropic"] },
  { name: "openai.client", module: "openai", constructors: ["default", "OpenAI"] },
  { name: "gemini.client", module: "@google/generative-ai", constructors: ["GoogleGenerativeAI"] },
  { name: "gemini.client", module: "@google/genai", constructors: ["GoogleGenAI"] },
  { name: "stripe.client", module: "stripe", constructors: ["default", "Stripe"] },
  { name: "payos.client", module: "@payos/node", constructors: ["default", "PayOS"] },
  { name: "git.clone", module: "simple-git", anyReceiver: ["clone"] },
  { name: "git.fetch", module: "simple-git", anyReceiver: ["fetch", "pull"] },
  { name: "git.clone", module: "isomorphic-git", members: ["clone"] },
  { name: "git.fetch", module: "isomorphic-git", members: ["fetch", "pull"] },
  { name: "git.cli", module: "child_process", members: ["spawn", "execFile", "exec", "spawnSync", "execFileSync", "execSync"], command: "git" },
  { name: "github.oauth", module: "passport-github2", constructors: ["Strategy"] },
  { name: "github.oauth", module: "passport-github", constructors: ["Strategy"] },
  { name: "google.oauth", module: "passport-google-oauth20", constructors: ["Strategy"] },
  { name: "queue:consume", module: "bullmq", constructors: ["Worker"] },
  { name: "queue:consume", module: "amqplib", anyReceiver: ["consume"] },
];

/** URL paths that name a service whatever its host (a Jira site is the customer's own host). */
export const SERVICE_PATHS: [RegExp, string][] = [[/\/rest\/(api|agile)\/(2|3|latest|1\.0)\//, "jira"]];

export interface IntegrationRule {
  key: string;
  kind: "datastore" | "external";
  name: string;
  /** Wording on the line when nothing more specific was seen. */
  label: string;
  /** Kind of link, for the Inspector. */
  type: string;
  /** Imported package (or a subpath of it) -> technology. */
  packages?: Record<string, string>;
  /** Call signature name -> technology (stronger than an import: the client is created or used). */
  calls?: Record<string, string>;
  /** URL written in code, as "host/path" (lower-case host) -> technology. */
  urls?: [RegExp, string][];
  /** URLs that count only once a primary signal (package, call, URL above) is seen in the same container. */
  secondaryUrls?: [RegExp, string][];
  /** SERVICE_PATHS key -> technology. */
  paths?: Record<string, string>;
  /** A compose service image that runs this store. */
  composeImage?: RegExp;
}

export const INTEGRATIONS: IntegrationRule[] = [
  { key: "mongodb", kind: "datastore", name: "MongoDB", label: "MongoDB driver", type: "Database driver",
    packages: { mongoose: "Mongoose", mongodb: "MongoDB driver" }, calls: { "mongoose.connect": "Mongoose", "mongodb.client": "MongoDB driver" }, composeImage: /^mongo(:|$)/ },
  { key: "postgresql", kind: "datastore", name: "PostgreSQL", label: "pg", type: "Database driver",
    packages: { pg: "pg", postgres: "postgres.js" }, calls: { "pg.client": "pg" }, composeImage: /^postgres(:|$)/ },
  { key: "mysql", kind: "datastore", name: "MySQL", label: "MySQL driver", type: "Database driver",
    packages: { mysql2: "mysql2", mysql: "mysql" }, calls: { "mysql.connect": "MySQL driver" }, composeImage: /^(mysql|mariadb)(:|$)/ },
  { key: "redis", kind: "datastore", name: "Redis", label: "Redis client", type: "Cache / key-value client",
    packages: { redis: "node-redis", ioredis: "ioredis" }, calls: { "redis.client": "Redis client" }, composeImage: /^redis(:|$)/ },
  { key: "sqlite", kind: "datastore", name: "SQLite", label: "SQLite", type: "Database driver",
    packages: { "better-sqlite3": "better-sqlite3", sqlite3: "sqlite3" }, calls: { "sqlite.open": "SQLite" } },
  { key: "sql", kind: "datastore", name: "SQL database", label: "ORM", type: "ORM",
    packages: { "@prisma/client": "Prisma", sequelize: "Sequelize", typeorm: "TypeORM", knex: "Knex" }, calls: { "prisma.client": "Prisma", "sequelize.client": "Sequelize", "typeorm.source": "TypeORM", "knex.client": "Knex" } },
  { key: "git", kind: "external", name: "Git Repository", label: "Git", type: "Git client",
    packages: { "simple-git": "simple-git", "isomorphic-git": "isomorphic-git", nodegit: "NodeGit" }, calls: { "git.clone": "Git", "git.fetch": "Git", "git.cli": "git CLI" } },
  { key: "jira", kind: "external", name: "Jira Cloud", label: "REST API", type: "HTTP API",
    packages: { "jira-client": "jira-client", "jira.js": "jira.js" }, urls: [[/^[^/]+\.atlassian\.net(\/|$)/, "Jira Cloud"]], paths: { jira: "Jira REST API" } },
  { key: "llm", kind: "external", name: "LLM Provider", label: "SDK / HTTP", type: "AI model API",
    packages: { "@anthropic-ai/sdk": "Anthropic", openai: "OpenAI-compatible", "@google/generative-ai": "Gemini", "@google/genai": "Gemini", ollama: "Ollama" },
    calls: { "anthropic.client": "Anthropic", "openai.client": "OpenAI-compatible", "gemini.client": "Gemini" },
    urls: [[/^api\.anthropic\.com(\/|$)/, "Anthropic"], [/^api\.openai\.com(\/|$)/, "OpenAI"], [/^generativelanguage\.googleapis\.com(\/|$)/, "Gemini"], [/^openrouter\.ai(\/|$)/, "OpenRouter"]] },
  { key: "github-oauth", kind: "external", name: "GitHub OAuth", label: "OAuth", type: "Identity provider",
    packages: { "passport-github2": "Passport GitHub", "passport-github": "Passport GitHub" }, calls: { "github.oauth": "OAuth 2.0" },
    urls: [[/^github\.com\/login\/oauth\//, "OAuth 2.0"]], secondaryUrls: [[/^api\.github\.com\/user(\/|$)/, "GitHub REST API"]] },
  { key: "google-oauth", kind: "external", name: "Google OAuth", label: "OAuth", type: "Identity provider",
    packages: { "passport-google-oauth20": "Passport Google", "google-auth-library": "Google Auth Library" }, calls: { "google.oauth": "OAuth 2.0" },
    urls: [[/^accounts\.google\.com\/o\/oauth2/, "OAuth 2.0"], [/^oauth2\.googleapis\.com(\/|$)/, "OAuth 2.0"]] },
  { key: "email", kind: "external", name: "Email Service", label: "SMTP", type: "Email delivery",
    packages: { nodemailer: "Nodemailer", "@sendgrid/mail": "SendGrid", resend: "Resend", "mailgun.js": "Mailgun", postmark: "Postmark" },
    calls: { "nodemailer.transport": "SMTP", "sendgrid.send": "SendGrid", "resend.client": "Resend" } },
  { key: "payment", kind: "external", name: "Payment Gateway", label: "HTTP API", type: "Payment API",
    packages: { stripe: "Stripe", "@payos/node": "payOS", "@paypal/checkout-server-sdk": "PayPal" }, calls: { "stripe.client": "Stripe", "payos.client": "payOS" },
    urls: [[/^([^/]+\.)?payos\.vn(\/|$)/, "payOS"], [/^([^/]+\.)?vnpayment\.vn(\/|$)/, "VNPay"], [/^([^/]+\.)?momo\.vn(\/|$)/, "MoMo"], [/^api\.stripe\.com(\/|$)/, "Stripe"], [/^api(-m)?\.(sandbox\.)?paypal\.com(\/|$)/, "PayPal"]] },
  { key: "storage", kind: "external", name: "File Storage", label: "SDK", type: "Object storage",
    packages: { "@aws-sdk/client-s3": "Amazon S3", "aws-sdk": "AWS SDK", cloudinary: "Cloudinary", "@google-cloud/storage": "Google Cloud Storage", "firebase-admin": "Firebase" } },
];

/** The module a specifier names ("node:child_process" -> "child_process", "mysql2/promise" -> "mysql2", "@a/b/c" -> "@a/b"). */
export function moduleOf(spec: string): string | null {
  if (spec.startsWith(".") || spec.startsWith("/")) return null;
  const s = spec.replace(/^node:/, "");
  const parts = s.split("/");
  return s.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** A full URL pattern as "host/path" with a lower-case host ("https://API.github.com/user" -> "api.github.com/user"), or null. */
export function hostPath(url: string): string | null {
  const m = url.match(/^[a-z][a-z0-9+.-]*:\/\/([^/{}:?#\s]+)(?::\d+)?([^?#\s]*)/i);
  return m ? `${m[1].toLowerCase()}${m[2] || ""}` : null;
}
