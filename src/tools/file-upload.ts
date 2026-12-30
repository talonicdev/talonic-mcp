import { constants } from "node:fs"
import { open } from "node:fs/promises"

export const uploadLimit = 25 * 1024 * 1024

/** Read only the nominated regular file. The bound applies even if the file grows
 * while being read. Errors sent to the model must not contain local paths. */
export async function uploadBytes(path: string): Promise<Buffer> {
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
    try {
      const before = await handle.stat()
      if (!before.isFile() || !before.size || before.size > uploadLimit) throw new Error()
      const bytes = Buffer.alloc(before.size)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw new Error()
        offset += bytesRead
      }
      const after = await handle.stat()
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error()
      return bytes
    } finally {
      await handle.close()
    }
  } catch {
    throw new Error(
      "Check that each original is a readable, unchanged, non-empty regular file of at most 25 MB.",
    )
  }
}

/**
 * The command that uploads files to a hand-in link: one `-F` per file, each path in curl's own double quotes (so a
 * `;` or `,` in a name is not read as an option) inside the shell's single quotes.
 *
 * @internal
 */
export function uploadCommand(
  files: Array<{ path: string; filename?: string }>,
  uploadUrl: string,
): string {
  const inCurl = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
  const inShell = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`
  const parts = files.map((f) =>
    inShell(`file=@"${inCurl(f.path)}"${f.filename ? `;filename="${inCurl(f.filename)}"` : ""}`),
  )
  return ["curl -sS", ...parts.map((p) => `-F ${p}`), inShell(uploadUrl)].join(" ")
}

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  eml: "message/rfc822",
}

/** A file's type from its name, so the upload says what it carries. @internal */
export function mimeOf(name: string): string {
  return MIME[/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ""] ?? "application/octet-stream"
}
