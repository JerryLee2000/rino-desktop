/**
 * Scaffold a local Grok plugin package and optionally install it.
 * Layout follows official Grok plugin docs (skills/ + optional plugin.json).
 */
import { mkdir, writeFile, access } from 'node:fs/promises'
import { join } from 'node:path'

import { grokHome } from './resolve.js'
import { installPlugin } from './cli.js'

export interface CreatePluginInput {
  name: string
  description?: string
  skillPrompt?: string
  install?: boolean
}

export interface CreatePluginResult {
  ok: boolean
  name?: string
  path?: string
  installed?: boolean
  error?: string
}

export function localPluginsRoot(): string {
  return join(grokHome(), 'plugins')
}

export async function createLocalPlugin(input: CreatePluginInput): Promise<CreatePluginResult> {
  const name = sanitizePluginName(input.name)
  if (!name) return { ok: false, error: 'Plugin name is required (letters, numbers, - and _)' }

  const description = (input.description || `Local ${name} plugin for rino.`).trim()
  const skillPrompt = (input.skillPrompt || `You are the ${name} plugin skill. Help the user with tasks related to ${name}.`).trim()
  const root = join(localPluginsRoot(), name)

  try {
    await access(root)
    return { ok: false, error: `Plugin folder already exists: ${root}` }
  } catch {
    // does not exist — good
  }

  try {
    const skillDir = join(root, 'skills', name)
    await mkdir(skillDir, { recursive: true })
    await writeFile(join(root, 'plugin.json'), JSON.stringify({
      name,
      version: '0.1.0',
      description,
      author: { name: 'rino' },
    }, null, 2) + '\n', 'utf8')
    await writeFile(join(skillDir, 'SKILL.md'), [
      '---',
      `name: ${name}`,
      `description: ${yamlEscape(description)}`,
      '---',
      '',
      `# ${name}`,
      '',
      skillPrompt,
      '',
      '## Guidance',
      '',
      '- Prefer concrete, verifiable steps.',
      '- Use the current workspace context when relevant.',
      '- Ask before destructive actions.',
      '',
    ].join('\n'), 'utf8')
    await writeFile(join(root, 'README.md'), [
      `# ${name}`,
      '',
      description,
      '',
      'Created by rino.',
      '',
      'Install:',
      '```bash',
      `grok plugin install "${root.replace(/\\/g, '/')}" --trust`,
      '```',
      '',
    ].join('\n'), 'utf8')

    let installed = false
    if (input.install !== false) {
      const result = await installPlugin(root, { trust: true })
      installed = result.ok
      if (!result.ok) {
        return {
          ok: true,
          name,
          path: root,
          installed: false,
          error: `Plugin files were created, but install failed: ${(result.stderr || result.stdout || 'unknown error').slice(0, 300)}`,
        }
      }
    }

    return { ok: true, name, path: root, installed }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function sanitizePluginName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

function yamlEscape(value: string): string {
  if (/[:#{}[\],&*?|>!%@`]/.test(value) || value.includes("'") || value.includes('"')) {
    return JSON.stringify(value)
  }
  return value
}
