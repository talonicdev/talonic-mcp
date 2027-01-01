// ---------------------------------------------------------------------------
// Connect: one page with a section per client. MCP_CLIENTS is exported so the
// website can render the sections as tabs; until it does, each client is an
// h3 under "Choose your client" (anchor = client id). The old per-client URLs
// (claude-desktop, cursor, cline, continue, cowork) render the same client
// data, so nothing is written twice and no URL breaks.
// ---------------------------------------------------------------------------

import type { DocBlock, RawSection } from "../types"
import { link, tool } from "../routes"

const HOSTED_URL = "https://mcp.talonic.com/mcp"

const LOCAL = `{
  "mcpServers": {
    "talonic": {
      "command": "npx",
      "args": ["-y", "@talonic/mcp@latest"],
      "env": { "TALONIC_API_KEY": "tlnc_your_key_here" }
    }
  }
}`

const HOSTED_KEY = `{
  "mcpServers": {
    "talonic": {
      "url": "${HOSTED_URL}",
      "headers": { "Authorization": "Bearer tlnc_your_key_here" }
    }
  }
}`

/** One client's connect instructions. */
export interface McpClient {
  /** Anchor on the connect page; also the old per-client page slug where one exists. */
  id: string
  label: string
  /** Has its own legacy page at this slug. */
  legacySlug?: string
  blocks: DocBlock[]
}

const connectorSteps = (where: string): DocBlock => ({
  type: "list",
  ordered: true,
  items: [
    `${where} and choose **Add custom connector**.`,
    `Enter the URL \`${HOSTED_URL}\`. No headers, no key.`,
    "Choose **Connect**, sign in to Talonic and approve access. If you belong to several workspaces, pick one.",
    "Return to Claude and check the connector status. If you cancelled or timed out, choose **Connect** again. Start a new conversation once connected.",
  ],
})

export const MCP_CLIENTS: McpClient[] = [
  {
    id: "claude",
    label: "Claude.ai and Claude Desktop",
    legacySlug: "claude-desktop",
    blocks: [
      {
        type: "paragraph",
        text: "Add Talonic once as a connector; it then works in Claude.ai and the Claude Desktop app.",
      },
      connectorSteps(
        "Open **Settings → Connectors** in [claude.ai](https://claude.ai/settings/connectors) or Claude Desktop",
      ),
      {
        type: "paragraph",
        text: "To run the server on your own machine instead (so the agent can read local files by path), add the local config to `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\\Claude\\`) and quit and reopen Claude Desktop:",
      },
      { type: "code", language: "json", title: "Local (Claude Desktop)", code: LOCAL },
    ],
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    blocks: [
      {
        type: "list",
        ordered: true,
        items: [
          "In ChatGPT, open **Settings → Apps**.",
          "Choose **Connect** for Talonic if available. If your workspace allows custom apps, you can add https://mcp.talonic.com/mcp with OAuth.",
          "Sign in to Talonic, check the workspace and permissions, then approve. Return to Apps to check the status. If you cancelled, choose **Connect** again.",
          'In a new chat, ask for Talonic by name the first time ("Use Talonic to find my latest invoice").',
        ],
      },
      {
        type: "paragraph",
        text: `ChatGPT lists every tool except the two generic data-query tools; ask questions with ${tool("talonic_ask")} there. Results show as cards in the chat.`,
      },
    ],
  },
  {
    id: "claude-code",
    label: "Claude Code",
    blocks: [
      {
        type: "paragraph",
        text: "With your personal agent: one plugin brings Talonic and your thread into Claude Code. While you are away from the terminal, you can respond to shell, file, notebook and web fetch permission requests in Talonic, Slack or Telegram. Other tools ask locally. For supported requests, the hook sends the tool name, command, path or URL as applicable, working directory and session ID. At the end of a turn, the hook sends the final reply so you can tell Claude what to do next. Type /talonic-agent:away when you leave and /talonic-agent:back when you return.",
      },
      {
        type: "code",
        language: "bash",
        code: "claude plugin install talonic-agent --marketplace talonicdev/talonic-mcp\n# then run /mcp inside Claude Code, choose plugin:talonic-agent:talonic and Authenticate",
      },
      {
        type: "paragraph",
        text: "Review access in the browser, then check Talonic in `/mcp`. If the request expired or you declined, choose Authenticate again. Review hooks separately.",
      },
      { type: "paragraph", text: "For a direct connection without the plugin:" },
      {
        type: "code",
        language: "bash",
        code: `claude mcp add --transport http talonic ${HOSTED_URL}\n# then run /mcp inside Claude Code and choose Authenticate`,
      },
      { type: "paragraph", text: "Local, with an API key:" },
      {
        type: "code",
        language: "bash",
        code: "claude mcp add talonic --env TALONIC_API_KEY=tlnc_your_key_here -- npx -y @talonic/mcp@latest",
      },
    ],
  },
  {
    id: "codex",
    label: "Codex",
    blocks: [
      {
        type: "code",
        language: "bash",
        code: "codex plugin marketplace add talonicdev/talonic-mcp && codex plugin add talonic-agent@talonic-mcp && codex mcp login talonic",
      },
      {
        type: "paragraph",
        text: "Review the Talonic workspace and permissions in your browser. The “Authentication complete” page means the browser returned to Codex. Wait for sign-in confirmation in the terminal. In a new Codex session, open `/mcp` and check that Talonic lists tools. If you cancelled or the page expired before approval, run only `codex mcp login talonic`. If the exchange failed after approval, stop and check the troubleshooting guide.",
      },
      {
        type: "paragraph",
        text: "Upgrading from 0.3.1 or earlier? Run `codex plugin marketplace upgrade talonic-mcp && codex plugin add talonic-agent@talonic-mcp` and start a new session. Automatic activity is now optional.\n\nFor automatic activity, connect first, then run `codex plugin add talonic-activity@talonic-mcp` and review `/hooks` in a new session. Talonic receives your working directory, session ID and activity when you submit a prompt, apply a patch or finish a turn. Prompt text and patch contents are excluded from those events. The Stop hook sends the final reply so you can choose what happens next. For shell approvals Talonic receives the command and checks your standing rules. Other approvals stay in Codex. While away, you can answer in Talonic, Slack or Telegram. Codex waits up to 40 seconds for your answer. If you miss it, permissions return to the terminal and finished turns can stop. When you send a follow-up, Codex may show “Blocked by hook” as it resumes with your reply. If sign-in expires, reconnect or run `codex plugin remove talonic-activity@talonic-mcp` to stop these calls.",
      },
    ],
  },
  {
    id: "copilot-cli",
    label: "GitHub Copilot CLI",
    blocks: [
      {
        type: "code",
        language: "bash",
        code: "copilot plugin marketplace add talonicdev/talonic-mcp && copilot plugin install talonic-agent@talonic-mcp",
      },
      {
        type: "paragraph",
        text: "If the marketplace is already registered, run just the install command. Choose Talonic in `/mcp`, review access in your browser and check the result in Copilot. To retry, sign in again from `/mcp`.",
      },
    ],
  },
  {
    id: "vscode",
    label: "VS Code",
    blocks: [
      {
        type: "list",
        ordered: true,
        items: [
          "Open the Command Palette, run `MCP: Add Server` and choose HTTP.",
          `Enter \`${HOSTED_URL}\` and name the server Talonic.`,
          "Sign in and review access. Return to VS Code and check Talonic under `MCP: List Servers`. If you cancelled, start the server again to retry.",
        ],
      },
    ],
  },
  {
    id: "cursor",
    label: "Cursor",
    legacySlug: "cursor",
    blocks: [
      {
        type: "paragraph",
        text: "Open **Cursor Settings → MCP → Add new MCP server**, or edit `~/.cursor/mcp.json`. Use the local config to let the agent read files in your project by path:",
      },
      { type: "code", language: "json", title: "Local", code: LOCAL },
      { type: "code", language: "json", title: "Hosted, with an API key", code: HOSTED_KEY },
      {
        type: "paragraph",
        text: "Save and reload the window. The `talonic` entry turns green and lists its tools.",
      },
    ],
  },
  {
    id: "cline",
    label: "Cline",
    legacySlug: "cline",
    blocks: [
      {
        type: "paragraph",
        text: "In VS Code, open the Cline panel → **MCP Servers → Configure** and add one of these, then restart the panel:",
      },
      { type: "code", language: "json", title: "Local", code: LOCAL },
      { type: "code", language: "json", title: "Hosted, with an API key", code: HOSTED_KEY },
      {
        type: "paragraph",
        text: "Cline can auto-approve tools. Approving the read-only ones (search, look-ups, listings) lets it explore without asking; keep writes on manual approval.",
      },
    ],
  },
  {
    id: "continue",
    label: "Continue",
    legacySlug: "continue",
    blocks: [
      {
        type: "paragraph",
        text: "Edit `~/.continue/config.json` (shared by VS Code and JetBrains) and add an entry to `mcpServers`, then reload the IDE window:",
      },
      {
        type: "code",
        language: "json",
        title: "Local",
        code: `{
  "name": "talonic",
  "command": "npx",
  "args": ["-y", "@talonic/mcp@latest"],
  "env": { "TALONIC_API_KEY": "tlnc_your_key_here" }
}`,
      },
      {
        type: "code",
        language: "json",
        title: "Hosted, with an API key",
        code: `{
  "name": "talonic",
  "url": "${HOSTED_URL}",
  "headers": { "Authorization": "Bearer tlnc_your_key_here" }
}`,
      },
    ],
  },
  {
    id: "cowork",
    label: "Cowork",
    legacySlug: "cowork",
    blocks: [
      {
        type: "paragraph",
        text: "Open **Settings → MCP Servers → Add**, paste one of these and restart Cowork:",
      },
      { type: "code", language: "json", title: "Local", code: LOCAL },
      { type: "code", language: "json", title: "Hosted, with an API key", code: HOSTED_KEY },
      {
        type: "paragraph",
        text: "Cowork shows your saved schemas under resources (`talonic://schemas`), so you can pick one before extracting.",
      },
    ],
  },
]

const verify: DocBlock[] = [
  { type: "heading", level: 2, id: "check", text: "Check it works" },
  {
    type: "paragraph",
    text: `In a workspace session with schema access, ask “List my Talonic schemas.” It calls ${tool("talonic_list_schemas")}, which is free and changes nothing. A list (or an empty list in a new workspace) means you are connected. If authentication fails, sign in again or check the configured key and restart the client. A permissions error may reflect your workspace role. See ${link("common-issues", "Troubleshooting")}.`,
  },
  {
    type: "heading",
    level: 2,
    id: "track-across-sessions",
    text: "Keep track of a topic across sessions",
  },
  {
    type: "paragraph",
    text: "Tell your personal agent in Talonic what you want to remember. Try “Keep track of books people recommend across my sessions, including who recommended each one and why.” Talonic creates a private source. You can ask questions about the records, search them or use them in an app.",
  },
  {
    type: "paragraph",
    text: "Connected assistants receive the topic and field names on their next prompt when session tracking is on and they have access to read sources and add records. In Codex, enable Talonic Activity for automatic prompts. The assistant contributes relevant facts it can verify. Past sessions are not scanned. Ask “Stop tracking book recommendations” to end collection and keep the records.",
  },
  {
    type: "paragraph",
    text: "With automatic alerts enabled, a message you type starts two quiet minutes across your sessions in this workspace. Afterward, new requests can reach you immediately. Away sends alerts right away and ends when you type in a session. Send “Pin Away for 2 hours” to keep it on for a set time, or “End Away” to return sooner. A session that stays idle can still leave a card after the quiet window.",
  },
  {
    type: "paragraph",
    text: "Choose an option or reply to a card. Check the original card for the result. If your assistant is still waiting, your answer can continue the turn. If the card says the session has stopped, your choice waits up to a day for your next message in that session. It cannot launch a closed terminal.",
  },
  {
    type: "heading",
    level: 3,
    id: "tee-questions",
    text: "Ask a running Codex session a question",
  },
  {
    type: "paragraph",
    text: "On a Mac, open your Codex terminal on the local Codex daemon. Sign in to hosted Talonic and turn on session tracking. Install Talonic Activity 0.2.3 or later. Open a fresh session and review the prompt hook in /hooks. The hook sends the session and turn IDs to the connector so a question from Tee stays in the same turn. It omits your prompt text. Check the connection from another terminal. This check sends no questions.",
  },
  {
    type: "code",
    language: "bash",
    title: "Check live questions",
    code: "npx -y @talonic/mcp@latest --check-tee-questions",
  },
  {
    type: "code",
    language: "bash",
    title: "Listen for new questions until you press Control-C",
    code: "npx -y @talonic/mcp@latest --tee-questions",
  },
  {
    type: "paragraph",
    text: "Ask Tee to check with a specific session, for example “Ask my running Codex session for the billing dashboard who owns that project.” Tee can ask one of your own sessions for a fact it already knows. The session sees a notice during its current turn and can reply once or decline. This may use model credits. An idle session stays idle.",
  },
  {
    type: "paragraph",
    text: "Tee waits up to 15 seconds for pickup and up to 75 seconds in total for a short answer. If Tee cannot confirm an answer, check that the same turn is still running and the listener is connected. A question grants no permission to open files, execute commands or change a project.",
  },
  {
    type: "heading",
    level: 3,
    id: "tee-replies",
    text: "Keep work moving with Tee",
  },
  {
    type: "paragraph",
    text: "When you step away, Tee can bring the outcome of a session to Talonic, Slack, Telegram or Teams. Each session message starts with one emoji for the task, followed by the session and a short update. The emoji helps you recognize the work and never grants approval. Pick the next action or reply in your own words. You can ask for an issue to be resolved while keeping a separate decision on hold. A queued reply waits for that session to collect it.",
  },
  {
    type: "paragraph",
    text: "When several sessions finish within ten seconds, Tee groups up to eight updates in one notice. Pick a numbered action, or start a reply with the session number, for example “#2 Compare the two options”. Questions and permission requests stay separate. Choose “Keep going until you need me” for the current goal only. You can cancel queued work before pickup. Once it starts, use the session’s stop control. New costs, external actions, changes of scope and permissions still require your attention.",
  },
  {
    type: "paragraph",
    text: "On macOS, sign in to hosted Talonic in a Codex terminal connected to the local Codex daemon. Enable Talonic Activity and turn on automatic alerts or Away mode. The check below reads connectivity without starting work. The listener lets new replies to stopped sessions start turns while it runs, including outside NodeTerm. Each turn can use credits. Stop with Control-C.",
  },
  {
    type: "code",
    language: "bash",
    title: "Check the connection",
    code: "npx -y @talonic/mcp@latest --check-tee-replies",
  },
  {
    type: "code",
    language: "bash",
    title: "Listen for new personal replies",
    code: "npx -y @talonic/mcp@latest --tee-replies",
  },
  {
    type: "paragraph",
    text: "The listener can pick up a reply as soon as Tee saves it. It checks again if a notification is missed. In Codex, look for your actual instruction under “Via Tee” in the original conversation. Tee starts a turn only when it can collect your reply for that idle session. “Codex started working” means Codex accepted the turn. If the start is unconfirmed, check the original session before trying again. To update an older listener, stop it with Control-C and run the listen command again. Earlier replies are never replayed automatically.",
  },
  {
    type: "paragraph",
    text: "For Claude Code, update the Talonic Agent plugin to 0.4.5 or later, reload it and sign in to the same workspace. Use a Claude Code version with background hook wake-ups and install Node.js. Start the listener before the session stops. Keep the session open. The hook waits for up to 59 minutes and stops listening when you type a new prompt. Claude checks for your instruction through its own Talonic connection.",
  },
  {
    type: "paragraph",
    text: "For Claude Code alone on macOS, set TALONIC_API_KEY in your terminal for the same personal workspace with thread read access. Use --check-claude-replies to verify access and --claude-replies to listen instead. Without a listener, replies can still reach a waiting hook or the next prompt. Review progress in the original session. Permission rules stay in force.",
  },
  {
    type: "heading",
    level: 3,
    id: "codex-replies",
    text: "Continue an idle Codex session from Slack",
  },
  {
    type: "paragraph",
    text: "On macOS, open Codex in NodeTerm with Talonic Activity enabled and sign in to the hosted Talonic connection. Turn on automatic alerts or Away mode. Run the first command in Terminal to check the connection. Run the second only if you want new Slack replies to start work on this Mac. Each turn can use credits. Stop with Control-C.",
  },
  {
    type: "code",
    language: "bash",
    title: "Check without starting work",
    code: "npx -y @talonic/mcp --check-codex-replies",
  },
  {
    type: "code",
    language: "bash",
    title: "Opt in while this command runs",
    code: "npx -y @talonic/mcp --codex-replies",
  },
  {
    type: "paragraph",
    text: "While the command runs, a new reply on a stopped session’s card can start a turn in that exact open, idle session. The usual permission settings apply. Closed, busy and ambiguous sessions are skipped. A queued receipt means the reply still needs a prompt. Check the session for the outcome. Button choices stay on the card and typed messages stay in your conversation.",
  },
  {
    type: "paragraph",
    text: "Review long commands in your Talonic thread before deciding. To allow a specific action in future, choose Always allow on an eligible card. For all future session permissions in this workspace, tell your personal agent “Accept all requests for permissions automatically” and confirm on the card within five minutes. This includes scripts and destructive commands. Questions still require an answer. Say “Automatic approval status” to check or “Stop automatic approvals” to turn it off. Individual rules remain in effect.",
  },
]

const choosing: DocBlock[] = [
  { type: "heading", level: 2, id: "hosted-or-local", text: "Hosted or local" },
  {
    type: "list",
    items: [
      `**Hosted** (\`${HOSTED_URL}\`): nothing to install, always the latest version, and you sign in with your Talonic account (OAuth). Files reach Talonic by URL, by document id or through an ${link("files-and-uploads", "upload link")}.`,
      `**Local** (\`npx -y @talonic/mcp@latest\`, Node.js 18 or later): uses a synthetic sample until you set an ${link("get-api-key", "API key")}. The agent can pass files on your machine by path. Pin an exact version (for example \`@talonic/mcp@0.1.100\`) for repeatable setups.`,
    ],
  },
  {
    type: "paragraph",
    text: "Before approving, check the destination, workspace and permissions. Access depends on your role and the grant. The assistant handles the final page. If you decline or time out, start a fresh connection there. Keep the browser address private.",
  },
]

/** Search-result copy for the old per-client pages. */
const LEGACY_META: Record<string, { seoTitle: string; description: string }> = {
  "claude-desktop": {
    seoTitle: "Connect Claude.ai and Claude Desktop to Talonic MCP",
    description:
      "Add Talonic to Claude.ai and Claude Desktop as a connector with your Talonic sign-in, or run it locally with npx and an API key, then check that it works.",
  },
  cursor: {
    seoTitle: "Connect Cursor to the Talonic MCP Server — Talonic Docs",
    description:
      "Add Talonic to Cursor in mcp.json: run it locally with npx and an API key so the agent can read project files, or use the hosted server, then check it works.",
  },
  cline: {
    seoTitle: "Connect Cline in VS Code to the Talonic MCP Server — Talonic",
    description:
      "Add Talonic to Cline in VS Code: run it locally with npx and an API key or use the hosted server, auto-approve the read-only tools, then check it works.",
  },
  continue: {
    seoTitle: "Connect Continue to the Talonic MCP Server — Talonic Docs",
    description:
      "Add Talonic to Continue in VS Code or JetBrains through config.json: run it locally with npx and an API key or use the hosted server, then check it works.",
  },
  cowork: {
    seoTitle: "Connect Cowork to the Talonic MCP Server — Talonic Docs",
    description:
      "Add Talonic to Cowork under Settings, MCP Servers: run it locally with npx and an API key or use the hosted server, browse saved schemas, then check it works.",
  },
}

export const sections: RawSection[] = [
  {
    slug: "install-overview",
    parentSlug: "install",
    title: "Connect your agent",
    seoTitle: "Connect Claude, ChatGPT or Cursor to Talonic MCP — Talonic",
    description:
      "Connect Talonic to Claude.ai, Claude Desktop, Claude Code, ChatGPT, Cursor, Cline, Continue or Cowork: hosted with sign-in, or local with npx and an API key.",
    content: [
      {
        type: "paragraph",
        text: "Connect Talonic to your AI client and your agent can work with your workspace. Pick your client below; most take under two minutes.",
      },
      ...choosing,
      { type: "heading", level: 2, id: "clients", text: "Choose your client" },
      ...MCP_CLIENTS.flatMap((c): DocBlock[] => [
        { type: "heading", level: 3, id: c.id, text: c.label },
        ...c.blocks,
      ]),
      {
        type: "heading",
        level: 3,
        id: "other-clients",
        text: "Any other MCP client",
      },
      {
        type: "paragraph",
        text: `Point a client that supports remote servers at \`${HOSTED_URL}\` (it will start a Talonic sign-in, or send \`Authorization: Bearer tlnc_…\`), or have it start \`npx -y @talonic/mcp@latest\` with \`TALONIC_API_KEY\` set. ${link("env-variables", "Configuration")} lists every setting.`,
      },
      ...verify,
    ],
    related: [
      { label: "Get an API key", slug: "get-api-key" },
      { label: "Configuration", slug: "env-variables" },
      { label: "Tools by task", slug: "tools-by-task" },
      { label: "Troubleshooting", slug: "common-issues" },
    ],
    faq: [
      {
        question: "Should I use the hosted server or the local one?",
        answer:
          "Use hosted for Claude.ai, ChatGPT and Claude Code: you sign in and there is nothing to install. Use local in desktop and IDE clients when you want the agent to pass files from your machine by path.",
      },
      {
        question: "Do the hosted and local servers offer the same tools?",
        answer:
          "Tools depend on your permissions and client. A local install can read files by path. Hosted sessions use a URL, a document id or an upload link.",
      },
      {
        question: "How do I disconnect?",
        answer:
          "Remove the connector in your client, or revoke the API key under Settings → API Keys in the Talonic web app.",
      },
    ],
    mentions: [
      "Claude.ai",
      "Claude Desktop",
      "Claude Code",
      "ChatGPT",
      "Cursor",
      "Cline",
      "Continue",
      "Cowork",
      "MCP install",
    ],
  },
  ...MCP_CLIENTS.filter((c) => c.legacySlug).map(
    (c): RawSection => ({
      slug: c.legacySlug!,
      parentSlug: "install",
      title: `Connect ${c.label}`,
      seoTitle: LEGACY_META[c.legacySlug!]!.seoTitle,
      description: LEGACY_META[c.legacySlug!]!.description,
      content: [
        {
          type: "paragraph",
          text: `Connect ${c.label} to Talonic. All clients are on one page now: ${link("install-overview", "Connect your agent")}.`,
        },
        ...c.blocks,
        ...verify,
      ],
      related: [
        { label: "Connect your agent", slug: "install-overview" },
        { label: "Troubleshooting", slug: "common-issues" },
      ],
      faq: [],
      mentions: [c.label, "MCP"],
    }),
  ),
]
