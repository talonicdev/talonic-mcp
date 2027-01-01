/**
 * Talonic MCP server, stdio entry point.
 *
 * Built as a separate executable bundle by tsup, with a shebang banner
 * so it can be invoked directly via `npx @talonic/mcp` or wired into
 * `claude_desktop_config.json`, `mcp.json`, or any other MCP-aware
 * client config.
 *
 * @internal
 */

import { codexQuestions } from "./codex-questions.js"
import { codexReplies } from "./codex-replies.js"
import { readFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { runRecipe, workspaceRegistry } from "./tools/registry-jobs.js"
import { createPreviewServer, previewRecipe, previewRegistry } from "./preview/server.js"
import { checkCsv } from "./local-csv.js"
import { runnableTasks, weeklyCsvExample } from "./sample-tasks.js"
import { registryGuideText } from "./registry-docs.js"
import { quickstarts } from "./preview/menu.js"
import { trialMenu, runTrial } from "./preview/trials.js"
import { tryRegistry } from "./preview/try.js"
import { createServer } from "./server-factory.js"
import { probeGrowthAccess } from "./tools/growth.js"
import { probeContractsAccess } from "./tools/contracts.js"
import { probeApAccess } from "./tools/ap.js"
import { probeMasterRecordsAccess } from "./tools/master-records.js"
import { probeKeyLacksThreadScope, probeThreadAccess } from "./tools/thread.js"
import { probeAgentTurnsAccess } from "./tools/agent-turns.js"
import { probeMyDataAccess } from "./tools/my-data.js"
import { probeSubmissionsAccess } from "./tools/submissions.js"
import { probeDocGenAccess } from "./tools/doc-gen.js"
import { probePartiesAccess } from "./tools/parties.js"
import { probeReviewAccess } from "./tools/review.js"
import { probeCasesAccess } from "./tools/cases.js"
import { probePortfolioAccess } from "./tools/portfolio.js"
import { probeProcessesAccess } from "./tools/processes.js"
import { probeSpecAuthoringAccess } from "./tools/spec-authoring.js"
import { probeIntegrationsAccess } from "./tools/integrations.js"
import { probeAppsToolsetAccess } from "./tools/apps-toolset.js"
import { probeMiningInUse } from "./tools/mining-driver.js"
import {
  probeRecordsAdminAccess,
  probeTeamAdminAccess,
  probeWorkspaceAccess,
} from "./tools/governance.js"
import { probePriceBaselineAccess } from "./tools/price-baseline.js"
import { probeDataProductsAccess } from "./tools/data-products.js"
import { probeDataPoliciesAccess } from "./tools/data-policies.js"
import { probeWorkspaceDataAccess } from "./tools/workspace-data.js"
import { probeSchemaReviewAccess } from "./tools/schema-review.js"
import { probeAppWorkflowGroups } from "./tools/app-workflows.js"
import { probeAgentTaskAdminAccess } from "./tools/agent-tasks.js"
import { probeToolGroups } from "./tools/tool-groups.js"
import { probeOperationsFamilies } from "./tools/workspace-operations.js"
import { SERVER_NAME, VERSION } from "./version.js"

const HELP_TEXT = `talonic-mcp - Talonic MCP server

USAGE
  talonic-mcp --guide                  Read the offline guide
  talonic-mcp --guide --json           List six synthetic tasks and a separate weekly CSV exercise
  talonic-mcp try [task]               Try a task offline, e.g. try schema-discovery. Use try alone for choices.
  talonic-mcp --inspect-csv a.csv [b.csv]  Find blanks, repeated values and possible joins locally without a mapping
  talonic-mcp --try [tool]             Run five default examples or one named tool
  talonic-mcp --check-approvals        Compare invoiced and approved amounts (exit 2 for review)
  talonic-mcp                          Start the server on stdio (default)
  talonic-mcp --compare-csv left.csv leftKey right.csv rightKey [--amount leftAmount rightAmount [--locale de-DE] [--currency EUR]]
  talonic-mcp --check-csv recipe.json left.csv right.csv
                                       Compare local files offline (0 matched, 2 review or empty, 1 error)
  Append --review for plain text or --recipe-only for replay JSON to either CSV command.
  talonic-mcp --check file.json        Rerun a saved table comparison, returning JSON
  talonic-mcp --check-tee-questions    Check live Codex question delivery without sending a question
  talonic-mcp --tee-questions          Allow questions during active Codex turns only (may use credits)
  talonic-mcp --check-tee-replies      Check the listener, Claude Code and each Codex terminal without starting work
  talonic-mcp --tee-replies            Listen for new Tee replies in Codex and Claude Code (may incur costs)
  talonic-mcp --check-claude-replies   Check Tee connectivity using TALONIC_API_KEY
  talonic-mcp --claude-replies         Listen for new Claude Code replies with TALONIC_API_KEY (may incur costs)
  talonic-mcp --check-codex-replies    Check NodeTerm and Talonic connectivity without starting work
  talonic-mcp --codex-replies          Start idle NodeTerm Codex turns for new Slack replies (may incur costs)
  talonic-mcp --sample                 Start the offline MCP sample without a key
  talonic-mcp --sample-approvals       Start the offline MCP approval example
  talonic-mcp --check-sample           Run the built-in synthetic check offline
  talonic-mcp --help                   Show this help message
  talonic-mcp --version                Show version

ENVIRONMENT
  TALONIC_API_KEY    (optional)        Omit for an offline synthetic registry.
                                       Set for workspace tools, then restart.

  TALONIC_BASE_URL   (optional)        Override the API base URL.

OFFLINE SAMPLE FROM AN MCP CLIENT
  Omit TALONIC_API_KEY from the client environment. Add this to claude_desktop_config.json
  and call talonic_explore for a synthetic result with row evidence.
    {
      "mcpServers": {
        "talonic": {
          "command": "npx",
          "args": ["-y", "@talonic/mcp"]
        }
      }
    }

DOCS
  https://github.com/talonicdev/talonic-mcp
`

/**
 * Boot the server against stdio.
 *
 * Returns the exit code so callers can decide how to terminate. The
 * separate entry/exit decoupling keeps this function testable without
 * actually attaching to stdio.
 *
 * @internal
 */
export async function main(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
  out: (line: string) => void = (line) => process.stdout.write(line + "\n"),
  err: (line: string) => void = (line) => process.stderr.write(line + "\n"),
): Promise<number> {
  if (argv.includes("--version") || argv.includes("-v")) {
    out(`${SERVER_NAME} ${VERSION}`)
    return 0
  }

  if (argv.includes("--help") || argv.includes("-h")) {
    out(HELP_TEXT)
    return 0
  }

  if (argv[0] === "--check-tee-questions" || argv[0] === "--tee-questions") {
    if (argv.length !== 1) return 1
    return codexQuestions(argv[0] === "--tee-questions", out, err)
  }
  if (/^--(check-)?(tee|claude)-replies$/.test(argv[0] ?? "")) {
    if (argv.length !== 1) return 1
    const claude = argv[0]!.includes("claude")
    const key = claude ? env.TALONIC_API_KEY : undefined
    if (claude && !key) {
      err("Claude-only checks require TALONIC_API_KEY.")
      return 1
    }
    return codexReplies(!argv[0]!.startsWith("--check-"), out, err, true, key)
  }
  if (argv[0] === "--codex-replies" || argv[0] === "--check-codex-replies") {
    if (argv.length !== 1) return 1
    return codexReplies(argv[0] === "--codex-replies", out, err)
  }
  if (argv[0] === "--inspect-csv" || argv[0] === "--compare-csv" || argv[0] === "--check-csv")
    return checkCsv(argv, out, err)
  if (argv[0] === "--guide") {
    if (argv.length === 1) {
      out(registryGuideText(true))
      return 0
    }
    if (argv.length !== 2 || argv[1] !== "--json") {
      err("Use --guide for Markdown or --guide --json for runnable examples.")
      return 1
    }
    try {
      out(
        JSON.stringify({
          ...runnableTasks(),
          quickstarts: trialMenu,
          quickstart_annotations: quickstarts().annotations,
          weekly_csv: weeklyCsvExample(),
        }),
      )
      return 0
    } catch {
      err("The bundled examples are unavailable. Use --guide for the offline guide.")
      return 1
    }
  }
  if (argv[0] === "try" || (argv[0] === "--try" && trialMenu.some((t) => t.id === argv[1]))) {
    if (argv.length <= 2) {
      try {
        out(JSON.stringify(argv.length === 1 ? quickstarts() : await runTrial(argv[1]!)))
        return 0
      } catch {
        /* Return a short, inert error even for an invalid supplied name. */
      }
    }
    err("Use try alone to list offline tasks, or try followed by one task ID.")
    return 1
  }
  if (argv.includes("--try")) {
    if (argv[0] !== "--try" || argv.length > 2) {
      err("Use --try alone or --try followed by one registry tool name.")
      return 1
    }
    try {
      out(JSON.stringify(await tryRegistry(argv[1])))
      return 0
    } catch {
      err(
        "Offline example unavailable. Run --try alone for all registry tasks. No workspace was queried.",
      )
      return 1
    }
  }
  const apiKey = env["TALONIC_API_KEY"]
  const sample = argv.find((flag) => flag === "--sample" || flag === "--sample-approvals")
  if (sample) {
    if (argv.length !== 1 || apiKey !== undefined) {
      err(`Run ${sample} alone without TALONIC_API_KEY.`)
      return 1
    }
    await createPreviewServer(sample === "--sample-approvals").connect(new StdioServerTransport())
    return 0
  }
  const demo = argv[0] === "--check-sample" || argv[0] === "--check-approvals"
  if (argv[0] === "--check" || demo) {
    if (argv.length !== (demo ? 1 : 2)) {
      err("Use --check file.json or --check-sample or --check-approvals.")
      return 1
    }
    try {
      const data: unknown = demo
        ? previewRecipe(argv[0] === "--check-approvals")
        : JSON.parse(readFileSync(argv[1]!, "utf8"))
      if (!demo && apiKey !== undefined && (!apiKey.trim() || /\s/.test(apiKey))) throw Error()
      const registry =
        demo || apiKey === undefined
          ? previewRegistry(
              typeof data === "object" &&
                data !== null &&
                "scenario" in data &&
                data.scenario === "approvals",
            )
          : workspaceRegistry(() => apiKey, env["TALONIC_BASE_URL"], false, false)
      const result = await runRecipe(registry, data)
      out(JSON.stringify(result))
      return result.status === "matched" ? 0 : 2
    } catch {
      err(
        "Check unavailable. Verify recipe version, sample or workspace mode, credentials, permissions, table readiness and columns. Workspace checks require API support for row_format=nested. No result was produced.",
      )
      return 1
    }
  }
  if (apiKey === undefined) {
    await createPreviewServer().connect(new StdioServerTransport())
    return 0
  }
  if (!apiKey.trim() || /\s/.test(apiKey)) {
    err("Invalid TALONIC_API_KEY. Set a workspace key or remove the variable for offline samples.")
    return 1
  }
  const authProbe: { status?: number } = {}
  const baseUrl = env["TALONIC_BASE_URL"]
  // Ask once with the key before the other access checks: a refused key would only repeat the 401 on each of them.
  const includeThreadTools = await probeThreadAccess(apiKey, baseUrl, authProbe)
  if (authProbe.status === 401) {
    err("Talonic rejected TALONIC_API_KEY. Check the credential and API origin.")
    return 1
  }
  // Talonic-internal growth tools appear only when this key's creator is an
  // active superadmin (probe never throws; customers just skip registration).
  // Cross-tenant Agent-task tools use the same visibility model; payload calls
  // remain OAuth + step-up only on the platform. Contracts tools appear only
  // where the platform serves the Contracts app, AP tools where it serves the AP app,
  // Doc Gen tools where it serves Document Generation, Parties tools where it
  // serves Contract Party Management, Master Records tools where it serves the
  // Master Records app, Price Baseline tools where it serves Price Baseline,
  // review and cases tools where the credential reaches the review queue / cases.
  const [
    includeGrowthTools,
    includeAdminAgentTaskTools,
    includeContractsTools,
    includeApTools,
    includeDocGenTools,
    includePartiesTools,
    includeMasterRecordsTools,
    includeSubmissionsTools,
    includePriceBaselineTools,
    includePortfolioTools,
    includeProcessesTools,
    includeSpecAuthoringTools,
    includeIntegrationsTools,
    includeDataProductTools,
    includeDataPolicyTools,
    includeWorkspaceDataTools,
    includeSchemaReviewTools,
    appsToolsetAnswer,
    miningAnswer,
    toolGroups,
    includeReviewTools,
    includeCasesTools,
    operationsFamilies,
    includeTeamAdminTools,
    includeRecordsAdminTools,
    includeWorkspaceTools,
    includeAgentTurnTools,
    includeMyDataTools,
    appWorkflowGroups,
  ] = await Promise.all([
    probeGrowthAccess(apiKey, baseUrl),
    probeAgentTaskAdminAccess(apiKey, baseUrl),
    probeContractsAccess(apiKey, baseUrl),
    probeApAccess(apiKey, baseUrl),
    probeDocGenAccess(apiKey, baseUrl),
    probePartiesAccess(apiKey, baseUrl),
    probeMasterRecordsAccess(apiKey, baseUrl),
    probeSubmissionsAccess(apiKey, baseUrl),
    probePriceBaselineAccess(apiKey, baseUrl),
    probePortfolioAccess(apiKey, baseUrl),
    probeProcessesAccess(apiKey, baseUrl),
    probeSpecAuthoringAccess(apiKey, baseUrl),
    probeIntegrationsAccess(apiKey, baseUrl),
    probeDataProductsAccess(apiKey, baseUrl),
    probeDataPoliciesAccess(apiKey, baseUrl),
    probeWorkspaceDataAccess(apiKey, baseUrl),
    probeSchemaReviewAccess(apiKey, baseUrl),
    probeAppsToolsetAccess(apiKey, baseUrl),
    probeMiningInUse(apiKey, baseUrl),
    probeToolGroups(apiKey, baseUrl),
    probeReviewAccess(apiKey, baseUrl),
    probeCasesAccess(apiKey, baseUrl),
    probeOperationsFamilies(apiKey, baseUrl),
    probeTeamAdminAccess(apiKey, baseUrl),
    probeRecordsAdminAccess(apiKey, baseUrl),
    probeWorkspaceAccess(apiKey, baseUrl),
    probeAgentTurnsAccess(apiKey, baseUrl),
    probeMyDataAccess(apiKey, baseUrl),
    probeAppWorkflowGroups(apiKey, baseUrl),
  ])
  // Unreachable platform at boot ("unknown") lists nothing; the boot probe has no cache to fall back on.
  const includeAppsToolset = appsToolsetAnswer === true
  const includeMiningDriverTools = miningAnswer === true
  // A key the platform refuses on the thread for its scopes lists one tool that says what to change, not nothing.
  const threadKeyNeedsScope =
    !includeThreadTools && (await probeKeyLacksThreadScope(apiKey, baseUrl)) === true
  const server = createServer({
    apiKey,
    ...(threadKeyNeedsScope
      ? { includeThreadReconnect: true, threadReconnectVia: "key" as const }
      : {}),
    ...(baseUrl ? { baseUrl } : {}),
    includeGrowthTools,
    includeAdminAgentTaskTools,
    includeContractsTools,
    includeApTools,
    includeDocGenTools,
    includePartiesTools,
    includeMasterRecordsTools,
    includeSubmissionsTools,
    includePriceBaselineTools,
    includePortfolioTools,
    includeProcessesTools,
    includeSpecAuthoringTools,
    includeIntegrationsTools,
    includeDataProductTools,
    includeDataPolicyTools,
    includeWorkspaceDataTools,
    includeSchemaReviewTools,
    includeAppsToolset,
    includeMiningDriverTools,
    toolGroups,
    includeReviewTools,
    includeCasesTools,
    operationsFamilies,
    includeTeamAdminTools,
    includeRecordsAdminTools,
    includeWorkspaceTools,
    includeThreadTools,
    recordToolActivity: true,
    includeAgentTurnTools,
    includeMyDataTools,
    appWorkflowGroups,
  })

  const transport = new StdioServerTransport()
  await server.connect(transport)

  // McpServer keeps the process alive while the transport is open. We
  // hand control over to the SDK's lifecycle here; if the transport
  // closes, Node exits naturally.
  return 0
}

/**
 * True when this module is the process entry point.
 *
 * `process.argv[1]` is the path the OS handed to `node` (often a symlink
 * inside `node_modules/.bin/`), while `import.meta.url` reflects the
 * resolved module URL. Comparing them as strings is brittle: when the
 * server is launched via the npm-managed bin symlink (or via `npx`) the
 * two disagree, and the guard incorrectly returns `false`, so `main()`
 * never runs and the server exits silently.
 *
 * Resolving both sides with `realpathSync` makes the comparison robust
 * against symlinks while still preventing auto-run when the module is
 * imported (e.g. from tests).
 *
 * @internal
 */
function isDirectInvocation(): boolean {
  if (!process.argv[1]) return false
  try {
    const argvPath = realpathSync(process.argv[1])
    const metaPath = realpathSync(fileURLToPath(import.meta.url))
    return argvPath === metaPath
  } catch {
    return false
  }
}

if (isDirectInvocation()) {
  main().then((code) => {
    if (code !== 0) process.exitCode = code
  })
}
