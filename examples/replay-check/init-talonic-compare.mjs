// node init-talonic-compare.mjs PROJECT [--dev-only]
// Adds PROJECT/talonic-compare. Never installs, prompts, deletes or edits existing files. Prints JSON.
// --dev-only: production code never calls it.
// Exit 0: created or unchanged, not yet verified. 1: failed. 2: usage. 3: conflict.
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

const P = '@talonic/mcp'
// Exact releases exercised with the generated comparison and check. Never
// substitute the current npm tag for a project's tested dependency.
const tested = ['0.1.181', '0.1.182', '0.1.183', '0.1.184']
const preferred = tested.at(-1)
const DIR = 'talonic-compare'

const COMPARE = String.raw`// Compares two CSV exports by ID and optional amount. Up to 2,000 records and 8 MiB each, one-to-one IDs.
// Only ok: true is a match. It doesn't prove the exports are complete. Keep results and errors private.
import { open } from 'node:fs/promises'
import { compareCsv } from '@talonic/mcp/csv'

async function load(path) {
  const handle = await open(path, 'r')
  let data
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > 8388608) throw new RangeError('Expected a regular file up to 8 MiB')
    data = await handle.readFile()
    if (data.length !== info.size) throw new Error('File changed during read')
  } finally {
    await handle.close()
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
  if (data.length > 8388608 || !/\S\s*[\r\n]\s*\S/.test(text)) throw new RangeError('Each file needs a header, a record and at most 8 MiB')
  return data
}

const bad = side => !side || !Object.hasOwn(side, 'key') || !side.key || Object.entries(side).some(([k, v]) => !['key', 'amount'].includes(k) || typeof v !== 'string' || !v.trim())

// rules: { left: { key, amount? }, right: { key, amount? } } with exact header names
export async function compareFiles(leftPath, rightPath, rules) {
  const { left, right } = rules ?? {}
  if (Object.keys(rules ?? {}).some(k => k !== 'left' && k !== 'right') || bad(left) || bad(right) || Boolean(left.amount) !== Boolean(right.amount)) throw new TypeError('Each side needs { key }, and amount on both or neither')
  const { sameBytes, report } = await compareCsv(await load(leftPath), await load(rightPath), { left, right })
  if (!Array.isArray(report?.evidence)) throw new Error('No evidence returned')
  return { ok: sameBytes === false && report.status === 'matched', report }
}
`

const CHECK = String.raw`// Made-up rows, no network. Fails unless the pinned package is declared, installed and working.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { compareFiles } from './compare.mjs'

const L = { key: 'id', amount: 'amount' }
const R = { key: 'ref', amount: 'net' }
const LEFT = 'id,amount\n05,10.00\n5,20.00\n'
const json = async url => JSON.parse(await readFile(new URL(url), 'utf8'))

async function compare(t, right, rule = R, left = LEFT) {
  const dir = await mkdtemp(join(tmpdir(), 'compare-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'l'), left)
  await writeFile(join(dir, 'r'), right)
  return compareFiles(join(dir, 'l'), join(dir, 'r'), { left: L, right: rule })
}

test('pinned in __FIELD__ and installed', async () => {
  const project = await json(new URL('../package.json', import.meta.url))
  assert.equal(project.__FIELD__?.['@talonic/mcp'], '__PIN__')
  assert.equal(project.optionalDependencies?.['@talonic/mcp'], undefined)
  const url = import.meta.resolve('@talonic/mcp/csv')
  const part = '/@talonic/mcp/'
  assert.ok(url.includes(part), 'Expected an npm install of @talonic/mcp')
  assert.equal((await json(url.slice(0, url.lastIndexOf(part) + part.length) + 'package.json')).version, '__PIN__')
})

test('matches in any order', async t => {
  assert.equal((await compare(t, 'ref,net\n5,20.00\n05,10.00\n')).ok, true)
})

test('compares by ID when amount is omitted', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'compare-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'l'), 'id,note\n05,blue\n')
  await writeFile(join(dir, 'r'), 'ref,note\n05,red\n')
  const rules = { left: { key: 'id' }, right: { key: 'ref' } }
  assert.equal((await compareFiles(join(dir, 'l'), join(dir, 'r'), rules)).ok, true)
})

test('names the different record', async t => {
  const { ok, report } = await compare(t, 'ref,net\n5,19.99\n05,10.00\n')
  assert.equal(ok, false)
  assert.deepEqual(report.evidence.filter(r => r.state === 'different_amount').map(r => r.key), ['5'])
})

for (const [name, ...args] of [
  ['same export twice', LEFT, L],
  ['no records', 'ref,net\n', R, 'id,amount\n'],
  ['missing record', 'ref,net\n05,10.00\n'],
  ['missing column', 'ref,gross\n5,20.00\n05,10.00\n'],
  ['repeated ID', 'ref,net\n5,20.00\n5,20.00\n05,10.00\n'],
  ['text amount', 'ref,net\n5,many\n05,10.00\n'],
]) {
  test('never matches: ' + name, async t => {
    assert.equal((await compare(t, ...args).catch(() => ({ ok: false }))).ok, false)
  })
}
`

const stop = (exit, message) => { throw Object.assign(new Error(message), { exit }) }
const entry = path => lstat(path).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e))

// Check the target and its Git workspace before recommending any install.
async function incompatibleManager(cwd) {
  const dirs = [cwd]
  const home = await realpath(homedir()).catch(() => homedir())
  // A submodule can have a .git file but still belong to its parent's workspace.
  // Stop before unrelated package-manager settings in a user's home directory.
  while (dirs.at(-1) !== home) {
    const dir = dirs.at(-1)
    if ((await entry(join(dir, '.git')))?.isDirectory()) break
    const parent = dirname(dir)
    if (parent === home || parent === dir) break
    dirs.push(parent)
  }
  for (const dir of dirs) {
    const manifest = join(dir, 'package.json')
    if (await entry(manifest)) {
      const project = JSON.parse(await readFile(manifest, 'utf8'))
      const manager = project?.packageManager
      if (manager != null && (typeof manager !== 'string' || !/^npm@/.test(manager))) return 'packageManager'
      const engines = project?.devEngines?.packageManager
      if (engines != null && [engines].flat().some(item => item?.name !== 'npm')) return 'devEngines.packageManager'
    }
    for (const marker of ['pnpm-workspace.yaml', 'pnpm-lock.yaml', 'yarn.lock', '.yarnrc.yml', 'bun.lock', 'bun.lockb']) {
      if (await entry(join(dir, marker))) return marker
    }
  }
}

async function main(args) {
  const dev = args.includes('--dev-only')
  const rest = args.filter(a => a !== '--dev-only')
  if (args.length > 2 || rest.length !== 1 || rest[0].startsWith('-')) stop(2, 'Usage: PROJECT [--dev-only]')
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 13)) stop(1, 'Use Node.js 22.13 or later')
  const cwd = await realpath(rest[0])
  const project = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'))
  if (!project || typeof project !== 'object' || Array.isArray(project)) stop(1, 'Expected a package.json object')
  const field = dev ? 'devDependencies' : 'dependencies'
  const declared = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].filter(s => project[s]?.[P] !== undefined)
  // A peer entry may accompany the real one, but doesn't replace it.
  const installing = declared.filter(s => s !== 'peerDependencies').join()
  const declaredPin = project[field]?.[P]
  if (declared.length && (installing !== field || !tested.includes(declaredPin))) {
    stop(3, 'Keep the existing project. Expected one exact ' + P + ' pin in ' + field + ': ' + tested.join(', ') + '. A peer entry may stay. Nothing changed')
  }
  const filesFor = version => ({
    'compare.mjs': COMPARE,
    'check.mjs': CHECK.replaceAll('__FIELD__', field).replaceAll('__PIN__', version),
  })
  const dir = join(cwd, DIR)
  const existing = await entry(dir)
  let pin = declaredPin ?? preferred
  // A previous run might have generated files before a dependency was added.
  // Recognize a full known template only. Never infer a version from a substring.
  if (existing) {
    const unchanged = {}
    for (const file of ['compare.mjs', 'check.mjs']) {
      const path = join(dir, file)
      if (!existing.isDirectory() || !(await entry(path))?.isFile()) {
        stop(3, DIR + ' has a missing or unexpected entry. Nothing changed')
      }
      unchanged[file] = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n')
    }
    const match = tested.find(version =>
      Object.entries(filesFor(version)).every(([name, text]) => unchanged[name] === text))
    if (!match || (declaredPin && declaredPin !== match)) {
      stop(3, DIR + ' differs from the requested setup. Compare a fresh copy in a separate directory. Nothing changed')
    }
    pin = match
  }
  const conflict = !declared.length && await incompatibleManager(cwd)
  if (conflict) stop(3, 'Found ' + conflict + '. Pin ' + P + '@' + pin + ' in ' + field + ' with the project package manager and retry. Nothing changed')
  if (!existing) {
    const files = filesFor(pin)
    await mkdir(dir)
    for (const [file, text] of Object.entries(files)) await writeFile(join(dir, file), text, { flag: 'wx' })
  }
  return {
    status: existing ? 'unchanged' : 'created', verified: false, cwd, section: field, version: pin,
    npm_install: declared.length ? null : ['npm', 'install', '--ignore-scripts', '--no-audit', '--save-exact', dev ? '--save-dev' : '--save-prod', P + '@' + pin],
    check: ['node', DIR + '/check.mjs'],
    done_when: 'The lockfile is kept, the check passes after a clean install, and a project test covers the real caller',
  }
}

try {
  console.log(JSON.stringify(await main(process.argv.slice(2))))
} catch (e) {
  process.exitCode = e.exit ?? (e.code === 'EEXIST' ? 3 : 1)
  console.log(JSON.stringify({ status: process.exitCode === 3 ? 'conflict' : 'failed', reason: e.message }))
}
