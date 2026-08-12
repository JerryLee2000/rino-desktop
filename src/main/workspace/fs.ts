import { execFile } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'

import type { FileChange, FileEntry } from '../../shared/types.js'

const execFileAsync = promisify(execFile)

const SKIP = new Set([
  'node_modules', '.git', 'dist', 'release', '.venv', '__pycache__',
  '.grok', 'target', 'build', '.next', '.cache',
])

/** Shallow+1 listing for Files panel. */
export async function listWorkspaceFiles(
  workspacePath: string,
  options?: { limit?: number },
): Promise<FileEntry[]> {
  const limit = options?.limit ?? 80
  const out: FileEntry[] = []
  await walk(workspacePath, workspacePath, out, 0, 2, limit)
  out.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.relativePath.localeCompare(b.relativePath)
  })
  return out.slice(0, limit)
}

async function walk(
  root: string,
  dir: string,
  out: FileEntry[],
  depth: number,
  maxDepth: number,
  limit: number,
): Promise<void> {
  if (out.length >= limit) return
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= limit) return
    if (entry.name.startsWith('.') && entry.name !== '.grok') continue
    if (SKIP.has(entry.name)) continue
    if (entry.isSymbolicLink()) continue
    const abs = join(dir, entry.name)
    const rel = relative(root, abs).replace(/\\/g, '/')
    if (entry.isDirectory()) {
      out.push({
        name: entry.name,
        relativePath: rel,
        absolutePath: abs,
        isDirectory: true,
      })
      if (depth < maxDepth) await walk(root, abs, out, depth + 1, maxDepth, limit)
    } else {
      let size: number | undefined
      try {
        size = (await stat(abs)).size
      } catch { /* ignore */ }
      out.push({
        name: entry.name,
        relativePath: rel,
        absolutePath: abs,
        isDirectory: false,
        size,
      })
    }
  }
}

/** Prefer git status; fall back to empty. */
export async function listGitChanges(workspacePath: string): Promise<FileChange[]> {
  try {
    const { stdout } = await execFileAsync('git', ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '-z', '-u'], {
      cwd: workspacePath,
      timeout: 8_000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    })
    return parseGitStatus(String(stdout), workspacePath)
  } catch {
    return []
  }
}

export function parseGitStatus(output: string, workspacePath: string): FileChange[] {
  const records = output.split('\0')
  const changes: FileChange[] = []
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    if (!record || record.length < 4) continue
    const code = record.slice(0, 2)
    const path = record.slice(3).replace(/\\/g, '/')
    changes.push({ path, status: mapGitCode(code), absolutePath: resolve(workspacePath, path) })
    if (/[RC]/.test(code)) index += 1
  }
  return changes
}

function mapGitCode(code: string): FileChange['status'] {
  const c = code.trim()
  if (c.includes('A') || c === '??') return c === '??' ? '?' : 'A'
  if (c.includes('D')) return 'D'
  if (c.includes('R')) return 'R'
  if (c.includes('M')) return 'M'
  return 'M'
}

/** Extract likely file paths from tool title/details. */
export function pathsFromTool(title: string, details: unknown): string[] {
  const found = new Set<string>()
  const re = /(?:^|[\s`"'(])((?:[A-Za-z]:)?[^\s`"'<>|*?]+\.[A-Za-z0-9]{1,8})/g
  const blobs = [title]
  if (typeof details === 'string') blobs.push(details)
  else if (details) {
    try {
      blobs.push(JSON.stringify(details))
    } catch { /* ignore */ }
  }
  for (const blob of blobs) {
    let m: RegExpExecArray | null
    const local = new RegExp(re.source, 'g')
    while ((m = local.exec(blob)) !== null) {
      const p = m[1].replace(/\\/g, '/')
      if (p.length < 3 || p.length > 260) continue
      if (p.includes('node_modules')) continue
      found.add(p)
    }
  }
  return [...found].slice(0, 8)
}
