import { access, cp, mkdir, stat, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const runtimeDir = join(root, 'dist', 'runtime')
const licenseDir = join(root, 'src-tauri', 'licenses')

async function existingFile(candidates, label) {
  for (const candidate of candidates.filter(Boolean)) {
    const path = resolve(String(candidate))
    try {
      await access(path, constants.R_OK)
      if ((await stat(path)).isFile()) return path
    } catch {
      // Try the next supported installation location.
    }
  }
  throw new Error(`${label} was not found. Set the corresponding RINO_*_COMMAND environment variable.`)
}

function versionOf(command) {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) {
    throw new Error(`Could not execute ${command} --version: ${result.stderr || result.error || 'unknown error'}`)
  }
  return result.stdout.trim()
}

const nodeSource = await existingFile([
  process.env.RINO_NODE_COMMAND,
  process.execPath,
], 'Node.js runtime')

const home = homedir()
const grokSource = await existingFile([
  process.env.RINO_GROK_COMMAND,
  process.env.GROK_COMMAND,
  join(home, '.grok', 'bin', 'grok.exe'),
  join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', 'grok', 'grok.exe'),
], 'Grok Build CLI')

await mkdir(runtimeDir, { recursive: true })
await Promise.all([
  cp(nodeSource, join(runtimeDir, 'node.exe')),
  cp(grokSource, join(runtimeDir, 'grok.exe')),
  cp(licenseDir, join(runtimeDir, 'licenses'), { recursive: true }),
])

const manifest = {
  generatedAt: new Date().toISOString(),
  platform: process.platform,
  architecture: process.arch,
  node: versionOf(nodeSource),
  grok: versionOf(grokSource),
  files: {
    node: 'node.exe',
    grok: 'grok.exe',
    licenses: 'licenses',
  },
}
await writeFile(join(runtimeDir, 'runtime-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log(`Prepared bundled runtime → ${runtimeDir}`)
console.log(`  Node: ${manifest.node}`)
console.log(`  Grok: ${manifest.grok}`)
