# Context MCP bench

This repo measures what [Sanity Context](https://www.sanity.io/context) loads into an agent's context window before the agent answers anything. It uses the method Corsair used for 15 popular MCP servers in [Best MCP servers in 2026](https://corsair.dev/blog/best-mcp-servers), so the numbers can sit next to theirs.

## Latest results

<!-- results:start -->
Measured 2026-12-22 with Anthropic count_tokens (claude-opus-5-5). Calibration against Context7: 1,829 tokens, Corsair published 1,829 (**pass**).

### Compared with other MCP servers

Tool definitions only, from smallest to largest. The other 15 servers are [Corsair's counts](https://corsair.dev/blog/best-mcp-servers) from 28 November 2026.

- **A Knowledge Base endpoint loads 949 tokens** of tool definitions. 3 of the 15 servers load less, 12 load more.
- **A dataset endpoint loads 7,234 tokens** of tool definitions. 9 of the 15 servers load less, 6 load more.

| Server | Tools | Tokens | |
| :- | -: | -: | :- |
| Fetch | 1 | 507 | █ |
| Sequential Thinking | 1 | 892 | █ |
| Time | 3 | 941 | █ |
| **Sanity Context, Knowledge Base** | **4** | **949** | █ |
| Exa | 3 | 1,811 | ██ |
| Context7 | 2 | 1,829 | ██ |
| Memory | 9 | 2,857 | ███ |
| Git | 14 | 2,862 | ███ |
| Filesystem | 16 | 4,863 | ████ |
| Playwright | 25 | 6,997 | ██████ |
| **Sanity Context, dataset** | **4** | **7,234** | ██████ |
| **Sanity Context, dataset + Knowledge Base** | **7** | **7,994** | ███████ |
| Chrome DevTools | 33 | 12,324 | ███████████ |
| Supabase | 37 | 12,809 | ███████████ |
| Brave Search | 9 | 15,347 | ██████████████ |
| GitHub | 46 | 19,426 | █████████████████ |
| Firecrawl | 34 | 32,213 | █████████████████████████████ |
| Notion | 24 | 33,442 | ██████████████████████████████ |

These servers do different jobs, so this ranks how much context they use, not how good they are. Corsair didn't count what a server loads after connecting, so initial context is left out here and listed below.

### Everything Sanity Context loads before the first question

| Setup | Tool definitions | Initial context | Total |
| :- | -: | -: | -: |
| Small Knowledge Base | 951 | 621 | 1,572 |
| Large Knowledge Base | 949 | 1,098 | 2,047 |
| Small dataset + Knowledge Base | 7,163 | 664 | 7,827 |
| Large dataset | 7,234 | 16,241 | 23,475 |
| Large dataset + large Knowledge Base | 7,994 | 17,252 | 25,246 |

**The large dataset is a mature one.** It's the production dataset behind sanity.io, its docs and Sanity Learn, with content going back to 2017 and a schema that has grown to 133 types. The overview of that schema makes up nearly all of its 16,241 tokens of initial context, around 120 per type. The small test dataset has 2 types and loads 664, Knowledge Base outline included. We haven't measured what's typical, so don't read 23,475 as an average.

Per-tool counts and tool results are in [RESULTS.md](RESULTS.md).
<!-- results:end -->

Tool definitions load with every request in clients that send all tools up front. Initial context loads once, when the agent calls `initial_context` or when the client inlines it in the system prompt. The numbers above are generated on every run; don't edit them by hand.

## What Sanity Context is

[Sanity Context](https://www.sanity.io/context) gives your agents the facts from your own content over one hosted, read-only MCP endpoint. You bring the agent and the model.

An endpoint serves Knowledge Bases, a Sanity dataset, or both. To build a Knowledge Base, Context reads your docs, website and files ahead of time and writes them up as topic entries that cite their sources. It flags contradictions between sources for a person to resolve. Agents start from an outline of the entries, then search and read them, so there's no vector database or ingestion pipeline to run. A dataset source gives agents your schema and live queries over structured content, such as products, prices and stock.

Everything an endpoint loads before the first question takes up room in the context window, and in many clients it's sent with every request. This repo measures that cost.

Learn more:

- [sanity.io/context](https://www.sanity.io/context): the product overview
- [Sanity Context docs](https://www.sanity.io/docs/context/introduction): how it works and how to connect an agent
- [Knowledge Bases](https://www.sanity.io/docs/context/knowledge-bases): what a build produces and how agents use it
- [Context MCP tools](https://www.sanity.io/docs/context/mcp-tools): every tool an endpoint serves, by source type
- [Quick start](https://www.sanity.io/docs/context/quickstart): build a Knowledge Base, create an endpoint and connect an AI tool

## What it measures

For each setup in [`bench.config.json`](bench.config.json):

1. **Tool definitions.** Every tool's name, description and input schema from `tools/list`. Clients that load all tools up front send these with every request.
2. **Initial context.** What the `initial_context` tool returns, and what the `/initial-context` route returns for inlining into a system prompt: endpoint instructions, the Knowledge Base outline or the dataset schema overview.
3. **Tool results for one fixed task.** The size of what a fixed sequence of calls returns. This is a call sequence, not a model run.

## Method

- Tools come from `tools/list` through the official MCP TypeScript SDK, following `nextCursor`.
- Tool definitions are counted on `claude-opus-5-5`, named `mcp__sanity-context__<tool>` the way Claude Code names them. Each figure is the count with the tools minus the count with a one-line stub tool. This is Corsair's method.
- Counts come from Anthropic's `count_tokens` endpoint, or through OpenRouter: a 1-token request to `anthropic/claude-opus-5.5`, reading `usage.prompt_tokens`, which OpenRouter reports with the model's own tokenizer. Each run records which one it used.
- Text (initial context, tool results) is counted as a user message with the text, minus the same message without it.
- **Calibration:** every run first measures Context7 4.9.1 the same way. Corsair counted 1,829 tokens and 5,247 characters for it. If the run lands more than 10 tokens off, it fails, because the method no longer matches.

## Setups

| Setup | Endpoint | Sources |
| :- | :- | :- |
| Small Knowledge Base | `context-playground-support` | Playground: Product support. 9 entries from 27 source chunks, fictional demo content |
| Large Knowledge Base | `docs-mcp` | Docs KB. 1,819 entries from 29,162 source chunks, public Sanity documentation |
| Small dataset + Knowledge Base | `docs-tests` | An internal test dataset with 2 schema types, plus a small Knowledge Base. Counts only, no raw payloads |
| Large dataset | `footprint-dataset` | The production dataset for sanity.io, its docs and Sanity Learn. Content going back to 2017, 133 schema types |
| Large dataset + large Knowledge Base | `footprint-combined` | The large dataset and the large Knowledge Base |

None of the endpoints have custom instructions.

## Caveats

- **Clients differ.** Claude Code's tool search defers tool definitions until the agent needs them. Many other clients send every tool with every request.
- **Initial context depends on the content.** A Knowledge Base outline collapses to its top-level sections past a certain size, so it stays small. A dataset schema overview grows with the schema. Dataset tool definitions mostly don't: `groq_query` carries a GROQ guide of about 3,600 tokens, plus about 800 more when semantic search is on. If you write the agent loop yourself, you can [inline initial context](https://www.sanity.io/docs/context/inline-initial-context) in the system prompt instead of serving the tool.
- **Instructions add to it.** Endpoint instructions can add up to 10,000 characters to the initial context. These setups have none.
- **Counts are for one tokenizer.** Other models count the same text differently. OpenRouter measured the same 46 GitHub tools at 19,436 tokens on Claude and 8,903 on GPT-6 Luna.
- **One fixed task is not a benchmark** of answer quality or cost per answer.

## Run it

You need an organization API token with Context Viewer access (Manage > API > Tokens, at the organization level) and one of these:

- an Anthropic API key, for the free `count_tokens` endpoint
- an OpenRouter API key, which pays for the input tokens of each count: about 100,000 tokens a run, or roughly $0.40 at $4 per million

If both are set, the Anthropic key wins.

```sh
cp .env.example .env   # add both values
npm ci
npm run all            # calibrate, measure, write RESULTS.md
```

`npm run measure kb-small kb-large` measures only the setups you name.

**In GitHub Actions:** add `SANITY_ORG_TOKEN` and either `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY` as repository secrets, then run the **Measure** workflow. It also runs on the first of every month and commits the results.

**Without credentials:** `node test/mock-server.mjs` starts a stand-in server. Then run `CONTEXT_MCP_BASE_URL=http://localhost:4141/mcp SANITY_ORG_TOKEN=test npm run measure`.

## Raw data

Each run writes `results/<date>.json` and `results/latest.json`. For setups with public content, `results/raw/<date>/` holds the exact `tools/list` response, initial context and tool results. For the others, the JSON records a SHA-256 of each payload, so a later run can show whether anything changed.

## Using the numbers

Cite the date and the model with every number. Compare tool definitions with tool definitions: Corsair's table counts definitions only.
