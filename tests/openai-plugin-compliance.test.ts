import { describe, expect, it } from "vitest"
import {
  buildServerInstructions,
  createServer,
  INSTRUCTIONS_KEPT_BY_EVERY_CLIENT,
  WORK_STATUS_INSTRUCTIONS,
} from "../src/server-factory"
import { isOpenAiClient } from "../src/http-server"

// OpenAI's plugin review (developers.openai.com/plugins/plugin-guidelines)
// held the 2026-10-07 scan on: the server instructions, the generic
// list/invoke executor, and two under-annotated irreversible writes.

describe("isOpenAiClient", () => {
  it.each([
    ["openai-mcp/1.0.0", true],
    ["ChatGPT-User/1.0", true],
    ["Mozilla/5.0 (compatible; OpenAI-Plugins-Scanner)", true],
    ["claude-ai/1.0", false],
    ["", false],
    [undefined, false],
  ])("%s -> %s", (ua, expected) => {
    expect(isOpenAiClient(ua)).toBe(expected)
  })
})

describe("generic executor visibility", () => {
  const names = (opts: Parameters<typeof createServer>[0]) =>
    Object.keys((createServer(opts) as any)._registeredTools)

  it("is listed by default", () => {
    const tools = names({ apiKey: "tlnc_test" })
    expect(tools).toContain("talonic_list_agent_tools")
    expect(tools).toContain("talonic_invoke_agent_tool")
  })

  it("is omitted with includeGenericExecutor:false, find_data stays", () => {
    const tools = names({ apiKey: "tlnc_test", includeGenericExecutor: false })
    expect(tools).not.toContain("talonic_list_agent_tools")
    expect(tools).not.toContain("talonic_invoke_agent_tool")
    expect(tools).toContain("talonic_find_data")
  })
})

describe("server instructions", () => {
  const withExec = buildServerInstructions({ includeGenericExecutor: true })
  const withoutExec = buildServerInstructions({ includeGenericExecutor: false })
  const withThread = buildServerInstructions({
    includeGenericExecutor: false,
    includeThreadTools: true,
  })

  it.each([
    /you are mistaken/i,
    /invoke it anyway/i,
    /never tell the user/i,
    /free tier/i,
    /cheap/i,
    /\bANY document\b/,
    /more reliable than/i,
    /prefer (it|using)/i,
  ])("contain no steering or pricing language: %s", (re) => {
    expect(withExec).not.toMatch(re)
    expect(withThread).not.toMatch(re)
  })

  it("only ask for work status when the thread tools are registered", () => {
    expect(withThread).toContain("talonic_thread_work_session")
    expect(withThread).toContain("talonic_thread_work once")
    expect(withThread).toContain("skip talonic_thread_work_session")
    expect(withThread).toContain("private: true")
    expect(withThread).toContain("same project")
    expect(withThread).toContain(
      "When shared work begins, call talonic_thread_work once with state active",
    )
    expect(withThread).toContain("noted: true")
    expect(withExec).not.toContain("talonic_thread_work")
    expect(withoutExec).not.toContain("talonic_thread_work")
  })

  it("give the work status rule where every client still reads it", () => {
    // Every optional block on: the longest text a client can be sent.
    const fullest = buildServerInstructions({
      includeGenericExecutor: true,
      includeAgentTaskTools: true,
      includeDecisionTaskTools: true,
      includeAppsToolset: true,
      includeMiningDriverTools: true,
      includeThreadTools: true,
    })
    const rule = WORK_STATUS_INSTRUCTIONS.join(" ")
    const at = fullest.indexOf(rule)
    expect(at).toBeGreaterThan(-1)
    expect(at + rule.length).toBeLessThanOrEqual(INSTRUCTIONS_KEPT_BY_EVERY_CLIENT)
    expect(at).toBeLessThan(fullest.indexOf("Which tool for which question:"))
  })

  it("only mention the executor when it is registered", () => {
    expect(withExec).toContain("talonic_invoke_agent_tool")
    expect(withoutExec).not.toContain("talonic_invoke_agent_tool")
    expect(withoutExec).not.toContain("talonic_list_agent_tools")
  })
})

describe("irreversible writes are annotated destructive", () => {
  const tools = (
    createServer({
      apiKey: "tlnc_test",
      includeContractsTools: true,
      includeDocGenTools: true,
      includePartiesTools: true,
    }) as any
  )._registeredTools

  it.each([
    "talonic_fail_decision_task",
    "talonic_contracts_set_term",
    "talonic_doc_gen_delete_template",
    "talonic_doc_gen_rules",
    "talonic_doc_gen_update_template",
    "talonic_doc_gen_profile",
    "talonic_parties_party",
    "talonic_parties_set_role",
    "talonic_parties_merge",
    "talonic_parties_members",
    "talonic_parties_group_companies",
  ])("%s", (name) => {
    expect(tools[name]?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    })
  })
})
