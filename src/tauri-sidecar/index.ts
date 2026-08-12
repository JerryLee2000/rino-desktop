import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { SessionHost } from '../main/session-host.js'

type Handler = (event?: unknown, payload?: any) => unknown
type Request = { id: string; channel: string; payload?: unknown }

const handlers = new Map<string, Handler>()
const userDataPath = process.env.GW_USER_DATA?.trim()
  || join(homedir(), '.grok-workbench')

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

async function openPath(path: string): Promise<void> {
  const command = process.platform === 'win32'
    ? 'explorer.exe'
    : process.platform === 'darwin'
      ? 'open'
      : 'xdg-open'
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, [path], {
      detached: true,
      stdio: 'ignore',
      // Hiding explorer.exe also hides the File Explorer window. The sidecar
      // itself is already launched without a console by the Tauri host.
      windowsHide: process.platform !== 'win32',
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

const host = new SessionHost({
  userDataPath,
  handle: (channel, handler) => handlers.set(channel, handler),
  openPath,
  publish: snapshot => send({ kind: 'event', event: 'gw:snapshot', payload: snapshot }),
})

host.registerIpc()

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on('line', line => {
  void handleLine(line)
})

async function handleLine(line: string): Promise<void> {
  let request: Request
  try {
    request = JSON.parse(line) as Request
  } catch {
    send({ kind: 'log', level: 'error', message: 'Invalid JSON request' })
    return
  }

  const handler = handlers.get(request.channel)
  if (!handler) {
    send({ kind: 'response', id: request.id, error: `Unknown channel: ${request.channel}` })
    return
  }

  try {
    const result = await handler(undefined, request.payload)
    send({ kind: 'response', id: request.id, result })
  } catch (error) {
    send({
      kind: 'response',
      id: request.id,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

void host.bootstrap().catch(error => {
  send({
    kind: 'log',
    level: 'error',
    message: `Bootstrap failed: ${error instanceof Error ? error.message : String(error)}`,
  })
})

async function shutdown(): Promise<void> {
  input.close()
  await host.shutdown()
  process.exit(0)
}

process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())
