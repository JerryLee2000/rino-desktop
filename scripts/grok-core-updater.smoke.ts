import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { GrokCoreUpdater, parseOfficialUpdateCheck } from '../src/main/grok/core-updater.js'
import { managedGrokCommand, resolveGrokCommand } from '../src/main/grok/resolve.js'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const parsed = parseOfficialUpdateCheck([
  'official updater output',
  JSON.stringify({
    currentVersion: '0.2.118',
    latestVersion: '1.0.0',
    updateAvailable: true,
    channel: 'stable',
    error: null,
  }),
].join('\n'))

assert(parsed.currentVersion === '0.2.118', 'Official current version was not parsed')
assert(parsed.latestVersion === '1.0.0', 'Official latest version was not parsed')
assert(parsed.updateAvailable === true, 'Official update availability was not parsed')

const root = await mkdtemp(join(tmpdir(), 'rino-core-updater-'))
const previous = {
  userData: process.env.GW_USER_DATA,
  command: process.env.GROK_COMMAND,
  dualCommand: process.env.DUAL_AGENT_GROK_COMMAND,
  bundled: process.env.RINO_BUNDLED_GROK_COMMAND,
}

try {
  process.env.GW_USER_DATA = root
  delete process.env.GROK_COMMAND
  delete process.env.DUAL_AGENT_GROK_COMMAND
  process.env.RINO_BUNDLED_GROK_COMMAND = join(root, 'bundled', process.platform === 'win32' ? 'grok.exe' : 'grok')

  const managed = managedGrokCommand()
  assert(managed, 'Managed Grok command path was not resolved')
  await mkdir(dirname(managed), { recursive: true })
  await writeFile(managed, 'managed core fixture')
  assert(resolveGrokCommand() === managed, 'Managed Grok core did not take precedence over the bundled core')

  const updater = new GrokCoreUpdater(root)
  const configured = await updater.configure({ autoUpdate: false, channel: 'alpha' })
  assert(configured.autoUpdate === false, 'Auto-update preference was not stored')
  assert(configured.channel === 'alpha', 'Update channel preference was not stored')

  const restored = new GrokCoreUpdater(root).snapshot()
  assert(restored.autoUpdate === false, 'Auto-update preference did not survive reload')
  assert(restored.channel === 'alpha', 'Update channel did not survive reload')

  console.log('Grok core updater smoke test passed')
} finally {
  if (previous.userData === undefined) delete process.env.GW_USER_DATA
  else process.env.GW_USER_DATA = previous.userData
  if (previous.command === undefined) delete process.env.GROK_COMMAND
  else process.env.GROK_COMMAND = previous.command
  if (previous.dualCommand === undefined) delete process.env.DUAL_AGENT_GROK_COMMAND
  else process.env.DUAL_AGENT_GROK_COMMAND = previous.dualCommand
  if (previous.bundled === undefined) delete process.env.RINO_BUNDLED_GROK_COMMAND
  else process.env.RINO_BUNDLED_GROK_COMMAND = previous.bundled
  await rm(root, { recursive: true, force: true })
}
