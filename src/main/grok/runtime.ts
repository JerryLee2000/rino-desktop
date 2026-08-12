/**
 * GrokRuntime — single integration surface over official Grok Build.
 * Does not reimplement agent loop / tools / skills / MCP.
 */
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'

import type {
  GrokEvent,
  GrokSessionSettings,
  PermissionPrompt,
  PlanApprovalDecision,
  PlanApprovalPrompt,
  UserQuestionPrompt,
} from '../../shared/types.js'
import { DEFAULT_GROK_SESSION_SETTINGS } from '../../shared/types.js'
import { AcpClient } from './acp/client.js'
import { normalizeSessionUpdate } from './acp/normalize.js'
import { authJsonPath, grokHome, resolveGrokCommand } from './resolve.js'
import { buildGrokLaunchArgs, buildRinoSystemPrompt, RINO_SYSTEM_PROMPT_LABEL } from './settings.js'
import { readSessionPlanMarkdown, readSessionSystemPrompt } from './sessions.js'

export type PlanApprovalResolve = (answer: {
  decision: PlanApprovalDecision
  feedback?: string
}) => void
export type UserQuestionResolve = (optionId: string | null) => void

export class GrokRuntime extends EventEmitter {
  private client?: AcpClient
  private sessionId?: string
  private activeTurn = false
  private loadingSession = false
  private settings: GrokSessionSettings = { ...DEFAULT_GROK_SESSION_SETTINGS }
  private authVerified = false
  private authMethod?: string
  private authError?: string

  constructor(private workspacePath: string) {
    super()
  }

  get activeSessionId(): string | undefined {
    return this.sessionId
  }

  get workspaceRoot(): string {
    return this.workspacePath
  }

  get isBusy(): boolean {
    return this.activeTurn
  }

  get isAuthenticated(): boolean {
    return this.authVerified
  }

  get authenticationMethod(): string | undefined {
    return this.authMethod
  }

  get authenticationError(): string | undefined {
    return this.authError
  }

  markAuthenticationInvalid(error: string): void {
    this.authVerified = false
    this.authError = error
  }

  get currentSettings(): GrokSessionSettings {
    return this.settings
  }

  setSettings(settings: GrokSessionSettings): void {
    this.settings = settings
  }

  async connect(savedSessionId?: string, settings?: GrokSessionSettings): Promise<string> {
    if (settings) this.settings = settings
    this.authVerified = false
    this.authMethod = undefined
    this.authError = undefined
    await mkdir(this.workspacePath, { recursive: true })
    if (this.client) {
      await this.client.close().catch(() => undefined)
      this.client = undefined
    }

    const command = resolveGrokCommand()
    // Root flags BEFORE subcommand (Codeg-verified against Grok 0.2.x).
    // Do NOT invent --always-approve; honor user settings / ~/.grok/config only.
    const persistedPrompt = savedSessionId
      ? await readSessionSystemPrompt(this.workspacePath, savedSessionId)
      : undefined
    const systemPromptOverride = persistedPrompt ? buildRinoSystemPrompt(persistedPrompt) : undefined
    const args = buildGrokLaunchArgs(this.settings, this.workspacePath, systemPromptOverride)
    // Env override still wins for automation (maps like Codeg GROK_PERMISSION_MODE).
    if (process.env.GROK_PERMISSION_MODE?.trim() && !args.includes('--permission-mode')) {
      const idx = args.indexOf('agent')
      const mode = process.env.GROK_PERMISSION_MODE.trim()
      if (idx >= 0) {
        args.splice(idx, 0, '--permission-mode', mode)
      }
    }

    const client = new AcpClient({
      command,
      args,
      cwd: this.workspacePath,
      env: {
        GROK_SYSTEM_PROMPT_LABEL: RINO_SYSTEM_PROMPT_LABEL,
        GROK_HOME: grokHome(),
      },
      requestTimeoutMs: 45_000,
    })
    this.client = client

    client.on('stderr', line => this.emit('stderr', line))
    client.on('transportError', error => {
      this.emit('stderr', `ACP transport: ${error instanceof Error ? error.message : String(error)}`)
    })
    client.on('notification', message => {
      const notification = message as { method: string; params?: unknown }
      if (
        notification.method === 'session/update'
        || notification.method === '_x.ai/session/update'
      ) {
        if (this.loadingSession) return
        for (const event of normalizeSessionUpdate(notification.params)) {
          if (event.type === 'session.completed') continue
          this.emit('event', event satisfies GrokEvent)
        }
      }
    })
    client.on('exit', info => {
      const sessionId = this.sessionId
      const wasBusy = this.activeTurn
      this.sessionId = undefined
      this.activeTurn = false
      this.emit('disconnect', { ...info, sessionId, wasBusy })
    })
    client.setPermissionHandler(async req => {
      const prompt: PermissionPrompt = {
        requestId: req.requestId ?? `perm-${Date.now()}`,
        title: req.title,
        options: req.options,
        toolName: permissionText(req.raw.toolName ?? req.raw.tool_name),
        detail: permissionDetail(req.raw),
      }
      return new Promise<string | null>(resolve => {
        this.emit('permission', prompt, resolve)
      })
    })

    client.on('planApproval', (payload: {
      approvalId: string
      toolCallId: string
      planMarkdown: string
      sessionId?: string
      resolve: PlanApprovalResolve
    }) => {
      void this.emitPlanApproval(payload)
    })
    client.on('userQuestion', (payload: {
      questionId: string
      title: string
      options: Array<{ optionId: string; name: string }>
      resolve: UserQuestionResolve
    }) => {
      const prompt: UserQuestionPrompt = {
        questionId: payload.questionId,
        title: payload.title,
        options: payload.options,
      }
      this.emit('userQuestion', prompt, payload.resolve)
    })

    await client.start()
    this.emit('event', {
      type: 'status',
      text: `Launch: ${command} ${args.join(' ')}`,
    } satisfies GrokEvent)

    const init = await client.initialize()
    const methods = Array.isArray((init as { authMethods?: unknown }).authMethods)
      ? (init as { authMethods: Array<{ id: string }> }).authMethods
      : []
    const defaultMethodId = typeof (init as { _meta?: { defaultAuthMethodId?: unknown } })._meta?.defaultAuthMethodId === 'string'
      ? (init as { _meta: { defaultAuthMethodId: string } })._meta.defaultAuthMethodId
      : undefined
    const selected = selectGrokAuthenticationMethod(methods, {
      hasCachedToken: existsSync(authJsonPath()),
      hasApiKey: Boolean(process.env.XAI_API_KEY?.trim()),
      defaultMethodId,
    })
    if (selected) {
      try {
        await client.authenticate(selected.id)
        this.authVerified = true
        this.authMethod = selected.id
      } catch (error) {
        this.authError = error instanceof Error ? error.message : String(error)
        throw new Error(`Authentication handshake failed: ${this.authError}`)
      }
    }

    if (savedSessionId) {
      this.loadingSession = true
      try {
        this.sessionId = await client.loadSession(this.workspacePath, savedSessionId)
        await this.applyModelPrefs()
        return this.sessionId
      } catch (error) {
        this.emit('event', {
          type: 'status',
          text: `Could not resume session; starting new (${error instanceof Error ? error.message : error})`,
        } satisfies GrokEvent)
      } finally {
        this.loadingSession = false
      }
    }

    this.sessionId = await client.newSession(this.workspacePath)
    await this.applyModelPrefs()
    return this.sessionId
  }

  /** Live model / effort switch via ACP session/set_model (Codeg-verified). */
  async setModel(modelId: string, reasoningEffort?: string): Promise<void> {
    if (!this.client || !this.sessionId) {
      throw new Error('Grok runtime is not connected')
    }
    await this.client.setModel(this.sessionId, modelId, reasoningEffort || undefined)
    this.emit('event', {
      type: 'model.changed',
      modelId,
      reasoningEffort: reasoningEffort || undefined,
    } satisfies GrokEvent)
  }

  private async applyModelPrefs(): Promise<void> {
    if (!this.client || !this.sessionId) return
    const model = this.settings.model.trim()
    const effort = this.settings.reasoningEffort || undefined
    // Launch flags already set birth model; re-apply live for effort + explicit override.
    if (!model && !effort) return
    try {
      // If only effort: still need a modelId — use launch model or skip
      if (model) {
        await this.client.setModel(this.sessionId, model, effort)
        this.emit('event', {
          type: 'model.changed',
          modelId: model,
          reasoningEffort: effort,
        } satisfies GrokEvent)
      }
    } catch (error) {
      this.emit('event', {
        type: 'runtime.error',
        title: 'Model configuration failed',
        message: 'The selected model could not be activated for this task.',
        detail: error instanceof Error ? error.message : String(error),
        errorKind: 'model',
        recoverable: true,
      } satisfies GrokEvent)
    }
  }

  private async emitPlanApproval(payload: {
    approvalId: string
    toolCallId: string
    planMarkdown: string
    sessionId?: string
    resolve: PlanApprovalResolve
  }): Promise<void> {
    let planMarkdown = payload.planMarkdown
    if (!planMarkdown.trim()) {
      // Grok often leaves planContent null — body lives on disk as plan.md
      const sid = payload.sessionId || this.sessionId
      if (sid) {
        const fromDisk = await readSessionPlanMarkdown(this.workspacePath, sid)
        if (fromDisk) planMarkdown = fromDisk
      }
    }
    const prompt: PlanApprovalPrompt = {
      approvalId: payload.approvalId,
      toolCallId: payload.toolCallId || undefined,
      planMarkdown,
    }
    this.emit('planApproval', prompt, payload.resolve)
  }

  async send(text: string): Promise<void> {
    if (!this.client || !this.sessionId) {
      throw new Error('Grok runtime is not connected')
    }
    if (this.activeTurn) throw new Error('A turn is already running')
    this.activeTurn = true
    try {
      const response = await this.client.prompt(this.sessionId, text, 30 * 60_000)
      const stopReason = response && typeof response === 'object'
        ? (response as { stopReason?: string }).stopReason
        : undefined
      this.emit('event', {
        type: 'session.completed',
        stopReason: typeof stopReason === 'string' ? stopReason : undefined,
      } satisfies GrokEvent)
    } finally {
      this.activeTurn = false
    }
  }

  cancel(): void {
    if (!this.client || !this.sessionId) return
    this.client.cancel(this.sessionId)
  }

  async close(): Promise<void> {
    const client = this.client
    this.client = undefined
    this.sessionId = undefined
    this.activeTurn = false
    this.authVerified = false
    if (client) await client.close().catch(() => undefined)
  }
}

export function selectGrokAuthenticationMethod(
  methods: Array<{ id: string }>,
  credentials: { hasCachedToken: boolean; hasApiKey: boolean; defaultMethodId?: string },
): { id: string } | undefined {
  const available = (method: { id: string } | undefined): method is { id: string } => {
    if (!method) return false
    if (method.id === 'cached_token') return credentials.hasCachedToken
    if (method.id === 'xai.api_key') return credentials.hasApiKey
    return false
  }

  // Grok Build declares the authoritative authentication priority in initialize._meta.
  // In particular, cached OAuth intentionally overrides XAI_API_KEY when both exist.
  const declaredDefault = methods.find(method => method.id === credentials.defaultMethodId)
  if (available(declaredDefault)) return declaredDefault

  if (credentials.hasCachedToken) {
    const cachedToken = methods.find(method => method.id === 'cached_token')
    if (cachedToken) return cachedToken
  }
  if (credentials.hasApiKey) {
    const apiKey = methods.find(method => method.id === 'xai.api_key')
    if (apiKey) return apiKey
  }
  return undefined
}

function permissionText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function permissionDetail(raw: Record<string, unknown>): string | undefined {
  for (const key of ['command', 'description', 'detail', 'reason', 'message']) {
    const value = permissionText(raw[key])
    if (value) return value
  }
  const toolCall = raw.toolCall ?? raw.tool_call
  if (toolCall && typeof toolCall === 'object') {
    const record = toolCall as Record<string, unknown>
    for (const key of ['command', 'description', 'title', 'content']) {
      const value = permissionText(record[key])
      if (value && value !== permissionText(raw.title)) return value
    }
  }
  return undefined
}
