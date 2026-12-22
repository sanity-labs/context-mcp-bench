// Measure each Context MCP setup in bench.config.json:
//   1. tool definitions (tools/list), counted with Corsair's method
//   2. initial context, from the initial_context tool and the /initial-context route
//   3. tool results for one fixed call sequence (not a model run)
// Writes results/<date>.json and results/latest.json.

import { mkdir, writeFile } from "node:fs/promises";
import {
  config, connectHttp, endpointUrl, listAllTools, resultText, sdkVersions, sha256,
  stepArgs, toModelTools, toolStats, tokenCounter, today,
} from "./lib.mjs";

const token = process.env.SANITY_ORG_TOKEN;
if (!token) {
  console.error("Set SANITY_ORG_TOKEN to an organization API token with Context Viewer access.");
  process.exit(1);
}
const counter = tokenCounter();
console.log(counter ? `Counting with ${counter.label}` : "No ANTHROPIC_API_KEY or OPENROUTER_API_KEY: recording characters only.");

const date = today();
const rawDir = new URL(`../results/raw/${date}/`, import.meta.url);
const only = process.argv.slice(2);
const setups = config.setups.filter((s) => only.length === 0 || only.includes(s.id));
const results = [];

const tokensOf = async (text) => (counter ? counter.text(text) : null);

for (const setup of setups) {
  const url = endpointUrl(setup.endpoint);
  const out = { id: setup.id, label: setup.label, endpoint: setup.endpoint, sources: setup.sources };
  console.log(`\n${setup.label} (${setup.endpoint})`);
  let client;
  try {
    client = await connectHttp(url, token);
    // The text names the Knowledge Base and its sections, so only its size is recorded.
    out.serverInstructionsCharacters = client.getInstructions()?.length ?? 0;

    // 1. Tool definitions
    const tools = await listAllTools(client);
    out.definitions = toolStats(tools, config.serverName);
    const modelTools = toModelTools(tools, config.serverName);
    out.definitions.tokens = counter ? await counter.tools(modelTools) : null;
    // Each tool on its own, to show where the tokens go. These don't add up exactly to the total.
    out.definitions.perTool = [];
    for (const t of modelTools) {
      out.definitions.perTool.push({
        name: t.name.split("__").pop(),
        characters: JSON.stringify({ ...t, name: t.name.split("__").pop() }).length,
        tokens: counter ? await counter.tools([t]) : null,
      });
    }
    console.log(`  definitions: ${out.definitions.tools} tools, ${out.definitions.characters} chars, ${out.definitions.tokens ?? "?"} tokens`);

    // 2. Initial context, both ways
    const viaTool = resultText(await client.callTool({ name: "initial_context", arguments: {} }));
    const res = await fetch(`${url}/initial-context?heading_offset=0`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`/initial-context returned HTTP ${res.status}`);
    const viaHttp = await res.text();
    out.initialContext = {
      tool: { characters: viaTool.length, tokens: await tokensOf(viaTool), sha256: sha256(viaTool) },
      http: { characters: viaHttp.length, tokens: await tokensOf(viaHttp), sha256: sha256(viaHttp) },
    };
    console.log(`  initial context: ${viaTool.length} chars, ${out.initialContext.tool.tokens ?? "?"} tokens`);

    // 3. Fixed trace
    out.trace = [];
    for (const step of setup.trace) {
      const tool = tools.find((t) => t.name === step.tool);
      const entry = { tool: step.tool };
      try {
        if (!tool) throw new Error("tool not served by this endpoint");
        entry.args = stepArgs(step, tool);
        const result = await client.callTool({ name: step.tool, arguments: entry.args });
        const text = resultText(result);
        Object.assign(entry, { isError: Boolean(result.isError), characters: text.length, tokens: await tokensOf(text), sha256: sha256(text) });
        if (setup.publishRaw) await save(`${setup.id}/${out.trace.length + 1}-${step.tool}.txt`, text);
      } catch (error) {
        entry.error = String(error.message ?? error);
      }
      out.trace.push(entry);
      console.log(`  trace ${step.tool}: ${entry.error ?? `${entry.characters} chars, ${entry.tokens ?? "?"} tokens`}`);
    }

    if (setup.publishRaw) {
      await save(`${setup.id}/tools.json`, JSON.stringify(tools, null, 2));
      await save(`${setup.id}/initial-context.md`, viaHttp);
    } else {
      // Git-ignored and never uploaded: only there for local debugging.
      await savePrivate(`${setup.id}/tools.json`, JSON.stringify(tools, null, 2));
      await savePrivate(`${setup.id}/initial-context.md`, viaHttp);
    }
    out.firstTurnTokens = counter
      ? out.definitions.tokens + out.initialContext.tool.tokens
      : null;
  } catch (error) {
    out.error = String(error.message ?? error);
    console.error(`  failed: ${out.error}`);
  } finally {
    await client?.close().catch(() => {});
  }
  results.push(out);
}

async function savePrivate(path, text) {
  const file = new URL(`../private-raw/${path}`, import.meta.url);
  await mkdir(new URL(".", file), { recursive: true });
  await writeFile(file, text);
}

async function save(path, text) {
  const file = new URL(path, rawDir);
  await mkdir(new URL(".", file), { recursive: true });
  await writeFile(file, text);
}

const run = {
  date,
  model: config.model,
  counter: counter?.label ?? null,
  apiVersion: config.apiVersion,
  method: "Tool definitions: input tokens with mcp__<server>__<tool> names, minus a one-line stub tool (Corsair's method). Text: input tokens of a user message with the text, minus the same message without it.",
  versions: await sdkVersions(),
  setups: results,
};

await mkdir(new URL("../results/", import.meta.url), { recursive: true });
const json = JSON.stringify(run, null, 2) + "\n";
await writeFile(new URL(`../results/${date}.json`, import.meta.url), json);
await writeFile(new URL("../results/latest.json", import.meta.url), json);
console.log(`\nWrote results/${date}.json`);
if (results.some((r) => r.error || r.trace?.some((t) => t.error))) process.exit(1);
