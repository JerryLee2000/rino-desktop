import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'))
const entries = []

for (const [packagePath, metadata] of Object.entries(lock.packages ?? {})) {
  if (!packagePath.startsWith('node_modules/') || metadata.dev) continue
  const directory = join(root, packagePath)
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
  } catch {
    continue
  }

  const licenseFiles = []
  try {
    for (const name of await readdir(directory)) {
      if (!/^(LICENSE|LICENCE|COPYING|NOTICE)(?:\.|$)/i.test(name)) continue
      const path = join(directory, name)
      if (!(await stat(path)).isFile()) continue
      const text = (await readFile(path, 'utf8')).trim()
      if (text) licenseFiles.push({ name, text })
    }
  } catch {
    // Package metadata is still useful when a license file is not shipped.
  }

  entries.push({
    name: manifest.name || packagePath.replace(/^node_modules\//, ''),
    version: manifest.version || metadata.version || 'unknown',
    license: manifest.license || metadata.license || 'SEE PACKAGE',
    repository: typeof manifest.repository === 'string'
      ? manifest.repository
      : manifest.repository?.url,
    licenseFiles,
  })
}

entries.sort((left, right) => left.name.localeCompare(right.name))
const sections = entries.map(entry => {
  const heading = `${entry.name} ${entry.version}\nLicense: ${entry.license}${entry.repository ? `\nSource: ${entry.repository}` : ''}`
  if (!entry.licenseFiles.length) return heading
  return `${heading}\n\n${entry.licenseFiles.map(file => `--- ${file.name} ---\n${file.text}`).join('\n\n')}`
})

const output = [
  'Rino JavaScript Third-Party Notices',
  '',
  'This file is generated from production dependencies in package-lock.json.',
  'Each component remains licensed under its original terms.',
  '',
  ...sections.map(section => `${'='.repeat(80)}\n${section}`),
  '',
].join('\n')

const outputPath = join(root, 'src-tauri', 'licenses', 'JS-THIRD-PARTY-NOTICES.txt')
await writeFile(outputPath, output, 'utf8')
console.log(`Generated ${outputPath} (${entries.length} production packages)`)
