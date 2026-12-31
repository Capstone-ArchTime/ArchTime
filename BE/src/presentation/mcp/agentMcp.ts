import { assertMayRead } from "../../application/use-cases/agent/AgentUseCases.js";
import { AppError } from "../../shared/errors/AppError.js";

// The agent API (UC-42, UC-43) as a Model Context Protocol server, so a coding agent (Claude Code, Cursor, VS Code…)
// connects once with its project token and calls the tools itself, instead of a person running curl commands.
// Streamable HTTP transport, stateless: every POST carries one JSON-RPC message (or a batch) and gets plain JSON back.

/** Newest first. A client asking for another version gets the newest; it may then disconnect if it cannot use it. */
export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

export interface AgentContextSource {
  context(projectId: string, file: unknown): Promise<unknown>;
  taskContext(projectId: string, task: unknown): Promise<unknown>;
  agentsMd(projectId: string): Promise<{ content: string }>;
}

type Id = string | number | null;
interface JsonRpcRequest { jsonrpc?: unknown; id?: Id; method?: unknown; params?: Record<string, unknown> }
export type JsonRpcResponse = { jsonrpc: "2.0"; id: Id } & ({ result: unknown } | { error: { code: number; message: string } });

const INSTRUCTIONS = [
  "ArchTime holds the component diagram of this repository that its project managers confirmed: which component owns each path, which components it may and may not depend on, and the design decisions (ADRs).",
  "Before you create or change a file, call get_file_context with its path from the repository root, and only add imports to the components it allows.",
  "When you start a task, call get_task_context with the task key (for example ARCH-13).",
  "Write commits as type(scope): summary, with the trailers Task: <key> and Arch-Change: <both components of every dependency between components for which the commit adds or removes imports>; write none only when it adds and removes no such imports. The check reports a dependency when neither of its components is named. A fix that removes a dependency changes it too.",
  "Mined commits are checked against the same diagram, so a dependency it forbids is reported to the project managers.",
].join(" ");

const TOOLS = [
  {
    name: "get_file_context",
    title: "Architecture rules for a file",
    description: "The component that owns a file of this repository, the components it may and may not depend on (with each rule's reason), who may not call it, the related design decisions and the commit convention. Call it before creating or changing the file; the file need not exist yet. Never returns source code.",
    inputSchema: { type: "object", properties: { file: { type: "string", description: "Path from the repository root, e.g. src/billing/invoice.ts" } }, required: ["file"] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_task_context",
    title: "Architecture context of a task",
    description: "For a task imported from Jira: its summary and status, the commits linked to it, the components those commits touched, and for each the allowed and forbidden dependencies and design decisions. Call it when starting work on the task.",
    inputSchema: { type: "object", properties: { task: { type: "string", description: "Task key, e.g. ARCH-13" } }, required: ["task"] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_architecture_overview",
    title: "Whole architecture (AGENTS.md)",
    description: "The whole confirmed architecture of this repository as Markdown: every component with its paths, the allowed dependencies, the rules, the design decisions and the commit convention.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
] as const;

/** With a limit to some tasks, only their context is offered. */
const toolsFor = (taskKeys: readonly string[]) => (taskKeys.length ? TOOLS.filter(t => t.name === "get_task_context") : TOOLS);
const LIMITED = "This token is limited to one or a few tasks. Call get_task_context with the task key you were given.";

const text = (value: string, isError = false) => ({ content: [{ type: "text", text: value }], ...(isError ? { isError: true } : {}) });

async function callTool(name: unknown, args: Record<string, unknown>, projectId: string, contexts: AgentContextSource, taskKeys: readonly string[]) {
  // A tool a limited token is not told about does not exist for it.
  if (!toolsFor(taskKeys).some(t => t.name === name)) return null;
  try {
    if (name === "get_file_context") return text(JSON.stringify(await contexts.context(projectId, args.file), null, 2));
    if (name === "get_task_context") assertMayRead(taskKeys, { task: args.task });
    if (name === "get_task_context") return text(JSON.stringify(await contexts.taskContext(projectId, args.task), null, 2));
    if (name === "get_architecture_overview") return text((await contexts.agentsMd(projectId)).content);
  } catch (error) {
    // A refusal the agent can act on (diagram not confirmed, unknown task, bad path) is a tool result, not a protocol error.
    if (error instanceof AppError) return text(error.message, true);
    throw error;
  }
  return null;
}

async function answer(message: JsonRpcRequest, projectId: string, contexts: AgentContextSource, taskKeys: readonly string[]): Promise<JsonRpcResponse | null> {
  const valid = message !== null && typeof message === "object" && message.jsonrpc === "2.0" && typeof message.method === "string";
  const id = valid ? message.id ?? null : null;
  const fail = (code: number, text: string): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message: text } });
  if (!valid) return fail(-32600, "Invalid request: send JSON-RPC 2.0.");
  // Notifications (no id) such as notifications/initialized get no answer.
  if (message.id === undefined) return null;
  const params = message.params ?? {};
  const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });
  switch (message.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const protocolVersion = MCP_PROTOCOL_VERSIONS.find(v => v === asked) ?? MCP_PROTOCOL_VERSIONS[0];
      return ok({ protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "archtime", title: "ArchTime", version: "1.0.0" }, instructions: taskKeys.length ? LIMITED : INSTRUCTIONS });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: toolsFor(taskKeys) });
    case "tools/call": {
      const args = params.arguments && typeof params.arguments === "object" ? params.arguments as Record<string, unknown> : {};
      const result = await callTool(params.name, args, projectId, contexts, taskKeys);
      return result ? ok(result) : fail(-32602, `Unknown tool: ${String(params.name)}`);
    }
    default: return fail(-32601, `Method not found: ${message.method}`);
  }
}

/** One POST body: a message or a batch. Null when nothing needs an answer (only notifications). */
export async function handleMcp(body: unknown, projectId: string, contexts: AgentContextSource, taskKeys: readonly string[] = []): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(body)) {
    const answers = (await Promise.all(body.map(m => answer(m as JsonRpcRequest, projectId, contexts, taskKeys)))).filter((a): a is JsonRpcResponse => a !== null);
    return answers.length ? answers : null;
  }
  return answer(body as JsonRpcRequest, projectId, contexts, taskKeys);
}
