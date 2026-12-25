import { createHash } from "node:crypto"
import type { Table } from "./tools/registry-jobs.js"

type Page = { match?: string; table_id?: string; offset?: number; digest?: string }
const fold = (s: string) => s.normalize("NFC").toLowerCase()
const pageBytes = 8192

/** Bound the serialized metadata, including escaped characters. Never split a name or silently skip a record. */
function takePage<T>(items: Iterable<T>, limit: number) {
  const page: T[] = []
  let bytes = 2
  for (const item of items) {
    if (page.length === limit) break
    bytes += Buffer.byteLength(JSON.stringify(item)) + (page.length ? 1 : 0)
    if (bytes > pageBytes) {
      if (page.length === 0)
        throw Error("One entry exceeds the table view limit. Use the full inventory with {}.")
      break
    }
    page.push(item)
  }
  return page
}

/** Only receives metadata already visible in this call. The digest detects a stale page, never grants access. */
export function tableDiscovery(
  visible: readonly Table[],
  scope: string,
  { match, table_id, offset = 0, digest }: Page,
  /** Whether this connection may add files. Never suggest an upload it would be refused. */
  mayAddFiles = true,
) {
  // The order of the list route can vary. Column order within each table remains meaningful.
  const all = [...visible].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  if (new Set(all.map((t) => t.id)).size !== all.length)
    throw Error("Ambiguous table inventory. Refresh before continuing.")
  const filter = fold(match ?? "")
  const includes = (label: string) => !filter || fold(label).includes(filter)
  // Counts, status and timestamps are live hints. Routine syncs must not restart a schema walk.
  const selected = table_id === undefined ? all : all.filter((t) => t.id === table_id)
  const schema = selected.map(({ id, name, columns }) => [id, name, columns])
  const hash = createHash("sha256")
    .update(JSON.stringify([scope, filter, table_id ?? null, schema]))
    .digest("hex")
  if ((offset && !digest) || (digest && digest !== hash))
    throw Error(
      "Missing or changed inventory digest. Call again with the same view, match and table_id, without offset or digest.",
    )
  const meta = (count: number, n: number) => {
    if (offset > 0 && offset >= count)
      throw Error("Offset outside the current inventory. Restart at zero.")
    return {
      view: "tables",
      total: count,
      offset,
      next: offset + n < count ? offset + n : null,
      digest: hash,
    }
  }

  if (table_id !== undefined) {
    const table = selected[0]
    if (!table) throw Error("Table not available in this inventory. Refresh the table list.")
    const names = table.columns.filter(includes)
    const columns = takePage(names.slice(offset), 50)
    return { ...meta(names.length, columns.length), table_id, columns }
  }

  const matched = all.filter((t) => includes(t.name) || t.columns.some(includes))
  function* summaries() {
    for (let i = offset; i < matched.length; i++) {
      const table = matched[i]!
      const hits = filter ? table.columns.filter(includes) : table.columns
      // Matched names first so a hit in column 120 remains visible on the first read.
      const preview = (hits.length ? hits : table.columns).slice(0, 6)
      const row = {
        id: table.id,
        name: table.name,
        status: table.status,
        row_count: table.row_count,
        column_count: table.columns.length,
        ...(filter ? { matching_column_count: hits.length } : {}),
        column_preview: preview,
      }
      // A very long heading can still be read in the column view when it fits on its own.
      if (Buffer.byteLength(JSON.stringify(row)) + 2 > pageBytes) row.column_preview = []
      yield row
    }
  }
  const tables = takePage(summaries(), 10)
  return {
    ...meta(matched.length, tables.length),
    visible_tables: all.length,
    tables,
    note: !all.length
      ? "No reference tables visible to this connection. Documents and apps are outside this view." +
        " If the person asks about files already here, find each one with talonic_search and its filename. If several match, ask which one they mean." +
        " Then call talonic_get_document and follow its next_step, which names the scope to send with every question." +
        " Use talonic_ask without scope only for a question about the whole workspace." +
        // Most newly connected workspaces hold only starter documents. Offer one task with the person's own file.
        (mayAddFiles
          ? " If they have no files here yet, offer one task with a file of theirs, such as an invoice or a CSV." +
            " With their permission read it with talonic_extract. Pass the fields their question needs as schema, or auto_schema: true if unsure." +
            " If you cannot attach the file, use talonic_request_upload with add_to_workspace: true. Then follow next_step in the reply, so the answer rests on that file only." +
            " talonic_ask and reading a new file use credits: do either only for something the person asked for."
          : " This connection cannot add files. If they need a new one, say so: someone with permission can add it in Talonic." +
            " talonic_ask uses credits: call it only for something the person asked for.")
      : !matched.length
        ? "No visible table or column name matched. Omit match to list visible reference tables."
        : "Metadata only. Use table_id for column names. A visible table does not establish row access.",
  }
}
