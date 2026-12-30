import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it, vi } from "vitest"
import { handleWork } from "../../src/tools/thread-work.js"

const base = "https://api.example"
const source_id = randomUUID(),
  tracking_id = randomUUID(),
  document_id = randomUUID()
const url = base + "/v1/thread/hand-in/r1_" + "T".repeat(43)
const reply = (v: unknown) => new Response(JSON.stringify(v), { status: 200 })
const data = (r: any) => JSON.parse(r.content[0].text)
const run = (tracking: Record<string, unknown>, localFiles = false) =>
  handleWork(
    () => "private-credential",
    base,
    { tracking: { source_id, tracking_id, ...tracking } },
    { localFiles },
  )
const instructions = {
  records: [{ id: 1 }],
  files: [{ field: "proof", path: "/unread/delivery's note.html" }],
}
const pending = { upload_url: url, expires_at: "soon" }
afterEach(() => vi.unstubAllGlobals())

describe("an authorized file for a tracked record", () => {
  it.each([
    {
      field: "Lieferschein",
      record: { Fracht: "G-75", Kilogramm: 700 },
      filename: "Übergabe.csv",
      text: "Fracht,Kilogramm\nG-75,700\n",
    },
    {
      field: "program",
      record: { title: "Winter", indoor: true, guests: null },
      filename: "Programme.html",
      text: "<main><h1>Winter</h1></main>",
    },
  ])(
    "sends $filename on a separate upload and requires its document receipt",
    async ({ field, record, filename, text }) => {
      const dir = await mkdtemp(join(tmpdir(), "mcp-file-"))
      try {
        const path = join(dir, filename)
        await writeFile(path, text)
        const files = [{ field, document_id, name: filename, link: "/documents/" + document_id }]
        const send = vi
          .fn()
          .mockResolvedValueOnce(reply(pending))
          .mockResolvedValueOnce(reply({ handed_in: true, source_id, files }))
        vi.stubGlobal("fetch", send)
        const got = await run({ records: [record], files: [{ path, field }] }, true)
        expect(data(got)).toEqual({ handed_in: true, source_id, files })
        expect(send).toHaveBeenCalledTimes(2)
        const [[route, api], [upload, body]] = send.mock.calls as any
        expect(route).toEqual(
          base + "/v1/agentic-ingest/sources/" + source_id + "/records/files/link",
        )
        expect(JSON.parse(api.body)).toEqual({
          tracking_id,
          record,
          fields: [field],
          filenames: [filename],
        })
        expect(api.body).not.toContain(dir)
        expect(api.headers.Authorization).toEqual("Bearer private-credential")
        expect(upload).toBe(url)
        expect(body.redirect).toBe("error")
        expect(body.headers.Authorization).toBeUndefined()
        expect([...body.body.keys()]).toEqual(["file"])
        expect(await body.body.get("file").text()).toBe(text)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
  )
  it("leaves a hosted request pending and never reads a local path on the host", async () => {
    const send = vi.fn().mockResolvedValueOnce(reply(pending))
    vi.stubGlobal("fetch", send)
    const got = data(await run(instructions))
    expect(got.handed_in).toBe(false)
    expect(got.command).toContain("curl -sS")
    expect(got.command).toContain(url)
    expect(got.command).not.toContain("private-credential")
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![1].body).not.toContain("/unread/")
  })
  it("refuses ambiguous destinations and never treats text, remote links or old requests as permission", async () => {
    const send = vi.fn()
    vi.stubGlobal("fetch", send)
    for (const change of [
      { records: [{ id: 1 }, { id: 2 }] },
      { records: [{ proof: "local" }] },
      { files: [...instructions.files, ...instructions.files] },
      { records: [{ path: instructions.files[0]!.path }] },
    ]) {
      expect((await run({ ...instructions, ...change })).isError).toBe(true)
    }
    expect(send).not.toHaveBeenCalled()
    send
      .mockResolvedValueOnce(
        reply({ ...pending, upload_url: url.replace("api.example", "unknown.example") }),
      )
      .mockResolvedValueOnce(new Response("stopped", { status: 404 }))
    for (const local of [true, false]) expect((await run(instructions, local)).isError).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
  })
  it("blocks old local placeholders and wrong-purpose links without reading a file", async () => {
    const send = vi.fn()
    vi.stubGlobal("fetch", send)
    for (const location of [
      "~/exports/plan.html (local copy)",
      "/private/tmp/report.pdf",
      "C:\\data\\sample.csv",
      "file:///archive.txt",
    ]) {
      expect((await run({ records: [{ id: 1, location }] })).isError).toBe(true)
    }
    expect(send).not.toHaveBeenCalled()
    send.mockResolvedValueOnce(reply({ ...pending, upload_url: url.replace("/r1_", "/") }))
    expect((await run(instructions)).isError).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })
  it("never leaks a local read error or tries to upload a directory", async () => {
    const send = vi.fn().mockResolvedValue(reply(pending))
    vi.stubGlobal("fetch", send)
    for (const path of ["tests", "/nonexistent/private-project/secret-letter.csv"]) {
      const result = await run(
        { records: [{ ref: "unreadable" }], files: [{ path, field: "delivery" }] },
        true,
      )
      expect(result.isError).toBe(true)
      expect(result.content[0]!.text).not.toContain("private-project")
    }
    expect(send).toHaveBeenCalledTimes(2)
  })
  it("never claims a successful handoff for an incomplete receipt", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(reply(pending))
      .mockResolvedValueOnce(reply({ handed_in: true, source_id, files: [] }))
    vi.stubGlobal("fetch", send)
    const result = await run(
      { records: [{ cycle: 0 }], files: [{ field: "guide", path: "package.json" }] },
      true,
    )
    expect(result.isError).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
  })
})
