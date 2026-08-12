import type { Task } from '../shared/types.js'

const PLACEHOLDER_TITLES = new Set(['New task', 'New session', 'Welcome', '新建任务', '新会话'])

/**
 * Produce a compact, Unicode-safe title while Grok prepares its generated title.
 * The generated session title replaces this fallback after the first completed turn.
 */
export function deriveTaskTitle(prompt: string): string {
  const normalized = prompt
    .replace(/\r/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .find(Boolean)
    ?.replace(/^#{1,6}\s*/, '')
    .replace(/^(?:[-*•]\s+|\d{1,2}[.、)）]\s*)/, '')
    .replace(/^(?:请(?:你)?(?:帮我|帮忙)?|麻烦你|帮我|你(?:先)?看看|please\s+|could you\s+|can you\s+)/i, '')
    .trim() ?? ''

  const firstThought = normalized.split(/[。！？!?；;]|\s+-\s+/u)[0]?.trim() || normalized
  const codePoints = Array.from(firstThought.replace(/\s+/g, ' '))
  const hasCjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(firstThought)
  const limit = hasCjk ? 24 : 52
  const title = codePoints.slice(0, limit).join('').trim()
  return title || 'New task'
}

export function generatedTaskTitle(value: string | undefined): string | undefined {
  if (!value) return undefined
  const title = value.replace(/\s+/g, ' ').replace(/^['"“”]+|['"“”]+$/g, '').trim()
  if (!title || PLACEHOLDER_TITLES.has(title) || /^[0-9a-f-]{8,}$/i.test(title)) return undefined
  return Array.from(title).slice(0, 64).join('').trim() || undefined
}

export function shouldRefreshAutoTitle(task: Pick<Task, 'title' | 'titleSource' | 'lastPromptPreview'>): boolean {
  if (task.titleSource === 'manual') return false
  if (task.titleSource === 'auto' || PLACEHOLDER_TITLES.has(task.title)) return true
  const prompt = task.lastPromptPreview
  if (!prompt) return false
  return task.title === prompt.slice(0, 48) || task.title === deriveTaskTitle(prompt)
}
