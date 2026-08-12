/**
 * Minimal ACP stdio JSON-RPC client for official `grok agent stdio`.
 * GUI never reimplements the agent loop — only transports messages.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'

export type JsonRpcId = string | number

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export interface AcpPermissionOption {
  optionId: string
  name: string
  kind?: string
}

export interface AcpPermissionRequest {
  requestId?: string
  title: string
  options: AcpPermissionOption[]
  raw: Record<string, unknown>
}

export class AcpSessionReplacedError extends Error {
  readonly code = 'ACP_SESSION_REPLACED'

  constructor() {
    super('ACP session replaced')
    this.name = 'AcpSessionReplacedError'
  }
}

export class AcpClient extends EventEmitter {
  private child?: ChildProcessWithoutNullStreams
  private nextId = 1
  private readonly pending = new Map<JsonRpcId, Pending>()
  private permissionHandler?: (req: AcpPermissionRequest) => Promise<string | null>
  private expectedExit = false

  constructor(
    private readonly options: {
      command: string
      args: string[]
      cwd: string
      env?: NodeJS.ProcessEnv
      requestTimeoutMs?: number
    },
  ) {
    super()
  }

  setPermissionHandler(handler: (req: AcpPermissionRequest) => Promise<string | null>): void {
    this.permissionHandler = handler
  }

  get isRunning(): boolean {
    return Boolean(this.child && !this.child.killed && this.child.exitCode === null)
  }

  async start(): Promise<void> {
    if (this.isRunning) return
    this.expectedExit = false
    const child = spawn(this.options.command, this.options.args, {
      cwd: this.options.cwd,
      env: { ...process.env, ...this.options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) this.emit('stderr', line)
      }
    })

    const rl = createInterface({ input: child.stdout })
    rl.on('line', line => this.onLine(line))

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        cleanup()
        reject(error)
      }
      const onSpawn = () => {
        cleanup()
        resolve()
      }
      const cleanup = () => {
        child.off('error', onError)
        child.off('spawn', onSpawn)
      }
      child.once('error', onError)
      child.once('spawn', onSpawn)
      // Some Node versions emit spawn immediately
      if (child.pid) {
        cleanup()
        resolve()
      }
    })

    child.on('exit', (code, signal) => {
      this.rejectAll(new Error(`Grok agent exited (code=${code} signal=${signal})`))
      this.child = undefined
      this.emit('exit', { code, signal, expected: this.expectedExit })
    })
    child.on('error', error => {
      this.rejectAll(error)
      this.emit('transportError', error)
    })
  }

  async initialize(): Promise<Record<string, unknown>> {
    const result = await this.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'grok-workbench', version: '0.1.0' },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
    })
    return (result && typeof result === 'object' ? result : {}) as Record<string, unknown>
  }

  async authenticate(methodId: string): Promise<Record<string, unknown>> {
    const result = await this.request('authenticate', { methodId })
    return (result && typeof result === 'object' ? result : {}) as Record<string, unknown>
  }

  async newSession(cwd: string): Promise<string> {
    const result = await this.request('session/new', { cwd, mcpServers: [] }) as {
      sessionId?: string
    }
    if (!result?.sessionId) throw new Error('session/new did not return sessionId')
    return result.sessionId
  }

  async loadSession(cwd: string, sessionId: string): Promise<string> {
    const result = await this.request('session/load', { cwd, sessionId, mcpServers: [] }) as {
      sessionId?: string
    }
    return result?.sessionId ?? sessionId
  }

  /**
   * Grok live model switch (Codeg: session/set_model + _meta.reasoningEffort).
   * Effort values: low | medium | high | xhigh.
   */
  async setModel(
    sessionId: string,
    modelId: string,
    reasoningEffort?: string,
  ): Promise<unknown> {
    const params: Record<string, unknown> = {
      sessionId,
      modelId,
    }
    if (reasoningEffort) {
      params._meta = { reasoningEffort }
    }
    return this.request('session/set_model', params, 30_000)
  }

  async prompt(sessionId: string, text: string, timeoutMs = 30 * 60_000): Promise<unknown> {
    return this.request(
      'session/prompt',
      {
        sessionId,
        prompt: [{ type: 'text', text }],
      },
      timeoutMs,
    )
  }

  cancel(sessionId: string): void {
    void this.notify('session/cancel', { sessionId })
  }

  async close(): Promise<void> {
    this.expectedExit = true
    this.rejectAll(new AcpSessionReplacedError())
    const child = this.child
    if (!child) return
    try {
      child.stdin.end()
    } catch { /* ignore */ }
    await new Promise<void>(resolve => {
      const done = () => resolve()
      child.once('exit', done)
      setTimeout(() => {
        try {
          child.kill()
        } catch { /* ignore */ }
        done()
      }, 1500)
    })
    this.child = undefined
  }

  private async request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown> {
    if (!this.child?.stdin.writable) throw new Error('ACP process is not running')
    const id = this.nextId++
    const message = { jsonrpc: '2.0', id, method, params }
    const ms = timeoutMs ?? this.options.requestTimeoutMs ?? 30_000
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`ACP request timeout: ${method}`))
      }, ms)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.child!.stdin.write(`${JSON.stringify(message)}\n`, error => {
          if (!error) return
          const pending = this.pending.get(id)
          if (!pending) return
          this.pending.delete(id)
          clearTimeout(pending.timer)
          pending.reject(error)
        })
      } catch (error) {
        this.pending.delete(id)
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private async notify(method: string, params?: unknown): Promise<void> {
    if (!this.child?.stdin.writable) return
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
  }

  private onLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(trimmed) as Record<string, unknown>
    } catch {
      this.emit('protocolError', `Invalid JSON: ${trimmed.slice(0, 200)}`)
      return
    }

    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
      const pending = this.pending.get(msg.id as JsonRpcId)
      if (!pending) return
      this.pending.delete(msg.id as JsonRpcId)
      clearTimeout(pending.timer)
      if (msg.error) {
        const err = msg.error as { message?: string }
        pending.reject(new Error(err.message ?? JSON.stringify(msg.error)))
      } else {
        pending.resolve(msg.result)
      }
      return
    }

    if (typeof msg.method === 'string') {
      // JSON-RPC *request* from agent (has id, expects response)
      if (msg.id !== undefined && msg.result === undefined && msg.error === undefined) {
        if (msg.method === 'session/request_permission' || msg.method === 'session/requestPermission') {
          void this.handlePermission(msg)
          return
        }
        // Grok plan-mode exit gate (Codeg: plan_approval.rs)
        if (
          msg.method === '_x.ai/exit_plan_mode'
          || msg.method === 'x.ai/exit_plan_mode'
          || msg.method.endsWith('exit_plan_mode')
        ) {
          void this.handleExitPlanMode(msg)
          return
        }
        // Grok / agents may use session/request_user_input style methods
        if (
          msg.method === 'session/request_user_input'
          || msg.method.includes('ask_user')
          || msg.method.includes('user_question')
        ) {
          void this.handleUserQuestion(msg)
          return
        }
      }
      this.emit('notification', msg)
    }
  }

  /**
   * Reply to Grok `_x.ai/exit_plan_mode` (Codeg-compatible wire format).
   * outcome: approved | abandoned | keep_planning
   */
  private async handleExitPlanMode(msg: Record<string, unknown>): Promise<void> {
    const id = msg.id as JsonRpcId | undefined
    const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>
    const planMarkdown = String(params.planContent ?? params.plan_content ?? params.plan ?? '')
    const toolCallId = String(params.toolCallId ?? params.tool_call_id ?? '')
    const approvalId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

    type Answer = { decision: 'approve' | 'request_changes' | 'abandon'; feedback?: string }
    const answer = await new Promise<Answer>(resolve => {
      this.emit('planApproval', {
        approvalId,
        toolCallId,
        planMarkdown,
        resolve: (a: Answer) => resolve(a),
      })
    })

    if (id === undefined || !this.child?.stdin.writable) return
    const outcome = answer.decision === 'approve'
      ? 'approved'
      : answer.decision === 'abandon'
        ? 'abandoned'
        : 'keep_planning'
    const payload = {
      jsonrpc: '2.0',
      id,
      result: {
        outcome,
        feedback: (answer.feedback ?? '').trim().slice(0, 16_384),
      },
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  private async handleUserQuestion(msg: Record<string, unknown>): Promise<void> {
    const id = msg.id as JsonRpcId | undefined
    const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>
    const optionsRaw = Array.isArray(params.options) ? params.options : []
    const options: AcpPermissionOption[] = optionsRaw.map((item, index) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      return {
        optionId: String(o.optionId ?? o.option_id ?? o.id ?? `opt-${index}`),
        name: String(o.name ?? o.label ?? o.text ?? `Option ${index + 1}`),
      }
    })
    const title = String(params.title ?? params.question ?? params.message ?? 'Question from Grok')
    const questionId = `q-${Date.now()}`
    let optionId: string | null = null
    try {
      optionId = await new Promise<string | null>(resolve => {
        this.emit('userQuestion', {
          questionId,
          title,
          options,
          resolve: (v: string | null) => resolve(v),
        })
      })
    } catch {
      optionId = null
    }
    if (id === undefined || !this.child?.stdin.writable) return
    const payload = {
      jsonrpc: '2.0',
      id,
      result: optionId
        ? { optionId, selected: [optionId], answers: [optionId] }
        : { cancelled: true },
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  private async handlePermission(msg: Record<string, unknown>): Promise<void> {
    const id = msg.id as JsonRpcId | undefined
    const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>
    const optionsRaw = Array.isArray(params.options) ? params.options : []
    const options: AcpPermissionOption[] = optionsRaw.map((item, index) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      return {
        optionId: String(o.optionId ?? o.option_id ?? o.id ?? `opt-${index}`),
        name: String(o.name ?? o.label ?? o.optionId ?? `Option ${index + 1}`),
        kind: typeof o.kind === 'string' ? o.kind : undefined,
      }
    })
    const title = String(
      params.title
      ?? params.message
      ?? params.toolName
      ?? 'Permission required',
    )
    const request: AcpPermissionRequest = {
      requestId: id !== undefined ? String(id) : undefined,
      title,
      options,
      raw: params,
    }
    let optionId: string | null = null
    try {
      optionId = this.permissionHandler
        ? await this.permissionHandler(request)
        : null
    } catch {
      optionId = null
    }
    if (id === undefined || !this.child?.stdin.writable) return
    const result = optionId
      ? { outcome: { outcome: 'selected', optionId } }
      : { outcome: { outcome: 'cancelled' } }
    // Also try flat shape some agents accept
    const payload = {
      jsonrpc: '2.0',
      id,
      result: optionId
        ? { optionId, ...result }
        : { cancelled: true, ...result },
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  private rejectAll(error: Error): void {
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }
}
