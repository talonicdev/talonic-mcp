import pkg from "../package.json" with { type: "json" }
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { previewRecipe } from "./preview/server.js"
import tasks from "./preview/registry-guide.json" with { type: "json" }

export const REGISTRY_DOCS = "https://talonic.com/docs/data-registry"
export const GUIDE_HINT = `Task guides: ${REGISTRY_DOCS} (Accept: text/markdown). Offline MCP resource: talonic://docs/registry.`

type ApprovalPair = Pick<ReturnType<typeof previewRecipe>, "left" | "right">

// Keep the default guide immutable. An approval session uses a different join key and compares amounts.
export function guideTasks(pair?: ApprovalPair) {
  if (!pair) return tasks
  return tasks.map((job) => {
    if (job.name === "talonic_reconcile_records") {
      return {
        ...job,
        task: "Compare invoiced and approved amounts by reference",
        guide: REGISTRY_DOCS + "#approvals",
        arguments: pair,
        description:
          "Compare keys and amounts in GBP net. Follow next as offset with the same digest and count the summary once. Cite both row IDs for each difference. Equal totals can hide discrepancies. Payment is unknown.",
      }
    }
    if (job.name === "talonic_build_app_draft") {
      return { ...job, arguments: { ...job.arguments, ...pair } }
    }
    return job
  })
}

const approvalIntro =
  "These examples use the synthetic approval sample. Start with --sample-approvals without TALONIC_API_KEY. Do not send private data."

// Static public examples. Reading this resource never calls the API or inspects a workspace.
export function registryGuideText(hasHistory: boolean, approvalPair?: ApprovalPair): string {
  return [
    "# Talonic data registry for coding agents",
    "Talonic gives agents one data layer over tables, documents, mail and business systems. In a connected workspace, start with `talonic_discover_data` to see real tables, fields and access. Use `talonic_ask` for a cited answer and `talonic_reconcile_records` to compare two tables. To try fictional data without an account, connect to `https://mcp.talonic.com/sample`.",
    `[Get the implementation steps and checks](${pkg.examples.implement.url}) for a local CSV comparison in JavaScript, a Python SQLite example or a fictional MCP lookup. No sign-in is needed for these paths. Use a separately authorized connection for workspace data.`,
    'For a short schema lookup call talonic_discover_data with {"view":"tables","match":"IssueId"}. Omit match to list visible reference tables. Supply table_id from the result to read column names. Pass next as offset with the same digest until next is null. No rows are read.',
    "[Read the task index](" +
      pkg.examples.url +
      ") for synthetic JSON results and checksums without installing anything. The package also exports `@talonic/mcp/tasks.json`. Cite the snapshot, table and record ID together.",
    "Which fields are in a CSV? With permission, run `talonic-mcp --inspect-csv shipments.csv` with the selected file or open `dist/talonic-csv.html` in the installed package. Read `left.columns` for blank counts and repeated records. A column with unique values still needs a meaningful relationship before you join it.",
    "Will a join count rows twice? With permission, run `talonic-mcp --inspect-csv left.csv right.csv` on your own exports. No upload or account. Inspect `inner_join_rows`, `unmatched_left` and `first_multiplied_left` for possible losses and repeated records. Check both sides. Do not infer a relationship from overlap alone.",
    "For a weekly CSV comparison, open `examples/replay-check/weekly.md` in the installed package. The standalone CLI returns that guide and three fictional files under `weekly_csv` in `talonic-mcp --guide --json`. Use a fresh private directory. No sign-in or upload is needed.",
    ...(approvalPair
      ? [approvalIntro]
      : [
          `Why did supplier spend increase? [Compare two synthetic invoices](${pkg.examples.supplierSpend.full.url}) with their CSVs. In a separate session, [try April alone](${pkg.examples.supplierSpend.aprilOnly.url}) and flag missing evidence. Use only the files listed for each task.`,
          "Run `talonic-mcp --guide --json` for six tasks with CLI arguments, result paths and MCP startup flags. Run `npx -y @talonic/mcp@latest --try` for JSON evidence from the five default tasks. No sign-in or MCP client setup. The package uses synthetic data offline after installation.",
          "For an interactive session, read the resource `talonic://docs/registry`. These examples use the default synthetic sample. Omit TALONIC_API_KEY. Start the installed executable with the mcp.args from its JSON guide. Only tasks marked mcp.paginated use next as a cursor. Do not send private data.",
        ]),
    ...(approvalPair
      ? []
      : [
          "## Try a task before connecting",
          "Read [seven worked answers](" +
            pkg.quickstarts.url +
            ") without installing anything. For the menu and public guide links, run `npm view @talonic/mcp quickstarts --json`.",
          'On the offline `--sample` connection, call `talonic_explore` with `{"view":"quickstarts"}` or read `talonic://docs/registry/quickstarts.json`. Use the selected `mcp` object for `tools/call`. The results are synthetic.',
          "Run `talonic-mcp try` to list the offline tasks. Use `talonic-mcp try schema-discovery` to inspect a relationship on synthetic data. Each result includes the next authorized workspace tool and what to verify. No account or API request is needed.",
          Object.values(pkg.guides)
            .flatMap((g) =>
              "try" in g ? ["- `talonic-mcp try " + g.try + "` · " + g.question] : [],
            )
            .join("\n"),
          "## Choose a workspace task",
          "A workspace created at sign-up may need approval. With the existing key, use `talonic_get_access` to check and `talonic_ask_for_access` to request a notice. While waiting, inspect authorized CSV files locally or run `talonic-mcp try` on fictional data. Never send private files to the sample server.",
          "For a separate trial workspace, get explicit permission before `POST https://api.talonic.com/v1/auth/trial`. Store the one-time key privately without printing the response. Continue only if `status` is `created` and `waitlisted` is false. Check `scopes` before use. When trials reach the shared daily limit, the reply says when they resume. Until then, the fictional sample works without a key. Do not retry creation. Ask separately before uploading a file.",
          "Run `npm view @talonic/mcp guides --json` for these guides. Request Markdown with `Accept: text/markdown`. Check the authorized workspace offers the tool before calling it. Calls may cost credits. Keep workspace records out of the samples.",
          Object.values(pkg.guides)
            .map(
              ({ question, url, tool, check }) =>
                "- [" + question + "](" + url + ") `" + tool + "` — " + check,
            )
            .join("\n"),
        ]),
    ...guideTasks(approvalPair)
      .filter((job) => hasHistory || job.name !== "talonic_monitor_mcp")
      .map((job) =>
        [
          "## [" + job.task + "](" + job.guide + ")",
          ...(approvalPair
            ? []
            : ["Run `npx -y @talonic/mcp@latest --try " + job.name + "` for this example alone."]),
          "Tool: `" + job.name + "`",
          "```json",
          JSON.stringify(job.arguments),
          "```",
          job.description,
          "After authorization: " + job.workspace_step,
        ].join("\n"),
      ),
    "## Compare local CSV files without an account",
    "For join cardinality and fanout, open `examples/join-check/README.md`. A self-contained SQL statement checks a fictional shipment ledger. The two example CSVs use different names for the same key. A repeated shipment adds 10 units while dropped records lose 28. The inner join returns 24 of the original 42 units, including a duplicate.",
    "With permission, start with `talonic-mcp --inspect-csv left.csv right.csv`. No header names are needed. Check blanks, repeated values and at most 20 possible joins across up to 64 columns on each side. The output includes headers and record numbers, so keep it private. Exact overlap cannot prove that two columns mean the same thing.",
    "In JavaScript or TypeScript, `import { compareCsv } from '@talonic/mcp/csv'`. Pass two independent UTF-8 byte arrays or Files and the column rules. Inspect `sameBytes`, `report.status` and `report.evidence`. Rerun with `report.recipe` and fresh inputs. Run `node node_modules/@talonic/mcp/examples/replay-check/import.mjs` after installation to see B remain open at records 2 and 1. The module runs locally and makes no network requests.",
    "To manage business records with shared app data, run `node node_modules/@talonic/mcp/examples/replay-check/jobs/shared.mjs` on Node.js 22.13+ with SQLite. Use local database queries to trace J-102 across a reviewed job log, approvals and invoices. Check the expected roster even when all three exports omit a job. This example does not test hosted speed or access.",
    "For three-way matching, inspect [the purchase order skill](https://github.com/talonicdev/talonic-mcp/tree/main/skills/talonic-three-way-match). In a local npm install, run `python3 -I node_modules/@talonic/mcp/skills/talonic-three-way-match/scripts/review.py --example original` with Python 3.10+. Expect exit 2. Repeat with `--example revised` to see why two packs still need review after the price is corrected. Combine split deliveries by order line before calculating the billed amount.",
    "With permission, run `talonic-mcp --compare-csv left.csv leftKey right.csv rightKey` using exact headers. Use two distinct UTF-8 comma-separated files with up to 2,000 data records and 8 MiB each, and 1 MiB per record. Cite one-based data records after the header.",
    'For amounts in the same unit, append `--amount leftAmount rightAmount`. If both exports use formatted values like `"£1,025.25"`, also append `--locale en-GB --currency "£"`. Every amount must carry that symbol. Invalid amounts prevent totals. Verify separate currency columns and period coverage independently.',
    "Save the JSON `recipe` or append `--recipe-only` for settings and baseline fingerprints. Keep it private. Run `talonic-mcp --check-csv rules.json left.csv right.csv` with new exports in the same roles. Reordering alone can change `changed_since_baseline`. Append `--review` for a private text report. Nothing is scheduled.",
    "Exit 0 means the supplied keys and requested amounts agree. For exit 2, inspect JSON `status` without output flags. Investigate `review` for differences, duplicate or missing keys. Withhold a conclusion for `empty` or incomplete coverage. Exit 1, missing output or an unexpected status means stop and discard the result.",
    "## Review differences hidden by equal totals",
    approvalPair
      ? "Run npx -y @talonic/mcp@latest --check-approvals for all rows in one command. Exit 2 means review."
      : "For the separate approval example, run npx -y @talonic/mcp@latest --check-approvals. Two differences require review (exit 2).",
    "## Continue on authorized data",
    "Ask permission first. Connect https://mcp.talonic.com/mcp as talonic-workspace if a workspace server is not already connected. Sign in through the browser. Workspace calls may cost credits.",
    "Check the available tools. For table tasks, call talonic_discover_data and start fresh with the signed-in reader’s actual table IDs and column names. Never carry over sample values or evidence. If the mapping is unclear, ask the person which sources to use.",
    "For an invoice PDF, request available page evidence with talonic_extract and include_provenance. For a total, check talonic_catalog_list and talonic_catalog_rows as the intended reader. Check withheld rows and coverage before using the answer in an internal app. These workspace tools require access and may be unavailable.",
  ].join("\n\n")
}

export function registerRegistryGuide(
  server: McpServer,
  hasHistory: boolean,
  approvalPair?: ApprovalPair,
): void {
  const text = registryGuideText(hasHistory, approvalPair)
  server.registerResource(
    "talonic-registry-guide",
    "talonic://docs/registry",
    {
      title: "Talonic data registry task guides",
      description: "Find guides for the registered data tools and read sample JSON locally.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.toString(), mimeType: "text/markdown", text }] }),
  )
}
