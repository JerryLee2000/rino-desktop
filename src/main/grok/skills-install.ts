/**
 * Install a user skill package into ~/.grok/skills.
 * Accepts a .zip / .skill archive with a root-level SKILL.md.
 */
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createReadStream } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'

import type { GrokSkillInfo } from '../../shared/types.js'
import { grokHome } from './resolve.js'

const execFileAsync = promisify(execFile)

export interface InstallSkillResult {
  ok: boolean
  skill?: GrokSkillInfo
  error?: string
}

export function userSkillsRoot(): string {
  return join(grokHome(), 'skills')
}

export async function installSkillFromArchive(
  sourcePath: string,
  options?: { overwrite?: boolean },
): Promise<InstallSkillResult> {
  const absolute = resolve(sourcePath)
  try {
    const info = await stat(absolute)
    if (!info.isFile()) return { ok: false, error: 'Selected path is not a file' }
  } catch {
    return { ok: false, error: 'Skill package not found' }
  }

  const extension = extname(absolute).toLowerCase()
  if (!['.zip', '.skill'].includes(extension)) {
    return { ok: false, error: 'Upload a .zip or .skill package that contains SKILL.md' }
  }

  const tempRoot = await mkdtemp(join(tmpdir(), 'gw-skill-'))
  const extractDir = join(tempRoot, 'extract')
  await mkdir(extractDir, { recursive: true })

  try {
    await extractArchive(absolute, extractDir)
    const skillMd = await findSkillMarkdown(extractDir)
    if (!skillMd) {
      return { ok: false, error: 'Package must include a root-level SKILL.md file' }
    }

    const markdown = await readFile(skillMd, 'utf8')
    const meta = parseSkillFrontmatter(markdown)
    if (!meta.name) {
      return { ok: false, error: 'SKILL.md must declare a YAML name field' }
    }
    if (!meta.description) {
      return { ok: false, error: 'SKILL.md must declare a YAML description field' }
    }

    const folderName = sanitizeSkillFolderName(meta.name)
    if (!folderName) return { ok: false, error: 'Skill name is invalid' }

    const targetDir = join(userSkillsRoot(), folderName)
    if (await pathExists(targetDir) && options?.overwrite === false) {
      return { ok: false, error: `Skill already exists: ${folderName}` }
    }

    await mkdir(userSkillsRoot(), { recursive: true })
    if (await pathExists(targetDir)) {
      await rm(targetDir, { recursive: true, force: true })
    }

    const packageRoot = dirname(skillMd)
    await cp(packageRoot, targetDir, { recursive: true })

    // Ensure the installed package still has SKILL.md with at least name/description.
    const installedSkillMd = join(targetDir, 'SKILL.md')
    if (!(await pathExists(installedSkillMd))) {
      await writeFile(installedSkillMd, markdown, 'utf8')
    }

    return {
      ok: true,
      skill: {
        name: meta.name,
        description: meta.description,
        source: 'user',
        path: installedSkillMd,
        userInvocable: true,
      },
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function installSkillFromUpload(input: {
  name: string
  dataBase64: string
  overwrite?: boolean
}): Promise<InstallSkillResult> {
  const safeName = basename(input.name || 'skill.zip')
  const extension = extname(safeName).toLowerCase()
  if (!['.zip', '.skill'].includes(extension)) {
    return { ok: false, error: 'Upload a .zip or .skill package that contains SKILL.md' }
  }

  const tempRoot = await mkdtemp(join(tmpdir(), 'gw-skill-upload-'))
  const archivePath = join(tempRoot, safeName || `skill-${randomUUID()}${extension}`)
  try {
    const buffer = Buffer.from(input.dataBase64, 'base64')
    if (!buffer.length) return { ok: false, error: 'Uploaded file is empty' }
    if (buffer.length > 40 * 1024 * 1024) {
      return { ok: false, error: 'Skill package exceeds the 40 MB limit' }
    }
    await writeFile(archivePath, buffer)
    return await installSkillFromArchive(archivePath, { overwrite: input.overwrite !== false })
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function extractArchive(archivePath: string, destination: string): Promise<void> {
  if (process.platform === 'win32') {
    const script = [
      `$ErrorActionPreference = 'Stop'`,
      `Expand-Archive -LiteralPath '${escapePs(archivePath)}' -DestinationPath '${escapePs(destination)}' -Force`,
    ].join('; ')
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
    })
    return
  }

  try {
    await execFileAsync('unzip', ['-o', archivePath, '-d', destination], {
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
    })
  } catch {
    await execFileAsync('tar', ['-xf', archivePath, '-C', destination], {
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
    })
  }
}

async function findSkillMarkdown(root: string): Promise<string | undefined> {
  const direct = join(root, 'SKILL.md')
  if (await pathExists(direct)) return direct

  // Some packages wrap content in a single top-level folder.
  const entries = await readdir(root, { withFileTypes: true })
  const dirs = entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('__MACOSX') && entry.name !== '.DS_Store')
  if (dirs.length === 1) {
    const nested = join(root, dirs[0].name, 'SKILL.md')
    if (await pathExists(nested)) return nested
  }

  // Shallow search only (avoid huge trees).
  for (const entry of dirs.slice(0, 20)) {
    const candidate = join(root, entry.name, 'SKILL.md')
    if (await pathExists(candidate)) return candidate
  }
  return undefined
}

function parseSkillFrontmatter(markdown: string): { name?: string; description?: string } {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) {
    // Fallback: first heading + first paragraph.
    const name = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim()
    const description = markdown
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(line => line && !line.startsWith('#') && !line.startsWith('---'))
    return { name, description }
  }

  const block = match[1]
  const name = readYamlScalar(block, 'name')
  const description = readYamlScalar(block, 'description')
  return { name, description }
}

function readYamlScalar(block: string, key: string): string | undefined {
  const line = block
    .split(/\r?\n/)
    .map(item => item.trimEnd())
    .find(item => new RegExp(`^${key}\\s*:`, 'i').test(item.trim()))
  if (!line) return undefined
  let value = line.replace(new RegExp(`^${key}\\s*:\\s*`, 'i'), '').trim()
  if (!value) {
    // folded/block scalars are out of scope for the lightweight installer.
    return undefined
  }
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1)
  }
  return value.trim() || undefined
}

function sanitizeSkillFolderName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function escapePs(value: string): string {
  return value.replace(/'/g, "''")
}
