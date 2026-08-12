import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { GrokPluginInfo, GrokSkillInfo } from '../../shared/types.js'

export interface IntegrationCache {
  version: 1
  updatedAt: string
  workspacePath: string
  plugins: GrokPluginInfo[]
  skills: GrokSkillInfo[]
  mcpServers: Array<{ name: string; detail?: string }>
}

export function integrationCachePath(userDataPath: string): string {
  return join(userDataPath, 'integrations-cache.json')
}

export function loadIntegrationCache(userDataPath: string): IntegrationCache | undefined {
  try {
    const parsed = JSON.parse(readFileSync(integrationCachePath(userDataPath), 'utf8')) as Partial<IntegrationCache>
    if (parsed.version !== 1) return undefined
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      workspacePath: typeof parsed.workspacePath === 'string' ? parsed.workspacePath : '',
      plugins: Array.isArray(parsed.plugins) ? parsed.plugins.slice(0, 200) : [],
      skills: Array.isArray(parsed.skills) ? parsed.skills.slice(0, 200) : [],
      mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers.slice(0, 80) : [],
    }
  } catch {
    return undefined
  }
}

export async function saveIntegrationCache(userDataPath: string, cache: Omit<IntegrationCache, 'version' | 'updatedAt'>): Promise<void> {
  const path = integrationCachePath(userDataPath)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify({
    version: 1,
    updatedAt: new Date().toISOString(),
    ...cache,
  }, null, 2), 'utf8')
}
