import type { DocBlock, RawSection } from "../types"
import { link, tool } from "../routes"

const issue = (id: string, title: string, fix: string): DocBlock[] => [
  { type: "heading", level: 3, id, text: title },
  { type: "paragraph", text: fix },
]

export const sections: RawSection[] = [
  {
    slug: "common-issues",
    parentSlug: "troubleshooting",
    title: "Troubleshooting",
    seoTitle: "Talonic MCP Troubleshooting: Fix Connection and Tool Errors",
    description:
      "Fix the common Talonic MCP problems: client won't connect, sign-in loops, authentication errors, missing tools, empty search results and stuck uploads.",
    content: [
      {
        type: "paragraph",
        text: "Fictional samples work without signing in. For your own data, check the connection in the app where you started. A sample result or a list of tools alone cannot confirm which workspace you reached.",
      },
      { type: "heading", level: 2, id: "connecting", text: "Connecting" },
      ...issue(
        "approval-wait",
        "The workspace picker looks stuck",
        "Selecting a workspace does not approve access. If you started the sign-in and want to continue, check the destination and permissions, then click Authorize once. Already clicked? Keep the tab open and check your assistant or terminal. Do not reload or approve again while the first request is pending. If your app reports a timeout, check for an active connection first. Start one fresh sign-in from the app only if it is still disconnected.",
      ),
      ...issue(
        "verify-workspace",
        "How do I confirm the right workspace?",
        "Use the connection the person approved. Ask your assistant to call the read-only `talonic_get_account` with `{}` once if available. Compare the returned workspace with the intended destination. Report only match, mismatch or unknown. If the names are ambiguous or the tool is missing, the result is unknown. Unless you have a match, stop before uploading or changing anything. Keep the account response private.",
      ),
      ...issue(
        "duplicate-server",
        "I see two Talonic connections",
        "The Talonic plugin includes a server. If you also added one manually, check which entry your assistant is using. In Codex, open `/mcp` and check its name and status. Verify the intended connection before acting. Leave working entries in place. Never share configuration files or sign-in links.",
      ),
      ...issue(
        "read-after-renewal",
        "Tools are listed but the first read fails with a transport error",
        "A tool list alone does not confirm a working session. If the service is available, open a fresh session in the same assistant and repeat only the read-only workspace check once. If it matches, continue there. If it fails, stop and report the time, client version and error category. If an upload, change or approval timed out, check its status before doing anything else. Never repeat a write just to test the connection.",
      ),
      ...issue(
        "renewal",
        "A connected assistant stopped working",
        "Check whether another session still works. For `503` or “temporarily unavailable”, keep the existing setup and check again after service returns. A timeout can leave the outcome unknown. Check the app before repeating an action. For `invalid_grant` on an existing connection, sign in once from that app. If access was refused or a new sign-in also fails, stop and report the app version, time with time zone and short error category. Keep browser addresses, codes, keys, tokens and raw logs private.",
      ),
      ...issue(
        "api-key-required",
        '"Only synthetic sample tools appear"',
        "The local server started without a workspace key. Put it in the `env` block of your client config under exactly `TALONIC_API_KEY`, check the JSON is valid, and fully quit and reopen the client (a new conversation is not enough).",
      ),
      ...issue(
        "not-listed",
        "Talonic does not appear in the client",
        'For a local install, `command` must be `npx` and `args` exactly `["-y", "@talonic/mcp@latest"]`. Run `npx -y @talonic/mcp@latest --version` in a terminal: it should print a version. Node.js 18 or later is required.',
      ),
      ...issue(
        "codex-hook-client",
        "Codex says “Hook failed” and “failed to get client”",
        "Open `/mcp` and check Talonic. If the service is unavailable, keep the setup and wait. If Codex says your sign-in expired, run `codex mcp login talonic` once. Wait for confirmation in the terminal, then check Talonic in a new session. If the exchange failed after approval, follow the steps below for the browser return page. Reinstalling the plugin won’t renew sign-in.",
      ),
      ...issue(
        "codex-reconnect",
        "One Codex session says “MCP authentication required”",
        "Check `/mcp verbose` in the affected window. If a new session works, refresh the connection in the affected window if available, or finish the turn and resume that session. An older window can keep a stale connection. If Codex reports an expired sign-in across sessions, run `codex mcp login talonic` once and wait for confirmation in the terminal. If a new session still shows Talonic signed out, stop and report the connection error.",
      ),
      ...issue(
        "hook-fallback",
        "A request appears in my terminal but no card arrives",
        "A message you type starts two quiet minutes across connected sessions unless you pinned Away for a set time. If Talonic cannot confirm access in time, decide in the terminal. Check the original action before trying again. A connection error alone cannot tell you whether it ran.",
      ),
      ...issue(
        "codex-continuation",
        "Codex says “Blocked by hook” after my reply",
        "When the next line contains your Talonic reply and the session continues, Codex has used your answer as your next instruction. You can leave the session running. If it says “Hook failed” instead, check the connection in that window.",
      ),
      ...issue(
        "local-return",
        "I see a plain local page after approving access",
        "Your assistant controls that page. Codex can show “Authentication complete” before the token exchange finishes. Wait for the terminal to confirm sign-in. In a new Codex session, open `/mcp` and check that Talonic lists tools. If the page expired before approval, run `codex mcp login talonic` once. If the exchange failed after approval or a new session is still signed out, stop. Report the Codex version and a short description of the error. Keep codes, tokens and logs private. In Claude Code or Copilot CLI, reopen `/mcp` and sign in to Talonic. Never paste the browser address into chat.",
      ),
      ...issue(
        "sign-in",
        "Connector sign-in does not return to the chat",
        "Check the connection in the app where you started. If you declined, stop. After a timeout, check whether you are connected. If still disconnected and you want to proceed, start one fresh sign-in from Claude.ai Connectors or ChatGPT Apps. Choose the correct Talonic account and workspace. If access is blocked, ask your workspace admin to check membership.",
      ),
      ...issue(
        "auth-error",
        "Every call fails with an authentication error",
        `For a hosted connector, follow the sign-in and renewal checks above. A plugin that signs in through your browser does not need an API key. For a local server using an ${link("get-api-key", "API key")}, check the selected workspace and key status in **Settings → API Keys**. Keep the key out of chat.`,
      ),
      { type: "heading", level: 2, id: "tools", text: "Tools" },
      ...issue(
        "missing-tools",
        "Some tools are missing",
        `If you see zero tools, check sign-in and the connection in this session first. Process tools appear only when your role can see processes; app tools only when the app is enabled for you; ChatGPT omits the two generic data-query tools. Decision-task tools marked not callable mean the connector was added before it could ask for \`apps:decide\`: remove and re-add it. ${link("tools-by-task", "Tools by task")} shows what each session lists.`,
      ),
      ...issue(
        "stale-descriptions",
        "Tool descriptions or tools look out of date",
        "Clients cache the tool list. Restart the client, or reconnect the connector, after Talonic adds or changes tools.",
      ),
      ...issue(
        "search-empty",
        "Search returns nothing for something that exists",
        `${tool("talonic_search")} matches words literally. Search with one short, singular keyword (\`invoice\`, not \`invoices from May\`) or the exact file name. For a concept rather than a word, use ${tool("talonic_find_data")}.`,
      ),
      ...issue(
        "filter-zero",
        'A filter like "total > 1000" returns nothing',
        `Number comparisons work only on fields stored as numbers. Check the field's \`dataType\` with ${tool("talonic_search")} or ${tool("talonic_get_field")}, and read any \`warnings[]\` on the response: it names fields it could not match.`,
      ),
      ...issue(
        "extract-schema",
        "Extract asks for fields",
        `${tool("talonic_extract")} needs to know what to pull: an inline \`schema\`, a saved \`schema_id\`, or \`auto_schema: true\` to have Talonic suggest the fields. The error includes a ready-to-use schema for your request.`,
      ),
      ...issue(
        "empty-fields",
        "Extract returns empty fields for a file I attached",
        `In Claude.ai and ChatGPT, a file sent inside the tool call is cut short by the client's size limit. Use ${tool("talonic_request_upload")} instead (${link("files-and-uploads", "Files and uploads")}).`,
      ),
      ...issue(
        "upload-stuck",
        "An upload seems stuck",
        "`pending_upload` means the link has not been used yet; `uploading`, `queued` and `extracting` are normal while a file is read. `ocr_failed`, `extraction_failed` or `error` are final: try a clearer scan or the original file. An expired link can be replaced by asking for a new one.",
      ),
      ...issue(
        "slow",
        "Long documents time out",
        `Reading time grows with page count. If your client gives up first, use an upload link or a Spec run (${tool("talonic_run_spec")}), which return at once and let the agent check progress.`,
      ),
      ...issue(
        "permission",
        "A write is refused (403)",
        "The call runs with your workspace role. The message names what is missing, such as a role, a grant or a scope; ask a workspace admin, or reconnect if it names a scope.",
      ),
      { type: "heading", level: 2, id: "report", text: "Reporting a problem" },
      {
        type: "paragraph",
        text: "Include your client and its version, the server version (`npx -y @talonic/mcp@latest --version` for local installs), the tool name and the full error message. Open an issue on [GitHub](https://github.com/talonicdev/talonic-mcp/issues) or write to support from the web app.",
      },
    ],
    related: [
      { label: "Limits", slug: "known-limitations" },
      { label: "Connect your agent", slug: "install-overview" },
      { label: "Files and uploads", slug: "files-and-uploads" },
    ],
    faq: [
      {
        question: "Why does my agent say it can't find a document I know is there?",
        answer:
          "Search matches words literally. Ask it to search for one short keyword or the exact file name, or to look for the concept instead of the word.",
      },
    ],
    mentions: ["MCP troubleshooting", "connection errors", "authentication"],
  },
  {
    slug: "known-limitations",
    parentSlug: "troubleshooting",
    title: "Limits",
    seoTitle: "Talonic MCP Limits: File Sizes, Batches and Timeouts",
    description:
      "The limits that shape what an agent can do with Talonic: tool-call size in hosted chats, batch sizes, waits for answers, page sizes and what uses credits.",
    content: [
      {
        type: "paragraph",
        text: "The limits an agent works within, and what to do at each one.",
      },
      {
        type: "param-table",
        params: [
          {
            name: "File inside a tool call (hosted chats)",
            type: "about 32 KB",
            description: `Larger files arrive cut short. Use ${tool("talonic_request_upload")}, a \`file_url\` or a \`document_id\`.`,
          },
          {
            name: "File by path",
            type: "local install only",
            description:
              "`file_path` is read by the server on your machine; hosted sessions refuse it.",
          },
          {
            name: "Spec run",
            type: "500 documents or 20 URLs",
            description: "Per call to `talonic_run_spec`; split larger sets into several runs.",
          },
          {
            name: "Answer wait",
            type: "up to 55 s",
            description:
              "`talonic_ask` returns an `ask_id` after `wait_seconds`; collect the answer with `talonic_get_answer`.",
          },
          {
            name: "Run results page",
            type: "up to 200 rows",
            description: "Page through `talonic_get_run_results` with `cursor`.",
          },
          {
            name: "Field values page",
            type: "up to 100 rows",
            description: "Page through `talonic_field_values` with `cursor`.",
          },
          {
            name: "Decision package page",
            type: "up to 2,000 records",
            description: "Page through `talonic_read_decision_package` with `cursor`.",
          },
          {
            name: "Usage window",
            type: "1 to 365 days",
            description: "`talonic_get_usage` defaults to 30 days.",
          },
        ],
      },
      { type: "heading", level: 2, id: "credits", text: "What uses credits" },
      {
        type: "paragraph",
        text: `Reading a new document, extracting fields, asking a question and running a Spec or a process use credits, at the same rates as the web app and the API. Searching, filtering, listing, looking up and reading stored text are free. ${tool("talonic_get_pricing")} has the rates; ${tool("talonic_get_balance")} the balance.`,
      },
      {
        type: "heading",
        level: 2,
        id: "in-the-web-app",
        text: "Done in the web app, not by an agent",
      },
      {
        type: "list",
        items: [
          "Connecting a mailbox or another system, and storing passwords or secrets.",
          "Creating API keys and managing members and roles.",
        ],
      },
    ],
    related: [
      { label: "Troubleshooting", slug: "common-issues" },
      { label: "Files and uploads", slug: "files-and-uploads" },
    ],
    faq: [],
    mentions: ["MCP limits", "file size", "credits"],
  },
  {
    slug: "upgrading",
    parentSlug: "troubleshooting",
    title: "Upgrading",
    seoTitle: "Upgrading the Talonic MCP Server to the Latest Version",
    description:
      "Hosted connections always run the latest Talonic MCP server. Local installs update on restart with @latest; pin an exact version when you need repeatable runs.",
    content: [
      {
        type: "paragraph",
        text: "Hosted connections (`https://mcp.talonic.com/mcp`) always run the latest version; there is nothing to do except reconnect if your client caches the tool list.",
      },
      {
        type: "paragraph",
        text: "Local installs with `@talonic/mcp@latest` pick up the newest version the next time the client starts. Quit the client fully (not just the conversation) to restart the server. To pin, use an exact version such as `@talonic/mcp@0.1.100`; `npm view @talonic/mcp version` shows the latest.",
      },
      {
        type: "paragraph",
        text: "New versions add tools and optional parameters. Existing parameters and response fields are not removed or renamed without a dated notice in the [changelog](https://github.com/talonicdev/talonic-mcp/blob/main/CHANGELOG.md).",
      },
    ],
    related: [{ label: "Connect your agent", slug: "install-overview" }],
    faq: [],
    mentions: ["upgrade", "npm", "version"],
  },
]
