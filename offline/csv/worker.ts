import { unpack, type Packet } from "./transfer.js"
import { execute, type Result } from "./engine.js"
import { InputError } from "../../src/csv-check.js"

globalThis.onmessage = async ({ data }: MessageEvent<Packet>) => {
  let result: Result
  try {
    result = await execute(unpack(data))
  } catch (error) {
    result = {
      kind: "error",
      message:
        error instanceof InputError
          ? error.message
          : "The comparison did not finish. Choose the files again or use the CLI.",
    }
  }
  globalThis.postMessage(result)
}
