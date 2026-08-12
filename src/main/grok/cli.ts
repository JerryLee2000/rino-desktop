import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'

import type { GrokPluginInfo, GrokRuntimeInfo, GrokSkillInfo } from '../../shared/types.js'
import { authJsonPath, resolveGrokCommand } from './resolve.js'

const execFileAsync = promisify(execFile)

export async function probeGrokRuntime(
  options: { includeModels?: boolean } = {},
): Promise<GrokRuntimeInfo> {
  const command = resolveGrokCommand()
  const authPath = authJsonPath()
  const authPresent = existsSync(authPath)
  // Loading the model catalog starts another ~130 MB Grok process and can take
  // several seconds. Startup only needs executable/auth health; callers that
  // render the model picker can explicitly request the catalog.
  const modelsInfo = options.includeModels === false
    ? { models: [] as string[] }
    : await listGrokModels(command)

  try {
    const { stdout, stderr } = await execFileAsync(command, ['version'], {
      timeout: 8_000,
      windowsHide: true,
      env: process.env,
    })
    const text = `${stdout || ''}${stderr || ''}`.trim().split(/\r?\n/)[0] || 'ok'
    return {
      command,
      version: text.slice(0, 120),
      ok: true,
      detail: text.slice(0, 200),
      authPath,
      authPresent,
      authVerified: false,
      defaultModel: modelsInfo.defaultModel,
      models: modelsInfo.models,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // Some builds use `grok --version`
    try {
      const { stdout, stderr } = await execFileAsync(command, ['--version'], {
        timeout: 8_000,
        windowsHide: true,
      })
      const text = `${stdout || ''}${stderr || ''}`.trim().split(/\r?\n/)[0] || 'ok'
      return {
        command,
        version: text.slice(0, 120),
        ok: true,
        detail: text.slice(0, 200),
        authPath,
        authPresent,
        authVerified: false,
        defaultModel: modelsInfo.defaultModel,
        models: modelsInfo.models,
      }
    } catch {
      return {
        command,
        ok: false,
        detail: message.includes('ENOENT')
          ? `rino runtime not found (${command}). Install the bundled runtime and sign in before continuing.`
          : message.slice(0, 200),
        authPath,
        authPresent,
        authVerified: false,
      }
    }
  }
}

async function listGrokModels(command: string): Promise<{ defaultModel?: string; models: string[] }> {
  try {
    const { stdout } = await execFileAsync(command, ['models'], {
      timeout: 10_000,
      windowsHide: true,
      env: process.env,
    })
    return parseGrokModelsOutput(String(stdout))
  } catch {
    return { models: [] }
  }
}

export function parseGrokModelsOutput(text: string): { defaultModel?: string; models: string[] } {
  const models: string[] = []
  let defaultModel: string | undefined
  for (const line of text.split(/\r?\n/)) {
    const def = line.match(/Default model:\s*(\S+)/i)
    if (def) defaultModel = def[1]
    const model = line.match(/^\s*(?:\*|-)\s+(\S+)/)?.[1]
    if (model && !models.includes(model)) models.push(model)
  }
  if (defaultModel && !models.includes(defaultModel)) models.unshift(defaultModel)
  return { defaultModel, models }
}

/** Run a non-interactive management CLI command (JSON when possible). */
export async function runGrokCli(
  args: string[],
  options?: { cwd?: string; timeoutMs?: number },
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const command = resolveGrokCommand()
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd: options?.cwd,
      timeout: options?.timeoutMs ?? 30_000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
      env: process.env,
    })
    return { ok: true, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string }
    return {
      ok: false,
      stdout: String(err.stdout ?? ''),
      stderr: String(err.stderr ?? err.message ?? error),
    }
  }
}

/** List MCP servers via official CLI (shell never reimplements MCP). */
export async function listMcpServers(): Promise<Array<{ name: string; detail?: string }>> {
  const res = await runGrokCli(['mcp', 'list'], { timeoutMs: 15_000 })
  const text = res.ok ? res.stdout : `${res.stdout}\n${res.stderr}`
  return parseNamedList(text)
}

/** List installed + marketplace plugins via official CLI JSON. */
export async function listPlugins(): Promise<GrokPluginInfo[]> {
  // Prefer machine-readable output with marketplace availability.
  const available = await runGrokCli(['plugin', 'list', '--json', '--available'], { timeoutMs: 45_000 })
  if (available.ok || available.stdout.trim().startsWith('[')) {
    const parsed = parsePluginJson(available.stdout)
    if (parsed.length) return parsed
  }

  const installedJson = await runGrokCli(['plugin', 'list', '--json'], { timeoutMs: 20_000 })
  if (installedJson.ok || installedJson.stdout.trim().startsWith('[')) {
    const parsed = parsePluginJson(installedJson.stdout)
    if (parsed.length) return parsed
  }

  // Fallback for older CLI builds that only print text.
  const textRes = await runGrokCli(['plugin', 'list'], { timeoutMs: 15_000 })
  const text = textRes.ok ? textRes.stdout : `${textRes.stdout}\n${textRes.stderr}`
  if (/no plugins installed/i.test(text)) return []
  return parseNamedList(text).map(item => ({
    name: item.name,
    detail: item.detail || 'Installed plugin',
    description: item.detail,
    status: 'installed' as const,
  }))
}

function parsePluginJson(raw: string): GrokPluginInfo[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: GrokPluginInfo[] = []
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue
      const item = row as Record<string, unknown>
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      if (!name) continue
      const statusRaw = typeof item.status === 'string' ? item.status.toLowerCase() : ''
      const status: GrokPluginInfo['status'] =
        statusRaw.includes('disable') ? 'disabled'
          : statusRaw.includes('available') ? 'available'
            : 'installed'
      const description = typeof item.description === 'string' ? item.description.trim() : undefined
      const marketplace = typeof item.marketplace === 'string' ? item.marketplace.trim() : undefined
      const version = item.version == null ? undefined : String(item.version)
      const components = item.components && typeof item.components === 'object'
        ? item.components as Record<string, unknown>
        : undefined
      const componentSkills = Array.isArray(components?.skills) ? components.skills : undefined
      const skillCount = componentSkills?.length ?? (typeof item.skill_count === 'number' ? item.skill_count : undefined)
      const detailParts = [
        status === 'available' ? 'Available' : status === 'disabled' ? 'Disabled' : 'Installed',
        marketplace,
        version ? `v${version}` : undefined,
        typeof skillCount === 'number' ? `${skillCount} skill${skillCount === 1 ? '' : 's'}` : undefined,
      ].filter(Boolean)
      out.push({
        name,
        detail: detailParts.join(' · ') || description,
        description,
        status,
        version,
        marketplace,
        skillCount,
        hasMcp: Boolean(item.has_mcp || (Array.isArray(components?.mcpServers) && components.mcpServers.length)),
        hasHooks: Boolean(item.has_hooks || (Array.isArray(components?.hooks) && components.hooks.length)),
        hasAgents: Boolean(item.has_agents || (Array.isArray(components?.agents) && components.agents.length)),
        path: typeof item.path === 'string' ? item.path : typeof item.install_path === 'string' ? item.install_path : undefined,
        source: typeof item.source === 'string' ? item.source : marketplace,
      })
    }
    // Prefer installed rows when names collide.
    const byName = new Map<string, GrokPluginInfo>()
    for (const plugin of out) {
      const prev = byName.get(plugin.name)
      if (!prev || (prev.status === 'available' && plugin.status !== 'available')) {
        byName.set(plugin.name, plugin)
      }
    }
    return [...byName.values()]
      .sort((a, b) => {
        const rank = (s?: string) => (s === 'installed' ? 0 : s === 'disabled' ? 1 : 2)
        return rank(a.status) - rank(b.status) || a.name.localeCompare(b.name)
      })
      .slice(0, 200)
  } catch {
    return []
  }
}

export async function installPlugin(source: string, options?: { trust?: boolean }): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const args = ['plugin', 'install', source]
  if (options?.trust !== false) args.push('--trust')
  return runGrokCli(args, { timeoutMs: 180_000 })
}

export async function uninstallPlugin(name: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return runGrokCli(['plugin', 'uninstall', name], { timeoutMs: 60_000 })
}

export async function enablePlugin(name: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return runGrokCli(['plugin', 'enable', name], { timeoutMs: 30_000 })
}

export async function disablePlugin(name: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return runGrokCli(['plugin', 'disable', name], { timeoutMs: 30_000 })
}

/** List every skill Grok discovers for the active workspace. */
export async function listSkills(cwd?: string): Promise<GrokSkillInfo[]> {
  const res = await runGrokCli(['inspect', '--json'], { cwd, timeoutMs: 20_000 })
  if (!res.ok) return []
  try {
    const parsed = JSON.parse(res.stdout) as {
      skills?: Array<{
        name?: string
        description?: string
        source?: { type?: string; path?: string }
        userInvocable?: boolean
      }>
    }
    return (parsed.skills ?? [])
      .filter(skill => Boolean(skill.name))
      .map(skill => ({
        name: skill.name!,
        description: skill.description?.trim(),
        source: skill.source?.type?.trim() || 'unknown',
        path: skill.source?.path,
        userInvocable: skill.userInvocable,
      }))
      .slice(0, 200)
  } catch {
    return []
  }
}

function parseNamedList(text: string): Array<{ name: string; detail?: string }> {
  const out: Array<{ name: string; detail?: string }> = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || /^#/.test(trimmed)) continue
    // Common shapes: "name", "* name", "name — detail", "name: detail"
    const m = trimmed.match(/^(?:[*\-•]\s+)?([A-Za-z0-9_./:@-]+)\s*(?:[—–:\-|]\s*(.+))?$/)
    if (m && m[1] && !/^(no|none|list|name|server)/i.test(m[1])) {
      out.push({ name: m[1], detail: m[2]?.trim() })
    }
  }
  // Dedup
  const seen = new Set<string>()
  return out.filter(x => {
    if (seen.has(x.name)) return false
    seen.add(x.name)
    return true
  }).slice(0, 80)
}
