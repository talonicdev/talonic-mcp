import { describe, expect, it } from "vitest"
import { createServer } from "../../src/server-factory"

// Apps SDK submission rules require accurate tool-hint annotations.
// readOnlyHint must be true for pure fetch/lookup tools. Every tool declares
// destructiveHint and openWorldHint explicitly so review clients never need to
// infer side effects from omitted fields.
const READ_ONLY_TOOLS = [
  "talonic_search",
  "talonic_filter",
  "talonic_get_document",
  "talonic_list_schemas",
  "talonic_get_balance",
  "talonic_get_pricing",
  "talonic_get_usage",
  "talonic_list_fields",
  "talonic_get_field",
  "talonic_field_values",
  "talonic_find_data",
  "talonic_list_agent_tools",
  "talonic_invoke_agent_tool",
  "talonic_list_agent_tasks",
  "talonic_get_agent_task",
  "talonic_list_specs",
  "talonic_get_spec",
  "talonic_get_run",
  "talonic_get_run_results",
  "talonic_get_answer",
  "talonic_list_decision_tasks",
  "talonic_read_decision_package",
]

// Write-capable tools: readOnlyHint=false. None destroy data, so
// destructiveHint=false.
//   - talonic_extract / talonic_save_schema: obvious writes.
//   - talonic_to_markdown: NOT read-only. When given a file (file_url /
//     file_data / file_path) rather than an existing document_id, it ingests
//     the document via extract first (see to-markdown.ts handler), which
//     uploads a workspace document and consumes credits. Only the
//     document_id path is side-effect-free, so the conservative annotation
//     is readOnlyHint=false.
//   - talonic_request_upload: pre-allocates a document upload session, so it
//     is write-capable even before the user drops the file in the browser.
//   - talonic_get_access records receipt of a requested notice on the first open check.
const WRITE_TOOLS = [
  "talonic_get_access",
  "talonic_save_schema",
  "talonic_extract",
  "talonic_to_markdown",
  "talonic_request_upload",
  "talonic_claim_agent_task",
  "talonic_heartbeat_agent_task",
  "talonic_submit_agent_task",
  "talonic_run_spec",
  "talonic_ask",
  "talonic_claim_decision_task",
  "talonic_heartbeat_decision_task",
  "talonic_submit_decision_task",
  "talonic_release_decision_task",
]

// Irreversible writes: destructiveHint=true per OpenAI's annotation rules.
//   - talonic_fail_decision_task ends the task for good and can apply the
//     app's fail-the-run fallback.
//   - talonic_ask_for_access can overwrite or remove the current callback address.
const DESTRUCTIVE_TOOLS = ["talonic_fail_decision_task", "talonic_ask_for_access"]

const ALL_TOOLS = [...READ_ONLY_TOOLS, ...WRITE_TOOLS, ...DESTRUCTIVE_TOOLS]
const NON_DESTRUCTIVE_TOOLS = [...READ_ONLY_TOOLS, ...WRITE_TOOLS]
// talonic_extract and talonic_to_markdown fetch public file URLs (file_url
// input); talonic_run_spec fetches public file URLs (file_urls input, the
// remote-ingest path of the two run backends).
// An access notice can also go to a public HTTPS destination.
const OPEN_WORLD_TOOLS = [
  "talonic_ask_for_access",
  "talonic_extract",
  "talonic_to_markdown",
  "talonic_run_spec",
]
const WORKSPACE_ONLY_TOOLS = ALL_TOOLS.filter((name) => !OPEN_WORLD_TOOLS.includes(name))

describe("tool annotations conform to Apps SDK guidelines", () => {
  it.each(READ_ONLY_TOOLS)("%s is annotated readOnlyHint=true", (name) => {
    const server = createServer({ apiKey: "tlnc_test" })
    const tool = (server as any)._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(tool.annotations?.readOnlyHint).toBe(true)
  })

  it.each(NON_DESTRUCTIVE_TOOLS)("%s is explicitly non-destructive", (name) => {
    const server = createServer({ apiKey: "tlnc_test" })
    const tool = (server as any)._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(tool.annotations?.destructiveHint).toBe(false)
  })

  it.each(OPEN_WORLD_TOOLS)("%s is open-world because it can fetch public URLs", (name) => {
    const server = createServer({ apiKey: "tlnc_test" })
    const tool = (server as any)._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(tool.annotations?.openWorldHint).toBe(true)
  })

  it.each(WORKSPACE_ONLY_TOOLS)("%s is not open-world", (name) => {
    const server = createServer({ apiKey: "tlnc_test" })
    const tool = (server as any)._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(tool.annotations?.openWorldHint).toBe(false)
  })

  it.each(WRITE_TOOLS)("%s is annotated readOnlyHint=false, destructiveHint=false", (name) => {
    const server = createServer({ apiKey: "tlnc_test" })
    const tool = (server as any)._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(tool.annotations?.readOnlyHint).toBe(false)
    expect(tool.annotations?.destructiveHint).toBe(false)
  })

  it.each(DESTRUCTIVE_TOOLS)("%s is annotated readOnlyHint=false, destructiveHint=true", (name) => {
    const server = createServer({ apiKey: "tlnc_test" })
    const tool = (server as any)._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(tool.annotations?.readOnlyHint).toBe(false)
    expect(tool.annotations?.destructiveHint).toBe(true)
  })
})

describe("directory listing: every public tool carries annotations.title", () => {
  // Anthropic's submission portal reads annotations.title (not the top-level
  // title) as the human-readable name and flags tools without it.
  it.each(ALL_TOOLS)("%s has a non-empty annotations.title", (name) => {
    const server = createServer({ apiKey: "tlnc_test" }) as any
    const tool = server._registeredTools[name]
    expect(tool, `${name} not registered`).toBeDefined()
    expect(typeof tool.annotations?.title).toBe("string")
    expect(tool.annotations.title.trim().length).toBeGreaterThan(0)
  })
})

describe("conditional admin Agent-task annotations", () => {
  const server = createServer({
    apiKey: "tlnc_test",
    includeAdminAgentTaskTools: true,
  }) as any

  it.each(["talonic_admin_list_agent_tasks", "talonic_admin_get_agent_task"])(
    "%s is read-only",
    (name) => {
      expect(server._registeredTools[name]?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      })
    },
  )

  it.each([
    "talonic_admin_claim_agent_task",
    "talonic_admin_heartbeat_agent_task",
    "talonic_admin_submit_agent_task",
  ])("%s is mutating but non-destructive", (name) => {
    expect(server._registeredTools[name]?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    })
  })
})

describe("Apps SDK invocation status strings", () => {
  it.each(ALL_TOOLS)("%s declares invoking/invoked text ≤ 64 chars", (name) => {
    const server = createServer({ apiKey: "tlnc_test" }) as any
    const meta = server._registeredTools[name]?._meta ?? {}
    for (const k of ["openai/toolInvocation/invoking", "openai/toolInvocation/invoked"]) {
      expect(typeof meta[k], `${name} ${k}`).toBe("string")
      expect(meta[k].length, `${name} ${k}`).toBeGreaterThan(0)
      expect(meta[k].length, `${name} ${k}`).toBeLessThanOrEqual(64)
    }
  })
})
