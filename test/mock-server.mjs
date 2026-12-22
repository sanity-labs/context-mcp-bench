// A stand-in for Context MCP, to test the harness without credentials:
//   node test/mock-server.mjs &
//   CONTEXT_MCP_BASE_URL=http://localhost:4141/mcp SANITY_ORG_TOKEN=test npm run measure
// Serves every endpoint name with the same tools and fixed responses.

import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const INITIAL = "# Mock: Context\n\n## Knowledge bases\n\n### Mock KB\nKnowledge base id: `kbMock`\n2 entries.\n\nfirst_entry\nsecond_entry\n";

function build() {
  const server = new McpServer({ name: "mock-context", version: "0.0.0" });
  const text = (t) => ({ content: [{ type: "text", text: t }] });
  server.registerTool("initial_context", { description: "Call this first.", annotations: { readOnlyHint: true } }, async () => text(INITIAL));
  server.registerTool("kb_search", { description: "Search entries.", inputSchema: { query: z.string() }, annotations: { readOnlyHint: true } }, async ({ query }) => text(`Results for ${query}: first_entry`));
  server.registerTool("kb_read", { description: "Read entries.", inputSchema: { paths: z.array(z.string()) }, annotations: { readOnlyHint: true } }, async ({ paths }) => text(paths.map((p) => `# ${p}\nBody.`).join("\n")));
  server.registerTool("schema_explorer", { description: "Schema for a type.", inputSchema: { typeName: z.string() } }, async ({ typeName }) => text(`${typeName}: title<string>`));
  server.registerTool("groq_query", { description: "Run GROQ.", inputSchema: { query: z.string() } }, async () => text('[{"title":"A"}]'));
  return server;
}

createServer(async (req, res) => {
  if (req.headers.authorization !== "Bearer test") return res.writeHead(401).end();
  if (req.url.includes("/initial-context")) return res.writeHead(200, { "content-type": "text/plain" }).end(INITIAL);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => transport.close());
  await build().connect(transport);
  let body = "";
  for await (const chunk of req) body += chunk;
  await transport.handleRequest(req, res, body ? JSON.parse(body) : undefined);
}).listen(4141, () => console.log("mock Context MCP on http://localhost:4141/mcp/<name>"));
