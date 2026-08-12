import type { GrokEvent, PlanEntry, ToolCard, ToolStatus } from '../../../shared/types.js'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function textFromContent(value: unknown): string {
  const content = asRecord(value)
  if (typeof content.text === 'string') return content.text
  if (Array.isArray(value)) {
    return value.map(item => {
      const row = asRecord(item)
      return typeof row.text === 'string' ? row.text : ''
    }).join('')
  }
  return ''
}

function mapToolStatus(raw?: string): ToolStatus {
  const s = (raw ?? 'running').toLowerCase()
  if (['completed', 'success', 'succeeded', 'done', 'ok'].includes(s)) return 'success'
  if (['error', 'failed'].includes(s)) return 'failed'
  if (['pending', 'queued'].includes(s)) return 'pending'
  if (['waiting', 'awaiting', 'permission'].includes(s)) return 'waiting'
  return 'running'
}

export function normalizeSessionUpdate(paramsValue: unknown): GrokEvent[] {
  const params = asRecord(paramsValue)
  const update = asRecord(params.update)
  const kind = String(update.sessionUpdate ?? update.session_update ?? '')

  switch (kind) {
    case 'agent_message_chunk': {
      const text = textFromContent(update.content)
      return text ? [{ type: 'text.delta', text }] : []
    }
    case 'agent_thought_chunk': {
      const text = textFromContent(update.content)
      return text ? [{ type: 'thinking.delta', text }] : []
    }
    case 'tool_call':
    case 'tool_call_update': {
      const tool = toolFromUpdate(update)
      return [{
        type: kind === 'tool_call' ? 'tool.started' : 'tool.updated',
        tool,
      }]
    }
    case 'plan': {
      const rawEntries = Array.isArray(update.entries) ? update.entries : []
      const entries: PlanEntry[] = rawEntries.map(item => {
        const entry = asRecord(item)
        return {
          content: String(entry.content ?? entry.text ?? ''),
          priority: typeof entry.priority === 'string' ? entry.priority : undefined,
          status: typeof entry.status === 'string' ? entry.status : undefined,
        }
      })
      return [{ type: 'plan.updated', entries }]
    }
    case 'turn_completed':
      return [{
        type: 'session.completed',
        stopReason: typeof update.stopReason === 'string' ? update.stopReason : undefined,
      }]
    default:
      return []
  }
}

function toolFromUpdate(update: Record<string, unknown>): ToolCard {
  const id = String(update.toolCallId ?? update.tool_call_id ?? update.id ?? 'unknown')
  const title = String(update.title ?? update.name ?? 'Tool call')
  const status = mapToolStatus(typeof update.status === 'string' ? update.status : undefined)
  const kind = typeof update.kind === 'string' ? update.kind : undefined
  const rawInput = update.rawInput ?? update.raw_input
  const rawOutput = update.rawOutput ?? update.raw_output
  const summary = summarize(rawOutput ?? rawInput)
  const paths = extractPaths(title, rawInput, rawOutput)
  return {
    id,
    type: kind ?? 'tool',
    title,
    status,
    kind,
    summary,
    paths: paths.length ? paths : undefined,
    details: {
      input: rawInput,
      output: rawOutput,
    },
    startedAt: Date.now(),
  }
}

function extractPaths(...blobs: unknown[]): string[] {
  const found = new Set<string>()
  const re = /(?:^|[\s`"'(=])((?:[A-Za-z]:)?(?:[^\s`"'<>|*?]{1,200}\.[A-Za-z0-9]{1,12}))/g
  for (const blob of blobs) {
    if (blob == null) continue
    const text = typeof blob === 'string' ? blob : (() => {
      try { return JSON.stringify(blob) } catch { return String(blob) }
    })()
    let m: RegExpExecArray | null
    const local = new RegExp(re.source, 'g')
    while ((m = local.exec(text)) !== null) {
      const p = m[1].replace(/\\/g, '/')
      if (p.includes('node_modules') || p.includes('://')) continue
      found.add(p)
    }
  }
  return [...found].slice(0, 8)
}

function summarize(value: unknown): string | undefined {
  if (value == null) return undefined
  const text = typeof value === 'string' ? value : (() => {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  })()
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return undefined
  return flat.length > 160 ? `${flat.slice(0, 160)}…` : flat
}
