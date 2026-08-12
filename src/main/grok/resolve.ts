import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function managedGrokCommand(): string | undefined {
  const userData = process.env.GW_USER_DATA?.trim()
  if (!userData) return undefined
  return join(userData, 'grok-core', 'bin', process.platform === 'win32' ? 'grok.exe' : 'grok')
}

/** Prefer absolute grok binary (Electron PATH is sparse on Windows). */
export function resolveGrokCommand(): string {
  if (process.env.GROK_COMMAND || process.env.DUAL_AGENT_GROK_COMMAND) {
    return process.env.GROK_COMMAND || process.env.DUAL_AGENT_GROK_COMMAND!
  }
  const home = homedir()
  const managed = managedGrokCommand()
  const candidates = process.platform === 'win32'
    ? [
        managed,
        process.env.RINO_BUNDLED_GROK_COMMAND,
        join(home, '.grok', 'bin', 'grok.exe'),
        join(home, 'AppData', 'Local', 'Programs', 'grok', 'grok.exe'),
        'grok.exe',
        'grok',
      ]
    : [
        managed,
        process.env.RINO_BUNDLED_GROK_COMMAND,
        join(home, '.grok', 'bin', 'grok'),
        join(home, '.local', 'bin', 'grok'),
        '/usr/local/bin/grok',
        'grok',
      ]

  for (const c of candidates.filter((candidate): candidate is string => Boolean(candidate))) {
    if (c === 'grok' || c === 'grok.exe') continue
    if (existsSync(c)) return c
  }
  return process.platform === 'win32' ? 'grok.exe' : 'grok'
}

export function grokHome(): string {
  return join(homedir(), '.grok')
}

export function authJsonPath(): string {
  return join(grokHome(), 'auth.json')
}
