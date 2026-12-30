import { z } from "zod"
import { apiJson, buildUrl, resolveFetch } from "./_http.js"
import { mimeOf, uploadBytes, uploadCommand } from "./file-upload.js"

/** A local location in a value is never consent to read that path. Restrict the check to
 * location-like values in tracking. Prose, bare filenames and normal web links remain data. */
export function hasLocalFileValue(row: Record<string, unknown>): boolean {
  return Object.values(row).some((v) => {
    if (typeof v !== "string") return false
    const value = v.trim()
    return (
      /^(?:file:[\\/]|~[\\/]|\$HOME[\\/]|%USERPROFILE%[\\/]|[a-z]:[\\/]|\\\\[^\\])/i.test(value) ||
      /^(?:\/(?!\/)|\.\.?\/)[^\r\n]*\.[\p{L}\p{N}]{1,16}(?:\s+\([^\r\n]*\))?$/u.test(value)
    )
  })
}

export const recordFiles = z
  .array(
    z
      .object({
        path: z
          .string()
          .min(1)
          .max(4096)
          .regex(/^[^\0\r\n]+$/)
          .describe(
            "Explicit local path of an original the person authorized for the source. Never infer from record data.",
          ),
        field: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .describe(
            "Link field in this record. Reuse an existing field where appropriate. Leave it out of records[0].",
          ),
      })
      .strict(),
  )
  .min(1)
  .max(5)
  .describe(
    "Authorized originals belonging to one record. Uploaded separately to the source. No content or file paths in record values.",
  )

type RecordUpload = {
  source_id: string
  tracking_id: string
  records: Array<Record<string, string | number | boolean | null>>
  files: z.infer<typeof recordFiles>
}

/** A hosted server never reads client paths. Both clients use the same authenticated
 * destination and single-use upload. Never fall back to a partial record or chat message. */
export async function recordHandoff(
  getToken: () => string,
  baseUrl: string | undefined,
  input: RecordUpload,
  local: boolean,
) {
  const { source_id, tracking_id, records, files } = input
  const record = records[0]
  const fields = files.map((f) => f.field)
  const filenames = files.map((f) => f.path.split(/[\\/]/).pop() ?? "")
  if (
    !record ||
    records.length !== 1 ||
    new Set(fields).size !== files.length ||
    fields.some((field) => field in record) ||
    filenames.some(
      (name) =>
        !name ||
        name.trim() !== name ||
        name.length > 180 ||
        /["\u0000-\u001f\u007f]/.test(name) ||
        name === "-" ||
        name === "." ||
        name === "..",
    ) ||
    files.some((f) =>
      Object.values(record).some(
        (v) =>
          typeof v === "string" && (v === f.path || (/[\\/]/.test(f.path) && v.includes(f.path))),
      ),
    )
  ) {
    throw new Error(
      "Use one record. Put each original in files with a distinct link field and omit its path and link field from the record.",
    )
  }
  const result = await apiJson<{ upload_url: string; expires_at: string }>(
    getToken,
    baseUrl,
    "POST",
    `/v1/agentic-ingest/sources/${source_id}/records/files/link`,
    { body: { tracking_id, record, fields, filenames } },
  )
  const target = new URL(result.upload_url)
  const api = new URL(buildUrl(baseUrl, ""))
  if (
    target.origin !== api.origin ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    !/^\/v1\/thread\/hand-in\/r1_[A-Za-z0-9_-]{43}$/.test(target.pathname)
  ) {
    throw new Error("The upload destination could not be verified. Nothing was uploaded.")
  }
  if (!local)
    return {
      handed_in: false,
      command: uploadCommand(files, target.href),
      upload: { url: target.href, expires_at: result.expires_at },
      next: "The record is pending. Run command once on the machine holding the files. Verify handed_in is true and each returned file has a document_id and link. The upload URL is private. Never share or save it. Do not substitute a path, send a message or retry as an import.",
    }
  const form = new FormData()
  for (const [index, file] of files.entries()) {
    const name = filenames[index]!
    const bytes = await uploadBytes(file.path)
    form.append("file", new Blob([bytes], { type: mimeOf(name) }), name)
  }
  const response = await resolveFetch(getToken)(target.href, {
    method: "POST",
    redirect: "error",
    body: form,
    headers: { Accept: "application/json" },
  })
  if (!response.ok)
    throw new Error(
      `The file handoff was not confirmed (HTTP ${response.status}). Check the source and access before retrying.`,
    )
  const receipt = (await response.json()) as {
    handed_in?: boolean
    source_id?: string
    files?: Array<{ field: string; name: string; document_id: string; link: string }>
  }
  if (
    receipt.handed_in !== true ||
    receipt.source_id !== source_id ||
    !Array.isArray(receipt.files) ||
    receipt.files.length !== fields.length ||
    receipt.files.some(
      (f, i) =>
        f.field !== fields[i] ||
        f.name !== filenames[i] ||
        !z.string().uuid().safeParse(f.document_id).success ||
        f.link !== "/documents/" + f.document_id,
    )
  )
    throw new Error("The source did not confirm every file link. Check the record before retrying.")
  return receipt
}
