import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { copyFile, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import type { GrokCoreUpdateChannel, GrokCoreUpdateState } from '../../shared/types.js'
import { managedGrokCommand, resolveGrokCommand } from './resolve.js'

const execFileAsync = promisify(execFile)
const DEFAULT_STATE: GrokCoreUpdateState = {
  updateAvailable: false,
  channel: 'stable',
  autoUpdate: true,
  status: 'idle',
}

interface OfficialUpdateCheck {
  currentVersion?: string
  latestVersion?: string
  updateAvailable?: boolean
  installer?: string
  channel?: string
  autoUpdate?: boolean
  error?: string | null
}

export class GrokCoreUpdater {
  private state: GrokCoreUpdateState
  private operation?: Promise<GrokCoreUpdateState>
  private rollbackInfo?: { backupPath?: string; hadManagedKernel: boolean }

  constructor(private userDataPath: string) {
    this.state = loadState(this.statePath())
  }

  snapshot(): GrokCoreUpdateState {
    return { ...this.state }
  }

  async configure(patch: { autoUpdate?: boolean; channel?: GrokCoreUpdateChannel }): Promise<GrokCoreUpdateState> {
    this.state = {
      ...this.state,
      autoUpdate: typeof patch.autoUpdate === 'boolean' ? patch.autoUpdate : this.state.autoUpdate,
      channel: patch.channel === 'alpha' || patch.channel === 'stable' ? patch.channel : this.state.channel,
      error: undefined,
    }
    await this.persist()
    return this.snapshot()
  }

  async check(): Promise<GrokCoreUpdateState> {
    if (this.operation) return this.operation
    const operation = this.runCheck()
    this.operation = operation
    try { return await operation } finally { if (this.operation === operation) this.operation = undefined }
  }

  async update(): Promise<GrokCoreUpdateState> {
    if (this.operation) return this.operation
    const operation = this.runUpdate()
    this.operation = operation
    try { return await operation } finally { if (this.operation === operation) this.operation = undefined }
  }

  private async runCheck(): Promise<GrokCoreUpdateState> {
    this.state = { ...this.state, status: 'checking', error: undefined, message: 'Checking the official Grok Build channel…' }
    try {
      const command = resolveGrokCommand()
      const channelFlag = this.state.channel === 'alpha' ? '--alpha' : '--stable'
      const result = await execute(command, ['update', '--check', '--json', channelFlag], this.updateEnvironment(), 45_000)
      if (!result.ok) throw new Error((result.stderr || result.stdout || 'Official update check failed').trim())
      const parsed = parseOfficialUpdateCheck(result.stdout || result.stderr)
      if (parsed.error) throw new Error(parsed.error)
      const currentVersion = parsed.currentVersion || await executableVersion(command)
      this.state = {
        ...this.state,
        currentVersion,
        latestVersion: parsed.latestVersion || currentVersion,
        updateAvailable: Boolean(parsed.updateAvailable),
        source: commandSource(command),
        status: 'idle',
        lastCheckedAt: new Date().toISOString(),
        message: parsed.updateAvailable
          ? `Grok Build ${parsed.latestVersion} is available.`
          : `Grok Build ${currentVersion} is up to date.`,
        error: undefined,
      }
      await this.persist()
      return this.snapshot()
    } catch (error) {
      this.state = {
        ...this.state,
        status: 'error',
        error: errorMessage(error),
        message: 'Could not check the official Grok Build update channel.',
        lastCheckedAt: new Date().toISOString(),
      }
      await this.persist()
      return this.snapshot()
    }
  }

  private async runUpdate(): Promise<GrokCoreUpdateState> {
    let checkState = this.state
    if (!checkState.latestVersion || checkState.status === 'error') checkState = await this.runCheck()
    if (checkState.status === 'error') return checkState
    if (!checkState.updateAvailable) return { ...checkState, message: 'The Grok Build kernel is already up to date.' }

    const command = resolveGrokCommand()
    const managed = managedGrokCommand()
    if (!managed) {
      this.state = { ...this.state, status: 'error', error: 'Rino user data is unavailable.', message: 'Could not prepare an isolated Grok Build kernel.' }
      return this.snapshot()
    }

    const backupPath = join(this.userDataPath, 'grok-core', 'backups', `${safeVersion(this.state.currentVersion || 'previous')}-${Date.now()}`, basenameForPlatform())
    let hadManagedKernel = false
    try {
      hadManagedKernel = await isFile(managed)
      const previousCommand = hadManagedKernel ? managed : command
      if (await isFile(previousCommand)) {
        await mkdir(dirname(backupPath), { recursive: true })
        await copyFile(previousCommand, backupPath)
      }
      this.rollbackInfo = {
        backupPath: await isFile(backupPath) ? backupPath : undefined,
        hadManagedKernel,
      }

      this.state = { ...this.state, status: 'updating', error: undefined, message: `Downloading Grok Build ${this.state.latestVersion || ''} from the official ${this.state.channel} channel…` }
      const channelFlag = this.state.channel === 'alpha' ? '--alpha' : '--stable'
      const result = await execute(command, ['update', channelFlag], this.updateEnvironment(), 10 * 60_000)
      if (!result.ok) throw new Error((result.stderr || result.stdout || 'Official updater failed').trim())

      const candidate = await waitForManagedKernel(managed, 20_000)
      const installedVersion = await executableVersion(candidate)
      await validateAcpSurface(candidate)
      if (this.state.latestVersion && installedVersion === this.state.currentVersion) {
        throw new Error(`The official updater completed but the managed kernel remained on ${installedVersion}.`)
      }

      this.state = {
        ...this.state,
        currentVersion: installedVersion,
        latestVersion: installedVersion,
        updateAvailable: false,
        source: 'managed',
        status: 'restarting',
        lastUpdatedAt: new Date().toISOString(),
        lastCheckedAt: new Date().toISOString(),
        message: `Grok Build ${installedVersion} installed. Reconnecting ACP…`,
        error: undefined,
      }
      await this.persist()
      return this.snapshot()
    } catch (error) {
      await this.restorePreviousKernel(managed, {
        backupPath: await isFile(backupPath) ? backupPath : undefined,
        hadManagedKernel,
      }).catch(() => undefined)
      this.rollbackInfo = undefined
      this.state = {
        ...this.state,
        status: 'error',
        error: errorMessage(error),
        message: 'The Grok Build update failed. Rino kept the previous kernel.',
      }
      await this.persist()
      return this.snapshot()
    }
  }

  markReady(version?: string): GrokCoreUpdateState {
    this.rollbackInfo = undefined
    this.state = {
      ...this.state,
      currentVersion: version || this.state.currentVersion,
      latestVersion: version || this.state.latestVersion,
      status: 'idle',
      message: version ? `Grok Build ${version} is active.` : 'The updated Grok Build kernel is active.',
      error: undefined,
    }
    void this.persist()
    return this.snapshot()
  }

  markReconnectError(error: unknown): GrokCoreUpdateState {
    this.state = { ...this.state, status: 'error', error: errorMessage(error), message: 'The new kernel was installed, but ACP could not reconnect.' }
    void this.persist()
    return this.snapshot()
  }

  async rollbackAfterReconnectFailure(error: unknown): Promise<GrokCoreUpdateState> {
    const managed = managedGrokCommand()
    const rollback = this.rollbackInfo
    if (!managed || !rollback) return this.markReconnectError(error)
    try {
      await this.restorePreviousKernel(managed, rollback)
      this.rollbackInfo = undefined
      const command = resolveGrokCommand()
      const version = await executableVersion(command)
      await validateAcpSurface(command)
      this.state = {
        ...this.state,
        currentVersion: version,
        latestVersion: this.state.latestVersion,
        updateAvailable: true,
        source: commandSource(command),
        status: 'error',
        error: errorMessage(error),
        message: `The new Grok Build kernel could not reconnect. Rino restored ${version}.`,
      }
      await this.persist()
      return this.snapshot()
    } catch (rollbackError) {
      this.state = {
        ...this.state,
        status: 'error',
        error: `${errorMessage(error)} Rollback also failed: ${errorMessage(rollbackError)}`,
        message: 'The new Grok Build kernel and the automatic rollback both failed.',
      }
      await this.persist()
      return this.snapshot()
    }
  }

  private async restorePreviousKernel(
    managed: string,
    rollback: { backupPath?: string; hadManagedKernel: boolean },
  ): Promise<void> {
    if (!rollback.hadManagedKernel) {
      await rm(managed, { force: true })
      return
    }
    if (!rollback.backupPath || !(await isFile(rollback.backupPath))) {
      throw new Error('The previous managed Grok Build kernel backup is unavailable.')
    }
    await mkdir(dirname(managed), { recursive: true })
    await copyFile(rollback.backupPath, managed)
  }

  private statePath(): string {
    return join(this.userDataPath, 'grok-core', 'update-state.json')
  }

  private updateEnvironment(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      GROK_HOME: join(this.userDataPath, 'grok-core'),
      GROK_DISABLE_AUTOUPDATER: '0',
    }
  }

  private async persist(): Promise<void> {
    const path = this.statePath()
    const temporary = `${path}.${process.pid}.tmp`
    await mkdir(dirname(path), { recursive: true })
    await writeFile(temporary, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8')
    await rm(path, { force: true }).catch(() => undefined)
    await rename(temporary, path)
  }
}

function loadState(path: string): GrokCoreUpdateState {
  try {
    const raw = readFileSync(path, 'utf8')
    const parsed = JSON.parse(raw) as Partial<GrokCoreUpdateState>
    return {
      ...DEFAULT_STATE,
      ...parsed,
      channel: parsed.channel === 'alpha' ? 'alpha' : 'stable',
      autoUpdate: typeof parsed.autoUpdate === 'boolean' ? parsed.autoUpdate : true,
      status: 'idle',
    }
  } catch {
    return { ...DEFAULT_STATE }
  }
}

export function parseOfficialUpdateCheck(text: string): OfficialUpdateCheck {
  const line = text.split(/\r?\n/).map(value => value.trim()).find(value => value.startsWith('{') && value.endsWith('}'))
  if (!line) throw new Error('The official updater returned an invalid response.')
  const parsed = JSON.parse(line) as OfficialUpdateCheck
  return parsed
}

async function execute(command: string, args: string[], env: NodeJS.ProcessEnv, timeout: number): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, env })
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') }
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, stdout: String(failure.stdout || ''), stderr: String(failure.stderr || failure.message || error) }
  }
}

async function executableVersion(command: string): Promise<string> {
  const result = await execute(command, ['--version'], process.env, 15_000)
  if (!result.ok) throw new Error(result.stderr || `Could not run ${command} --version`)
  const match = `${result.stdout}\n${result.stderr}`.match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/)
  if (!match) throw new Error('The installed Grok Build version could not be verified.')
  return match[1]
}

async function validateAcpSurface(command: string): Promise<void> {
  const result = await execute(command, ['agent', '--help'], process.env, 20_000)
  if (!result.ok || !/stdio|agent client protocol|ACP/i.test(`${result.stdout}\n${result.stderr}`)) {
    throw new Error('The downloaded Grok Build binary does not expose the required ACP agent interface.')
  }
}

async function waitForManagedKernel(path: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isFile(path)) return path
    await new Promise(resolvePromise => setTimeout(resolvePromise, 250))
  }
  throw new Error('The official updater did not install the managed Grok Build binary.')
}

async function isFile(path: string): Promise<boolean> {
  try { return (await stat(path)).isFile() } catch { return false }
}

function commandSource(command: string): GrokCoreUpdateState['source'] {
  const normalized = resolve(command).toLowerCase()
  const managed = managedGrokCommand()
  if (managed && normalized === resolve(managed).toLowerCase()) return 'managed'
  if (process.env.RINO_BUNDLED_GROK_COMMAND && normalized === resolve(process.env.RINO_BUNDLED_GROK_COMMAND).toLowerCase()) return 'bundled'
  if (process.env.GROK_COMMAND || process.env.DUAL_AGENT_GROK_COMMAND) return 'override'
  return 'system'
}

function basenameForPlatform(): string {
  return process.platform === 'win32' ? 'grok.exe' : 'grok'
}

function safeVersion(value: string): string {
  return value.replace(/[^0-9A-Za-z._-]+/g, '-').slice(0, 80) || 'previous'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
