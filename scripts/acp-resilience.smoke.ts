import assert from 'node:assert/strict'

import { AcpClient, AcpSessionReplacedError } from '../src/main/grok/acp/client.js'
import { selectGrokAuthenticationMethod } from '../src/main/grok/runtime.js'

const client = new AcpClient({
  command: process.execPath,
  args: ['-e', 'process.stdin.resume()'],
  cwd: process.cwd(),
  requestTimeoutMs: 5_000,
})

await client.start()
const pending = client.initialize().then(
  () => undefined,
  error => error,
)
await client.close()
const result = await pending

if (!(result instanceof AcpSessionReplacedError)) {
  throw new Error(`Expected AcpSessionReplacedError, received ${String(result)}`)
}
if (result.message.toLowerCase().includes('client closed')) {
  throw new Error('Internal ACP close wording leaked from the transport')
}

console.log('ACP lifecycle replacement is classified without leaking transport wording.')

const fakeAcpServer = String.raw`
const readline = require('node:readline')
const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on('line', line => {
  const request = JSON.parse(line)
  if (request.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: {
      protocolVersion: 1,
      authMethods: [
        { id: 'xai.api_key', name: 'API key' },
        { id: 'cached_token', name: 'Cached token' },
      ],
      _meta: { defaultAuthMethodId: 'cached_token' },
    } }) + '\n')
  } else if (request.method === 'authenticate') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: {
      _meta: { auth_mode: 'Oidc' },
      acceptedMethod: request.params.methodId,
    } }) + '\n')
  }
})
`

const authClient = new AcpClient({
  command: process.execPath,
  args: ['-e', fakeAcpServer],
  cwd: process.cwd(),
  requestTimeoutMs: 5_000,
})
await authClient.start()
const initialized = await authClient.initialize() as {
  authMethods?: Array<{ id: string }>
  _meta?: { defaultAuthMethodId?: string }
}
const authMethods = initialized.authMethods ?? []
assert.equal(selectGrokAuthenticationMethod(authMethods, { hasCachedToken: true, hasApiKey: false })?.id, 'cached_token')
assert.equal(selectGrokAuthenticationMethod(authMethods, {
  hasCachedToken: true,
  hasApiKey: true,
  defaultMethodId: initialized._meta?.defaultAuthMethodId,
})?.id, 'cached_token')
assert.equal(selectGrokAuthenticationMethod(authMethods, {
  hasCachedToken: false,
  hasApiKey: true,
  defaultMethodId: initialized._meta?.defaultAuthMethodId,
})?.id, 'xai.api_key')
assert.equal(selectGrokAuthenticationMethod(authMethods, { hasCachedToken: false, hasApiKey: false }), undefined)
const authenticated = await authClient.authenticate('cached_token')
assert.equal(authenticated.acceptedMethod, 'cached_token')
await authClient.close()

console.log('ACP authentication honors Grok Build priority and keeps OAuth/API credentials isolated.')
