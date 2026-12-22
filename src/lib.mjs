// Shared helpers: MCP connection, tool listing and token counting.
// Token counting follows Corsair's method (https://corsair.dev/blog/best-mcp-servers):
// count with Anthropic's count_tokens endpoint and subtract a baseline,
// so the tool-use system prompt isn't charged to any one server.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const config = JSON.parse(await readFile(new URL("../bench.config.json", import.meta.url), "utf8"));

export const sha256 = (s) => createHash("sha256").update(s).digest("hex");

export async function sdkVersions() {
  const read = async (p) => JSON.parse(await readFile(new URL(`../node_modules/${p}/package.json`, import.meta.url), "utf8")).version;
  return {
    node: process.version,
    "@modelcontextprotocol/sdk": await read("@modelcontextprotocol/sdk"),
    "@anthropic-ai/sdk": await read("@anthropic-ai/sdk"),
  };
}

// CONTEXT_MCP_BASE_URL points the harness at another host, such as the mock server in test/.
export function endpointUrl(name) {
  const base = process.env.CONTEXT_MCP_BASE_URL ?? `https://api.sanity.io/${config.apiVersion}/context/organizations/${config.organizationId}/mcp`;
  return `${base}/${name}`;
}

export async function connectHttp(url, token) {
  const client = new Client({ name: "context-mcp-bench", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

export async function listAllTools(client) {
  const tools = [];
  let cursor;
  do {
    const page = await client.listTools(cursor ? { cursor } : {});
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  return tools;
}

// What a client sends the model so it knows the tools exist, named the way Claude Code names them.
export function toModelTools(tools, serverName) {
  return tools.map((t) => ({
    name: `mcp__${serverName}__${t.name}`,
    description: t.description ?? "",
    input_schema: t.inputSchema,
  }));
}

export function toolStats(tools, serverName) {
  const sent = toModelTools(tools, serverName);
  return {
    tools: tools.length,
    names: tools.map((t) => t.name),
    characters: JSON.stringify(sent.map(({ name, ...rest }) => ({ name: name.split("__").pop(), ...rest }))).length,
    readOnly: tools.filter((t) => t.annotations?.readOnlyHint === true).length,
  };
}

const STUB = { name: "stub", description: "x", input_schema: { type: "object", properties: {} } };

// Two ways to count, same subtraction on top:
// - ANTHROPIC_API_KEY: Anthropic's count_tokens endpoint (free, Corsair's exact method).
// - OPENROUTER_API_KEY: a 1-token completion through OpenRouter, reading usage.prompt_tokens,
//   which OpenRouter reports with the model's native tokenizer. Costs the input tokens.
// If both are set, count_tokens wins. Calibration checks either against Corsair's number.
export function tokenCounter() {
  const message = (text) => ({ role: "user", content: text ? `Hi\n\n${text}` : "Hi" });
  let count, label;

  if (process.env.ANTHROPIC_API_KEY) {
    const anthropic = new Anthropic();
    label = `Anthropic count_tokens (${config.model})`;
    count = async ({ tools, text }) =>
      (
        await anthropic.messages.countTokens({
          model: config.model,
          messages: [message(text)],
          ...(tools ? { tools } : {}),
        })
      ).input_tokens;
  } else if (process.env.OPENROUTER_API_KEY) {
    label = `OpenRouter usage.prompt_tokens (${config.openrouterModel}, Anthropic as provider)`;
    count = async ({ tools, text }) => {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.openrouterModel,
          messages: [message(text)],
          max_tokens: 1,
          provider: { order: ["anthropic"], allow_fallbacks: false },
          ...(tools
            ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) }
            : {}),
        }),
      });
      const body = await res.json();
      if (!res.ok || !body.usage) throw new Error(`OpenRouter: HTTP ${res.status} ${JSON.stringify(body.error ?? body)}`);
      return body.usage.prompt_tokens;
    };
  } else {
    return null;
  }

  let toolBaseline, textBaseline;
  return {
    label,
    // Tokens added by a set of tool definitions: count with the tools minus count with a one-line stub.
    async tools(modelTools) {
      toolBaseline ??= await count({ tools: [STUB] });
      return (await count({ tools: [STUB, ...modelTools] })) - toolBaseline;
    },
    // Tokens added by a block of text in the conversation (initial context, a tool result).
    async text(text) {
      textBaseline ??= await count({});
      return (await count({ text })) - textBaseline;
    },
  };
}

// Text of a tool result, as a client puts it into the conversation.
export function resultText(result) {
  return (result.content ?? [])
    .map((c) => (c.type === "text" ? c.text : JSON.stringify(c)))
    .join("\n");
}

// Build arguments for a trace step. `args` is used as given; `value` fills the
// tool's single required string argument, whatever the server calls it.
export function stepArgs(step, tool) {
  if (step.args) return step.args;
  const schema = tool?.inputSchema ?? {};
  const required = schema.required ?? Object.keys(schema.properties ?? {});
  const key = required.find((k) => schema.properties?.[k]?.type === "string") ?? required[0];
  if (!key) throw new Error(`Can't tell which argument of ${step.tool} takes the value`);
  return { [key]: step.value };
}

export const today = () => new Date().toISOString().slice(0, 10);
