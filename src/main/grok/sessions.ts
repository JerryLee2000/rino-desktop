/**
 * List Grok Build sessions from ~/.grok/sessions (Codeg parsers/grok.rs layout).
 * Does not reimplement agent history — only indexes disk for Resume UI.
 */
import { createReadStream } from 'node:fs'
import { lstat, readdir, readFile, realpath, rm, stat } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'

import type { GrokSessionSummary, PlanEntry, TimelineItem, ToolCard } from '../../shared/types.js'
import { normalizeSessionUpdate } from './acp/normalize.js'
import { grokHome } from './resolve.js'

export async function listGrokSessions(
  filterCwd?: string,
  sessionsRoot = join(grokHome(), 'sessions'),
): Promise<GrokSessionSummary[]> {
  const out: GrokSessionSummary[] = []
  let groups: string[]
  try {
    groups = await readdir(sessionsRoot)
  } catch {
    return []
  }

  for (const group of groups) {
    const groupPath = join(sessionsRoot, group)
    let sessionDirs: string[]
    try {
      const st = await stat(groupPath)
      if (!st.isDirectory()) continue
      sessionDirs = await readdir(groupPath)
    } catch {
      continue
    }

    for (const sid of sessionDirs) {
      const sessionPath = join(groupPath, sid)
      try {
        const st = await stat(sessionPath)
        if (!st.isDirectory()) continue
      } catch {
        continue
      }

      let title: string | undefined
      let cwd: string | undefined
      let updatedAt: string | undefined
      try {
        const raw = await readFile(join(sessionPath, 'summary.json'), 'utf8')
        const summary = JSON.parse(raw) as {
          info?: { cwd?: string; generated_title?: string; session_summary?: string }
          generated_title?: string
          session_summary?: string
          current_model_id?: string
          updated_at?: string
          updatedAt?: string
        }
        cwd = summary.info?.cwd
        title = summary.info?.generated_title
          ?? summary.generated_title
          ?? summary.info?.session_summary
          ?? summary.session_summary
        updatedAt = summary.updated_at ?? summary.updatedAt
      } catch {
        // no summary.json
      }

      if (filterCwd) {
        if (!cwd) continue
        const a = normalizePath(filterCwd)
        const b = normalizePath(cwd)
        if (a !== b) continue
      }

      let mtime = updatedAt
      if (!mtime) {
        try {
          mtime = (await stat(join(sessionPath, 'updates.jsonl'))).mtime.toISOString()
        } catch {
          try {
            mtime = (await stat(sessionPath)).mtime.toISOString()
          } catch {
            mtime = undefined
          }
        }
      }

      out.push({
        sessionId: sid,
        title: title || sid.slice(0, 8),
        cwd,
        updatedAt: mtime,
        path: sessionPath,
      })
    }
  }

  out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  return out.slice(0, 40)
}

export async function deleteGrokSession(
  sessionId: string,
  sessionsRoot = join(grokHome(), 'sessions'),
): Promise<boolean> {
  const id = sessionId.trim()
  if (!id || id === '.' || id === '..' || basename(id) !== id || !/^[A-Za-z0-9._-]+$/.test(id)) {
    throw new Error('Invalid Grok session ID')
  }

  const root = resolve(sessionsRoot)
  let resolvedRoot: string
  try {
    resolvedRoot = await realpath(root)
  } catch {
    return false
  }

  const groups = await readdir(resolvedRoot, { withFileTypes: true })
  for (const group of groups) {
    if (!group.isDirectory()) continue
    const candidate = resolve(resolvedRoot, group.name, id)
    if (!isInside(candidate, resolvedRoot)) continue

    try {
      const info = await lstat(candidate)
      if (!info.isDirectory() || info.isSymbolicLink()) continue
      const target = await realpath(candidate)
      if (!isInside(target, resolvedRoot)) throw new Error('Refusing to delete a session outside the Grok sessions directory')
      await rm(target, { recursive: true, force: false })
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
  }
  return false
}

function normalizePath(p: string): string {
  const normalized = resolve(p).normalize('NFC').replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

export function isValidGrokSessionId(value: string): boolean {
  return Boolean(value && basename(value) === value && /^[A-Za-z0-9._-]+$/.test(value) && value !== '.' && value !== '..')
}

function isInside(candidate: string, root: string): boolean {
  const normalizedRoot = root.endsWith(sep) ? root : `${root}${sep}`
  const checkedCandidate = process.platform === 'win32' ? candidate.toLowerCase() : candidate
  const checkedRoot = process.platform === 'win32' ? normalizedRoot.toLowerCase() : normalizedRoot
  return checkedCandidate.startsWith(checkedRoot)
}

/**
 * Read plan.md for a session (Grok plan-mode body often not in ACP planContent).
 * Layout: ~/.grok/sessions/<encoded-cwd>/<session-id>/plan.md
 */
export async function readSessionPlanMarkdown(
  cwd: string,
  sessionId: string,
): Promise<string | undefined> {
  if (!isValidGrokSessionId(sessionId)) return undefined
  const sessionsRoot = join(grokHome(), 'sessions')
  // Fast path: known summary from list
  const sessions = await listGrokSessions(cwd)
  const hit = sessions.find(s => s.sessionId === sessionId)
  if (hit?.path) {
    try {
      return await readFile(join(hit.path, 'plan.md'), 'utf8')
    } catch { /* fall through */ }
  }
  // Scan all groups for this session id
  let groups: string[]
  try {
    groups = await readdir(sessionsRoot)
  } catch {
    return undefined
  }
  for (const group of groups) {
    const planPath = join(sessionsRoot, group, sessionId, 'plan.md')
    try {
      return await readFile(planPath, 'utf8')
    } catch {
      continue
    }
  }
  return undefined
}

/** Read Grok's exact rendered system prompt for a durable session. */
export async function readSessionSystemPrompt(
  cwd: string,
  sessionId: string,
): Promise<string | undefined> {
  const sessions = await listGrokSessions(cwd)
  const known = sessions.find(session => session.sessionId === sessionId)?.path
  const sessionPath = known ?? await findSessionPath(sessionId)
  if (!sessionPath) return undefined
  try {
    const prompt = await readFile(join(sessionPath, 'system_prompt.txt'), 'utf8')
    return prompt.trim() || undefined
  } catch {
    return undefined
  }
}

export interface GrokSessionTranscript {
  timeline: TimelineItem[]
  tools: Record<string, ToolCard>
  plan: PlanEntry[]
}

/** Rebuild a renderer transcript from Grok's durable ACP update log. */
export async function readGrokSessionTranscript(
  cwd: string,
  sessionId: string,
): Promise<GrokSessionTranscript | undefined> {
  const sessions = await listGrokSessions(cwd)
  const known = sessions.find(session => session.sessionId === sessionId)?.path
  const sessionPath = known ?? await findSessionPath(sessionId)
  if (!sessionPath) return undefined
  try {
    return await readGrokSessionTranscriptFile(join(sessionPath, 'updates.jsonl'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

export async function readGrokSessionTranscriptFile(updatesPath: string): Promise<GrokSessionTranscript> {
  const timeline: TimelineItem[] = []
  const tools: Record<string, ToolCard> = {}
  let plan: PlanEntry[] = []
  let index = 0
  const lines = createInterface({ input: createReadStream(updatesPath, { encoding: 'utf8' }), crlfDelay: Infinity })

  for await (const line of lines) {
    // Large image outputs are not useful in the transcript projection and can
    // otherwise turn a task click into a multi-megabyte JSON parse.
    if (line.length > 1_500_000 && line.includes('"tool_call_update"')) {
      const toolId = line.match(/"toolCallId":"([^"]+)"/)?.[1]
      const status = line.match(/"status":"(completed|success|failed|error)"/)?.[1]
      if (toolId && tools[toolId] && status) {
        tools[toolId] = {
          ...tools[toolId],
          status: status === 'failed' || status === 'error' ? 'failed' : 'success',
        }
      }
      continue
    }
    let record: Record<string, any>
    try {
      record = JSON.parse(line) as Record<string, any>
    } catch {
      continue
    }
    const params = record.params && typeof record.params === 'object' ? record.params : {}
    const update = params.update && typeof params.update === 'object' ? params.update : {}
    const kind = String(update.sessionUpdate ?? update.session_update ?? '')
    const stableId = String(params?._meta?.eventId ?? `history-${index++}`)

    if (kind === 'user_message_chunk') {
      const text = contentText(update.content)
      if (text) appendHistoricalMessage(timeline, stableId, 'user', text)
      continue
    }

    for (const event of normalizeSessionUpdate(params)) {
      if (event.type === 'text.delta') appendHistoricalMessage(timeline, stableId, 'assistant', event.text)
      else if (event.type === 'thinking.delta') appendHistoricalMessage(timeline, stableId, 'thinking', event.text)
      else if (event.type === 'tool.started' || event.type === 'tool.updated') {
        const previous = tools[event.tool.id]
        tools[event.tool.id] = {
          ...previous,
          ...event.tool,
          startedAt: previous?.startedAt ?? (Number(record.timestamp) ? Number(record.timestamp) * 1000 : event.tool.startedAt),
          completedAt: event.tool.status === 'success' || event.tool.status === 'failed'
            ? (Number(record.timestamp) ? Number(record.timestamp) * 1000 : Date.now())
            : previous?.completedAt,
        }
        if (!previous) timeline.push({ id: `${stableId}-tool`, type: 'tool', toolId: event.tool.id })
      } else if (event.type === 'plan.updated') {
        plan = event.entries
      }
    }
  }

  return { timeline: timeline.slice(-400), tools, plan }
}

async function findSessionPath(sessionId: string): Promise<string | undefined> {
  if (!isValidGrokSessionId(sessionId)) return undefined
  const root = join(grokHome(), 'sessions')
  let groups: string[]
  try { groups = await readdir(root) } catch { return undefined }
  for (const group of groups) {
    const candidate = join(root, group, sessionId)
    try {
      if ((await stat(candidate)).isDirectory()) return candidate
    } catch { /* keep scanning */ }
  }
  return undefined
}

function contentText(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const content = value as { text?: unknown }
  return typeof content.text === 'string' ? content.text : ''
}

function appendHistoricalMessage(
  timeline: TimelineItem[],
  id: string,
  role: 'user' | 'assistant' | 'thinking',
  text: string,
): void {
  for (let index = timeline.length - 1; index >= 0; index -= 1) {
    const item = timeline[index]
    if (item.type === 'message' && item.role === role) {
      item.text += text
      return
    }
    if (item.type === 'message' && item.role === 'user') break
  }
  timeline.push({ id, type: 'message', role, text, streaming: false })
}
