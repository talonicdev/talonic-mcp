import type { RawSection } from "../types"
import { link, tool } from "../routes"
import { TOOL_REGISTRY } from "../generated/tool-registry"

const PUBLIC = new Set(["core", "agent_tasks", "decision_tasks"])
const CORE = TOOL_REGISTRY.filter((t) => PUBLIC.has(t.group)).length
const PROCESS = TOOL_REGISTRY.filter((t) => t.group === "processes").length
const MORE = TOOL_REGISTRY.length - CORE - PROCESS

export const sections: RawSection[] = [
  {
    slug: "mcp-introduction",
    parentSlug: "overview",
    title: "What an agent can do with Talonic",
    seoTitle: "Talonic MCP Server: What Your AI Agent Can Do — Talonic",
    description:
      "Connect your agent to find real tables and fields, check permissions and trace answers to source records. Try fictional data first without an account.",
    content: [
      {
        type: "paragraph",
        text: 'Talonic gives agents one data layer over tables, documents, mail and business systems. Connect `https://mcp.talonic.com/mcp` and sign in, then ask which tables and fields exist, which records explain a number or what a person can see. To try it on fictional data without an account, connect to `https://mcp.talonic.com/sample`. Call talonic_explore with {"view":"quickstarts"} and use the selected task on the same connection. Send only fictional inputs. If the sample returns HTTP 429, wait for Retry-After or run npx -y @talonic/mcp@latest --try locally.',
      },
      {
        type: "paragraph",
        text: 'Which tables contain `IssueId`? On the public sample, call `talonic_discover_data` with `{"view":"tables","match":"IssueId"}`. Expect `Maintenance/issues` and `Maintenance/jobs`. The lookup returns column names without opening records. To check this with Node.js 18 or later, install `@talonic/mcp` and run `node node_modules/@talonic/mcp/examples/schema-discovery/check.mjs --fields`.',
      },
      {
        type: "paragraph",
        text: 'Which property is work order `WO-50480` for? On the public sample, call `talonic_sample_trace` with `{"value":"WO-50480"}`. Follow `IssueId` to the issue and `PropertyRef` to the property. Cite all three records. To check both links with Node.js 18 or later, install `@talonic/mcp` and run `node node_modules/@talonic/mcp/examples/schema-discovery/check.mjs`. This example sends a fictional order to the sample. It uses no files or credentials.',
      },
      {
        type: "paragraph",
        text: 'To see the answer without configuring MCP, run `npx @talonic/node@latest sample` with Node.js 18 or newer. With Python 3.10 or newer, run `python -m pip install "talonic>=0.1.7"` in a virtual environment, then `python -m talonic sample --pretty`. Both commands send the same fictional lookup without workspace credentials. Expect issue `FX-101839`, property `PRP-21346` and three records in `evidence`. Check the links before using the answer.',
      },
      {
        type: "paragraph",
        text: "Will joining two CSVs count orders twice? With permission, run `talonic-mcp --inspect-csv left.csv right.csv` on the two exports. See which columns share values, how often a record would appear and which records would disappear. No upload or sign-in. Confirm the keys mean the same thing before adding amounts. Keep the report private.",
      },
      {
        type: "paragraph",
        text: "Which two tables can I join without counting records twice? Run `talonic-mcp try schema-discovery` to see a synthetic example with column names, matched rows and a check for missing or duplicate keys. Run `talonic-mcp try` to browse the offline examples. Each result names the workspace tool to use after connecting.",
      },
      {
        type: "paragraph",
        text: "Compare CSV files in JavaScript or TypeScript without starting an MCP server. Install `@talonic/mcp` and run `node node_modules/@talonic/mcp/examples/replay-check/import.mjs`. The two differences cancel in the total. After the correction only B differs, at invoice record 2 and approval record 1.",
      },
      {
        type: "paragraph",
        text: "Use `import { compareCsv } from '@talonic/mcp/csv'`. Pass two independent UTF-8 byte arrays or Files and the key and amount column names for each. Check `sameBytes`, `report.status` and `report.evidence`. Reuse `report.recipe` with new inputs. The module works locally without credentials. Each file can contain up to 2,000 records and 8 MiB. Wide files have additional limits.",
      },
      {
        type: "paragraph",
        text: "Compare two CSV exports again next week. Open `examples/replay-check/weekly.md` in the installed package or read `weekly_csv` from `talonic-mcp --guide --json`. Copy the three fictional files into a fresh private folder. The standalone CLI works offline after installation without sign-in or uploads.",
      },
      {
        type: "paragraph",
        text: "Run `talonic-mcp --compare-csv left.csv leftKey right.csv rightKey` with exact headers. Use distinct UTF-8 comma-separated files with up to 2,000 data records and 8 MiB each, and 1 MiB per record. Append `--amount leftAmount rightAmount` for amounts in the same unit. With `--locale en-GB --currency £` every amount must include £. Invalid amounts prevent totals. Check separate currency columns and period coverage independently.",
      },
      {
        type: "paragraph",
        text: "Append `--recipe-only` and save the settings and baseline fingerprints in a new private file. Run `talonic-mcp --check-csv rules.json left.csv right.csv --review` for a text report. Exit 0 means the selected fields agree. On exit 2, omit the output flags to check JSON status. Investigate `review` and withhold conclusions for `empty` or incomplete inputs. Exit 1 means the check failed. Discard partial results.",
      },
      {
        type: "paragraph",
        text: 'On the offline sample server, call talonic_explore with {"view":"tasks"} for five runnable examples. Pass the chosen arguments to the named tool on the same server. You can also use inputSchema.examples[0] from the tool list. The default reconciliation checks IDs. Start with --sample-approvals to compare invoice amounts instead. To see which tasks use a different sample, read the MCP resource talonic://docs/registry/tasks.json. Keep sample arguments and results separate from workspace data.',
      },
      {
        type: "paragraph",
        text: "Run npx -y @talonic/mcp@latest --try for JSON evidence from five synthetic examples. Append one tool name to run a single example. Use --guide for the offline instructions. To find the right tool for a task, list MCP resources and read talonic://docs/registry. It includes sample arguments and links to the guides at https://talonic.com/docs/data-registry. Reading this bundled guide makes no workspace request. The hosted service can count initialization requests by claimed client family, credential type and sign-in status. These counts include retries. A connection attempt does not establish that a tool succeeded. Workspaces with work status enabled can also report successful calls. Talonic counts these by workspace, UTC day, client family and connection method, without including a person or tool name in this aggregate. Missing reports cannot establish inactivity. The offline sample sends no such events.",
      },
      {
        type: "paragraph",
        text: 'Talonic helps agents reconcile records across tables, connected systems and documents, check evidence and reuse lookups in apps. Explore a synthetic registry offline with the local server. Omit TALONIC_API_KEY and call talonic_explore, then talonic_sample_search to find a value and talonic_sample_trace to follow its relationships. To find a column without reading rows, call talonic_discover_data with {"view":"tables","match":"IssueId"}. Omit match for a list of visible reference tables. Use a returned table_id for column names. Use talonic_discover_data with {} to inspect permissions, talonic_reconcile_records to compare jobs and issues, talonic_search_across_sources to find a reference and talonic_build_app_draft to prepare a reusable check. Try talonic_monitor_mcp with simulated connection history. Set a key and restart for workspace access. Hosted connections require sign-in.',
      },
      {
        type: "callout",
        variant: "info",
        text: `New here? ${link("install-overview", "Connect your agent")} in two minutes, then try the ${link("recipe-contract-question", "contract question recipe")}.`,
      },
      { type: "heading", level: 2, id: "what-you-can-do", text: "What your agent can do" },
      {
        type: "list",
        items: [
          `**Find.** Locate documents by name or keyword, filter them by extracted values ("invoices over 10,000 EUR"), and find which field holds a concept. ${link("tools-by-task", "Find tools")}.`,
          "**Read and extract.** Turn any PDF, scan, image, DOCX or email into JSON that matches the fields you ask for, with a confidence score per field and the page and passage each value came from. Or get the full text.",
          "**Ask.** Ask a question in plain words and get an answer with citations to the documents it rests on, checked before it is returned.",
          "**Run.** Run one of your workspace's Specs over a set of documents and read back one clean row per document.",
          "**Review and decide.** Sign off or send back items waiting for you, and take on checks or decisions your workspace hands to an outside agent.",
          "**Build and automate.** Describe a process in your own words (what comes in, what is checked, who signs, what goes out), test it on real documents, publish it, and watch its runs.",
          "**Connect and organise.** Connect a source such as a drive or mailbox, import from it, tag, move and group documents, and keep collections and saved filters.",
          "**Author Specs and curate data.** Create, check, test and publish a Spec; review flagged values and cases; keep data products and policies current.",
          "**Look after the workspace.** Keep each company's documents apart, check credits, pricing and usage, manage the team, retention and legal holds.",
        ],
      },
      { type: "heading", level: 2, id: "how-it-works", text: "How it fits together" },
      {
        type: "paragraph",
        text: "Your agent calls Talonic tools; Talonic does the reading and checking and returns structured results. Every call runs as you: it sees only your workspace and can do only what your role allows, exactly like the web app. Writes that send mail, call other systems or can't be undone say so in their description, and the agent is told to call them only when you ask.",
      },
      {
        type: "list",
        items: [
          `**${CORE} tools** are listed in every session.`,
          `**${PROCESS} process tools** are listed when your role can see processes in the workspace.`,
          `**${MORE} more tools** cover the rest of the workspace (Spec authoring, sources, Spec runs and ingest, organising documents, review and cases, data products, team and records administration, your thread, and app workflows). Each set is listed when your role can use that part of the workspace; ${link("tools-by-task", "Tools by task")} lists them all.`,
          "Enabled apps can add tools. Check the current session before acting. To [build an app](https://talonic.com/docs/platform/apps-gallery), start with a table the reader can open.",
        ],
      },
      { type: "heading", level: 2, id: "two-ways-to-connect", text: "Two ways to connect" },
      {
        type: "list",
        items: [
          "**Hosted** at `https://mcp.talonic.com/mcp`. Sign in with your Talonic account; no key to copy. Best for Claude.ai, ChatGPT and Claude Code.",
          "**Local** with `npx -y @talonic/mcp@latest` and an API key. Best for desktop and IDE clients that start the server on your machine and can read local files.",
        ],
      },
      { type: "heading", level: 2, id: "first-call", text: "Your first call" },
      {
        type: "paragraph",
        text: `Once connected, ask your agent: "What documents do I have in Talonic about invoices?" It calls ${tool("talonic_search")} and lists them. Then: "Extract the vendor, total and due date from the first one." It calls ${tool("talonic_extract")} and returns JSON with a confidence score for each field.`,
      },
      { type: "heading", level: 2, id: "next", text: "Next" },
      {
        type: "list",
        items: [
          link("install-overview", "Connect your client"),
          link("tools-by-task", "Tools by task"),
          link("files-and-uploads", "Files and uploads"),
          link("recipe-set-up-workspace", "Recipe: set up a workspace end to end"),
        ],
      },
    ],
    related: [
      { label: "Connect your agent", slug: "install-overview" },
      { label: "Tools by task", slug: "tools-by-task" },
      { label: "Get an API key", slug: "get-api-key" },
    ],
    faq: [
      {
        question: "Which AI clients work with the Talonic MCP server?",
        answer:
          "Any client that speaks the Model Context Protocol. Claude.ai, Claude Desktop, Claude Code, ChatGPT, Cursor, Cline, Continue and Cowork have step-by-step instructions on the Connect page.",
      },
      {
        question: "Can the agent see other people's documents?",
        answer:
          "No. Every call runs with your credential and your workspace role, so the agent sees and changes exactly what you could in the web app, and nothing else.",
      },
      {
        question: "Does using the MCP server cost extra?",
        answer:
          "No. Tool calls use the same credits as the web app and the API. Reading, listing and searching are free; extracting, asking and running Specs use credits. Each tool page says what it costs.",
      },
    ],
    mentions: ["MCP server", "AI agent", "document extraction", "Model Context Protocol"],
  },
  {
    slug: "why-mcp",
    parentSlug: "overview",
    title: "Why connect your agent to Talonic",
    seoTitle: "Why Connect Your AI Agent to Talonic Over MCP — Talonic",
    description:
      "Reading documents inside a chat gives you text. Connecting Talonic gives your agent checked fields, cited answers, your saved Specs and processes it can run.",
    content: [
      {
        type: "paragraph",
        text: "An agent can read a PDF you paste into a chat. What it can't do on its own is give you the same fields every time, show where each value came from, remember the thousand documents you processed last quarter, or start the approval your team runs on every invoice. Connecting Talonic adds those.",
      },
      {
        type: "list",
        items: [
          "**Same fields, every time.** You say which fields you want once (or save them); every document comes back in that shape, with a confidence score per field.",
          "**Evidence.** Each value links to the page and passage it came from, and answers cite the documents they rest on, so you can check before you act.",
          "**Your whole workspace.** Questions run across every document you have added, not only the one in the chat.",
          "**Your rules.** The agent runs the Specs and processes your team already set up, with the same permissions and sign-offs as the web app.",
          "**Large files.** Files too big for a chat go through an upload link instead.",
        ],
      },
      {
        type: "paragraph",
        text: `Start with ${link("install-overview", "Connect your agent")}, or see ${link("mcp-introduction", "what an agent can do")}.`,
      },
    ],
    related: [
      { label: "What an agent can do", slug: "mcp-introduction" },
      { label: "Connect your agent", slug: "install-overview" },
    ],
    faq: [],
    mentions: ["MCP", "document extraction", "AI agents"],
  },
  {
    slug: "get-api-key",
    parentSlug: "overview",
    title: "Get an API key",
    seoTitle: "Get a Talonic API Key for the MCP Server — Talonic Docs",
    description:
      "Create a Talonic API key for local MCP installs and header-based clients. Hosted connectors in Claude.ai, ChatGPT and Claude Code sign you in without a key.",
    content: [
      {
        type: "paragraph",
        text: "Offline samples and local CSV checks require no account or API key. To access a workspace from the local stdio server, set a Talonic API key in the client environment. Hosted connectors in Claude.ai, ChatGPT and Claude Code sign you in with your Talonic account instead, so you can skip this page for those.",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Sign in at [app.talonic.com](https://app.talonic.com) and check the workspace. A workspace created at sign-up may need approval. You can compare your own CSV files locally while you wait.",
          "Open **Settings → API Keys** and choose **Create key**.",
          "Copy the key. It starts with `tlnc_` and is shown once.",
          `Put it in your client's config as \`TALONIC_API_KEY\` (local) or an \`Authorization: Bearer\` header (hosted). ${link("install-overview", "Connect your agent")} has the snippets.`,
        ],
      },
      {
        type: "paragraph",
        text: "A key acts as the person who created it, in one workspace, and never with more rights than that person's role. Create a separate key per workspace and per machine so you can revoke one without breaking the others.",
      },
      {
        type: "callout",
        variant: "warning",
        text: "For a separate trial, [see the quickstart](https://talonic.com/docs/quickstart). Agents need permission to create a workspace and separate permission to upload files. Keep keys out of source control and screenshots. If a key leaks, revoke it under **Settings → API Keys** and create a new one.",
      },
    ],
    related: [
      { label: "Connect your agent", slug: "install-overview" },
      { label: "Configuration", slug: "env-variables" },
    ],
    faq: [
      {
        question: "Do I need an API key to use Talonic in Claude.ai or ChatGPT?",
        answer:
          "No. Hosted connectors sign you in with your Talonic account and keep the access token for you. You only need a key for a local install or a client that sends its own headers.",
      },
    ],
    mentions: ["API key", "tlnc_", "authentication"],
  },
  {
    slug: "agent-decision-guide",
    parentSlug: "overview",
    title: "Which tool to use",
    seoTitle: "Which Talonic MCP Tool Should My Agent Use? — Talonic",
    description:
      "This guide moved to Tools by task: every Talonic MCP tool grouped by what you want done, from finding documents to running and building your processes.",
    content: [
      {
        type: "paragraph",
        text: `This page moved. ${link("tools-by-task", "Tools by task")} groups every tool by what you want done.`,
      },
    ],
    related: [{ label: "Tools by task", slug: "tools-by-task" }],
    faq: [],
    mentions: [],
  },
]
