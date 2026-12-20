import { build } from "esbuild"
import { createHash } from "node:crypto"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"

const here = fileURLToPath(new URL(".", import.meta.url))
const read = (file, encoding = "utf8") => readFile(resolve(here, file), encoding)
const bundle = async (entry, define = {}) => {
  const { outputFiles } = await build({
    absWorkingDir: here,
    entryPoints: [entry],
    target: "es2022",
    format: "iife",
    platform: "browser",
    bundle: true,
    write: false,
    minify: true,
    charset: "ascii",
    legalComments: "inline",
    define,
  })
  return outputFiles[0].text
}

const worker = await bundle("worker.ts")
const script = await bundle("app.ts", { workerSource: JSON.stringify(worker) })
if (/<\/script/i.test(script)) throw Error("Unsafe inline script boundary")
const licenses = []
for (const name of [
  "LICENSE",
  "node_modules/zod/LICENSE",
  "node_modules/csv-parse/LICENSE",
  "offline/csv/assets/Inter-OFL.txt",
]) {
  licenses.push((await read("../../" + name)).replaceAll("&", "&amp;").replaceAll("<", "&lt;"))
}
const pieces = {
  CSS: (await read("style.css")).replace(
    "@@FONT@@",
    await read("assets/inter-latin-wght.woff2", "base64"),
  ),
  LOGO: await read("assets/talonic.png", "base64"),
  HASH: createHash("sha256").update(script).digest("base64"),
  APP: script,
  LICENSES: licenses.join("\n\n"),
}
const html = (await read("index.html")).replace(/@@([A-Z]+)@@/g, (_, name) => pieces[name])
if (/@@[A-Z]+@@/.test(html)) throw Error("Incomplete HTML")
const dest = resolve(here, "../../dist")
await mkdir(dest, { recursive: true })
await writeFile(resolve(dest, "talonic-csv.html"), html)
console.log(
  "dist/talonic-csv.html",
  Buffer.byteLength(html),
  "bytes",
  createHash("sha256").update(html).digest("hex"),
)
