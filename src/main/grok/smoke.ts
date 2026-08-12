import { resolve } from 'node:path'
import { GrokRuntime } from './runtime.js'
import { probeGrokRuntime } from './cli.js'

const info = await probeGrokRuntime()
console.log('grok probe:', info)
if (!info.ok) process.exit(1)

const workspace = resolve(process.cwd(), 'workspaces', 'default')
const runtime = new GrokRuntime(workspace)
runtime.on('stderr', line => process.stderr.write(`[grok] ${line}\n`))
runtime.on('permission', (_p, resolvePerm: (v: string | null) => void) => resolvePerm(null))

try {
  const sessionId = await runtime.connect()
  console.log('ACP session OK:', sessionId)
  if (info.authPresent && !runtime.isAuthenticated) {
    throw new Error('ACP session started without verifying the detected credential')
  }
  console.log('ACP authentication:', runtime.isAuthenticated ? runtime.authenticationMethod : 'not configured')
  if (process.argv.includes('--turn')) {
    let text = ''
    runtime.on('event', event => {
      if (event.type === 'text.delta') text += event.text
    })
    await runtime.send('Reply with exactly ACP_OK. Do not use tools.')
    console.log('turn:', text.trim())
  }
} finally {
  await runtime.close()
}
