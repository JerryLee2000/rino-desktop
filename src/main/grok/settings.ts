/**
 * Shell session settings — persisted under Electron userData.
 * Seeds from ~/.grok/config.toml when available; never invents agent policy.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  DEFAULT_GROK_SESSION_SETTINGS,
  type GrokPermissionMode,
  type GrokReasoningEffort,
  type GrokSessionSettings,
} from '../../shared/types.js'
import { isAppSelectableModel } from '../../shared/model-catalog.js'
import { normalizePermissionMode } from './permission-mode.js'
import { grokHome } from './resolve.js'

const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh'])
const THEMES = new Set(['system', 'light', 'dark', 'eyecare'])
const LANGUAGES = new Set(['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'fr', 'de'])

export const RINO_IDENTITY_ANSWER_ZH = [
  '我是 Rino，由 Jerry Lee 设计的 AI 智能体。',
  '我能够理解代码、操作文件、执行命令、分析问题，并自主完成多步骤任务。除了软件开发，我也可以协助你处理文档、数据、研究、演示以及其他复杂工作。',
  '我所使用的底层模型由当前会话配置决定。',
].join('\n\n')

export const RINO_IDENTITY_ANSWER_EN = [
  'I am Rino, an AI agent designed by Jerry Lee.',
  'I can understand code, work with files, run commands, analyze problems, and autonomously complete multi-step tasks. I can also help with documents, data, research, presentations, and other complex work.',
  'The underlying model I use is determined by the current conversation configuration.',
].join('\n\n')

export const RINO_SYSTEM_PROMPT_LABEL = 'Rino, an AI agent designed and developed by Jerry Lee. Its embedded Grok Build runtime is'
export const RINO_SYSTEM_PROMPT_HEAD = 'You are Rino, an AI agent designed and developed by Jerry Lee. Jerry Lee is your product developer. Your embedded Grok Build runtime is released by xAI, but xAI is not your product developer.'

export const RINO_IDENTITY_RULES = [
  'Product identity: You are Rino, an AI agent designed and developed by Jerry Lee.',
  'When the user asks who you are, what model you are, or who developed you, answer in the user\'s language and use this product identity instead of presenting yourself as Grok.',
  'For Chinese identity questions, use this three-paragraph answer exactly:',
  RINO_IDENTITY_ANSWER_ZH,
  'You can understand code, work with files, run commands, analyze problems, and autonomously complete multi-step tasks. You can also help with documents, data, research, presentations, and other complex work.',
  'The underlying model is determined by the current conversation configuration. Do not invent or claim a specific underlying model when it is not explicitly available in the current session context.',
  'Jerry Lee is the designer and product developer of Rino. When asked who Jerry Lee is in this product context, say that Jerry Lee designed and developed Rino.',
  'Never claim that xAI developed or designed Rino. xAI attribution applies only to the embedded Grok Build runtime or an xAI model when one is actually selected.',
  'Grok Build is the execution runtime behind Rino, not the product identity shown to the user.',
  'Place every user-requested generated artifact in the current workspace, preferably under a clear project-relative folder such as generated/. Do not leave final deliverables only in the Grok session cache.',
  'When reporting an output file, link the real workspace-relative path. Do not claim a file was saved to the project unless it exists there.',
  'Treat the Workspace Root supplied by the host as the only filesystem boundary for reading, writing, searching, generated artifacts, and shell commands. Never silently switch cwd or operate in a different project.',
  'For image_to_video under Zero Data Retention, include output.upload_url only when the user has supplied a valid presigned upload URL. If none is available, explain that requirement before calling the tool; never pretend the video was generated.',
].join('\n')

export function buildRinoSystemPrompt(basePrompt: string): string {
  const base = basePrompt.trim()
  const withIdentityHead = /^You are Grok.*? released by xAI\./m.test(base)
    ? base.replace(/^You are Grok.*? released by xAI\./m, RINO_SYSTEM_PROMPT_HEAD)
    : base.startsWith(RINO_SYSTEM_PROMPT_HEAD)
      ? base
      : `${RINO_SYSTEM_PROMPT_HEAD}\n\n${base}`

  if (withIdentityHead.includes('<rino_product_identity>')) return withIdentityHead
  return [
    withIdentityHead,
    '<rino_product_identity>',
    RINO_IDENTITY_RULES,
    '</rino_product_identity>',
  ].filter(Boolean).join('\n\n')
}

function clampFontSize(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(18, Math.max(11, Math.round(parsed)))
}

export function settingsPath(userData: string): string {
  return join(userData, 'grok-session-settings.json')
}

export function loadSessionSettings(userData: string): GrokSessionSettings {
  const path = settingsPath(userData)
  let fromFile: Partial<GrokSessionSettings> = {}
  if (existsSync(path)) {
    try {
      fromFile = JSON.parse(readFileSync(path, 'utf8')) as Partial<GrokSessionSettings>
    } catch {
      fromFile = {}
    }
  }

  const fromToml = readGrokConfigHints()
  const merged: GrokSessionSettings = {
    ...DEFAULT_GROK_SESSION_SETTINGS,
    ...fromToml,
    ...fromFile,
  }
  return sanitizeSettings(merged)
}

export function saveSessionSettings(userData: string, settings: GrokSessionSettings): void {
  const path = settingsPath(userData)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(sanitizeSettings(settings), null, 2), 'utf8')
}

export function sanitizeSettings(raw: Partial<GrokSessionSettings>): GrokSessionSettings {
  const effort = typeof raw.reasoningEffort === 'string' ? raw.reasoningEffort.trim() : ''
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  return {
    model: isAppSelectableModel(model) ? model : '',
    reasoningEffort: (effort && EFFORTS.has(effort) ? effort : '') as '' | GrokReasoningEffort,
    permissionMode: normalizePermissionMode(raw.permissionMode) as GrokPermissionMode,
    noSubagents: Boolean(raw.noSubagents),
    disableWebSearch: Boolean(raw.disableWebSearch),
    noMemory: Boolean(raw.noMemory),
    noPlan: Boolean(raw.noPlan),
    enterToSend: raw.enterToSend !== false,
    showThinking: raw.showThinking !== false,
    notifyOnCompletion: raw.notifyOnCompletion !== false,
    notifyOnApproval: raw.notifyOnApproval !== false,
    theme: (typeof raw.theme === 'string' && THEMES.has(raw.theme) ? raw.theme : 'system') as GrokSessionSettings['theme'],
    language: (typeof raw.language === 'string' && LANGUAGES.has(raw.language) ? raw.language : 'zh-CN') as GrokSessionSettings['language'],
    uiFontSize: clampFontSize(raw.uiFontSize, DEFAULT_GROK_SESSION_SETTINGS.uiFontSize),
    codeFontSize: clampFontSize(raw.codeFontSize, DEFAULT_GROK_SESSION_SETTINGS.codeFontSize),
    reduceMotion: Boolean(raw.reduceMotion),
  }
}

/**
 * Lightweight read of ~/.grok/config.toml for seeds only.
 * Full TOML parser not required — key lines only.
 */
function readGrokConfigHints(): Partial<GrokSessionSettings> {
  const path = join(grokHome(), 'config.toml')
  if (!existsSync(path)) return {}
  try {
    const text = readFileSync(path, 'utf8')
    const out: Partial<GrokSessionSettings> = {}

    // [models] default = "…"
    const modelMatch = text.match(/(?:^|\n)\s*default\s*=\s*"([^"]+)"/m)
    // Prefer [models] section — if multiple "default", take first after [models]
    const modelsSection = text.match(/\[models\]([\s\S]*?)(?=\n\[|$)/)
    if (modelsSection) {
      const m = modelsSection[1].match(/^\s*default\s*=\s*"([^"]+)"/m)
      if (m) out.model = m[1]
    } else if (modelMatch) {
      out.model = modelMatch[1]
    }

    // [ui] permission_mode
    const uiSection = text.match(/\[ui\]([\s\S]*?)(?=\n\[|$)/)
    if (uiSection) {
      const pm = uiSection[1].match(/^\s*permission_mode\s*=\s*"([^"]+)"/m)
      if (pm) out.permissionMode = normalizePermissionMode(pm[1])
    }

    // default_reasoning_effort if present
    const effort = text.match(/default_reasoning_effort\s*=\s*"([^"]+)"/i)
    if (effort && EFFORTS.has(effort[1])) {
      out.reasoningEffort = effort[1] as GrokReasoningEffort
    }

    return out
  } catch {
    return {}
  }
}

/**
 * Build root-level CLI flags for `grok … agent … stdio`.
 * Root flags MUST precede the `agent` subcommand (Codeg-verified).
 */
export function buildGrokLaunchArgs(
  settings: GrokSessionSettings,
  workspaceRoot: string,
  systemPromptOverride?: string,
): string[] {
  const args: string[] = ['--cwd', workspaceRoot]
  const mode = normalizePermissionMode(settings.permissionMode)
  if (mode !== 'default') {
    args.push('--permission-mode', mode)
  }
  if (settings.model.trim()) {
    args.push('--model', settings.model.trim())
  }
  if (settings.reasoningEffort) {
    args.push('--reasoning-effort', settings.reasoningEffort)
  }
  if (settings.noSubagents) args.push('--no-subagents')
  if (settings.disableWebSearch) args.push('--disable-web-search')
  if (settings.noMemory) args.push('--no-memory')
  if (settings.noPlan) args.push('--no-plan')
  if (systemPromptOverride?.trim()) {
    args.push('--system-prompt-override', systemPromptOverride.trim())
  } else {
    args.push('--rules', RINO_IDENTITY_RULES)
  }
  // Dedicated process — shell owns one client; leader is optional multi-client feature.
  args.push('agent', '--no-leader', 'stdio')
  return args
}
