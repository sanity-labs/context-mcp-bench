// Calibration: measure Context7 the same way and compare with Corsair's published count.
// If this doesn't match, the method differs from Corsair's and the Sanity numbers
// can't sit next to theirs.

import { mkdir, writeFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { config, listAllTools, toModelTools, toolStats, tokenCounter, today } from "./lib.mjs";

const cal = config.calibration;
const client = new Client({ name: "context-mcp-bench", version: "0.1.0" });
// Pass the full environment: the SDK's trimmed default drops proxy settings,
// and Context7 then hangs on its startup network call.
await client.connect(new StdioClientTransport({ command: cal.command, args: cal.args, stderr: "ignore", env: process.env }));
const tools = await listAllTools(client);
await client.close();

const stats = toolStats(tools, cal.serverName);
const counter = tokenCounter();
const tokens = counter ? await counter.tools(toModelTools(tools, cal.serverName)) : null;
const diff = tokens === null ? null : tokens - cal.expectedTokens;
const status = tokens === null ? "skipped (no token counter key)" : Math.abs(diff) <= cal.tolerance ? "pass" : "fail";

const result = {
  date: today(),
  server: `${cal.label} (${cal.args.at(-1)})`,
  model: config.model,
  counter: counter?.label ?? null,
  ...stats,
  tokens,
  expectedTokens: cal.expectedTokens,
  difference: diff,
  status,
  source: cal.source,
};

await mkdir(new URL("../results/", import.meta.url), { recursive: true });
await writeFile(new URL("../results/calibration.json", import.meta.url), JSON.stringify(result, null, 2) + "\n");

console.log(`Calibration against ${result.server}: ${stats.tools} tools, ${stats.characters} characters`);
console.log(tokens === null ? "Token count skipped: set ANTHROPIC_API_KEY or OPENROUTER_API_KEY." : `${tokens} tokens, expected ${cal.expectedTokens} (${diff >= 0 ? "+" : ""}${diff}): ${status}`);
if (status === "fail") process.exit(1);
