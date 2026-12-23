import type { Request } from "./engine.js"
import type { CsvInput } from "../../src/csv-files.js"
import { maxBytes, maxRuleBytes, sizeError } from "../../src/csv-size.js"

type Selected = Pick<File, "name" | "size" | "arrayBuffer">
type Transfer = { name: string; bytes: ArrayBuffer }
export type Packet = Request<Transfer>
export class ReadError extends Error {}

// In a downloaded page WebKit can open a selected file on the page but a blob
// worker cannot reliably read the cloned File. Transfer only bounded buffers.
export async function pack(request: Request<Selected>): Promise<Packet> {
  const check = (file: Selected, label: string, limit: number) => {
    if (file.size > limit) throw new ReadError(sizeError(label, limit))
  }
  async function read(file: Selected, label: string): Promise<Transfer> {
    try {
      const bytes = await file.arrayBuffer()
      if (bytes.byteLength !== file.size) throw Error()
      return { name: file.name, bytes }
    } catch {
      throw new ReadError(label + " could not be opened. Choose the file again.")
    }
  }
  if ("file" in request) {
    const rules = request.kind === "rules"
    const label = rules ? "Rules file" : request.side === "left" ? "First file" : "Second file"
    check(request.file, label, rules ? maxRuleBytes : maxBytes)
    return { ...request, file: await read(request.file, label) }
  }
  check(request.left, "First file", maxBytes)
  check(request.right, "Second file", maxBytes)
  const [left, right] = await Promise.all([
    read(request.left, "First file"),
    read(request.right, "Second file"),
  ])
  return { ...request, left, right }
}

export function buffers(packet: Packet) {
  return "file" in packet ? [packet.file.bytes] : [packet.left.bytes, packet.right.bytes]
}

export function unpack(packet: Packet): Request<CsvInput> {
  const file = ({ name, bytes }: Transfer) => ({
    name,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes,
  })
  return "file" in packet
    ? { ...packet, file: file(packet.file) }
    : { ...packet, left: file(packet.left), right: file(packet.right) }
}
