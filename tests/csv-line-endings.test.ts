import { parse } from "csv-parse/sync"
import { describe, expect, it } from "vitest"
import { parseTable } from "../src/csv-check"

const rows = [
  ["1", "85"],
  ["2", "70"],
  ["3", "15"],
]
const files: [string, string][] = [
  ["LF", "id,amount\n1,85\n2,70\n3,15\n"],
  ["CRLF", "id,amount\r\n1,85\r\n2,70\r\n3,15\r\n"],
  ["CR", "id,amount\r1,85\r2,70\r3,15\r"],
  ["an LF header above CRLF rows", "id,amount\n1,85\r\n2,70\r\n3,15\r\n"],
  ["one LF row in a CRLF file", "id,amount\r\n1,85\r\n2,70\n3,15\r\n"],
  ["one CRLF row in an LF file", "id,amount\n1,85\n2,70\r\n3,15"],
  ["empty lines of both kinds", "id,amount\n\r\n1,85\r\n\n2,70\n\r\n3,15\r\n\r\n"],
]

describe("CSV line endings", () => {
  it.each(files)("reads the same records with %s", (_name, text) => {
    expect(parseTable(text, "Left file", parse)).toEqual({ header: ["id", "amount"], data: rows })
  })

  it("keeps line breaks inside quoted fields as they are", () => {
    const { data } = parseTable('id,note\n1,"a\r\nb"\r\n2,"c\nd"\n3,"e\rf"\r\n', "Left file", parse)
    expect(data.map((row) => row[1])).toEqual(["a\r\nb", "c\nd", "e\rf"])
  })
})
