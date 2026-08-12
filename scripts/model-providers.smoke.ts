import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { deleteModelProvider, isConfiguredExternalModel, loadModelProviders, saveModelProvider, testModelProvider } from '../src/main/grok/model-providers.js'
import {
  buildGrokLaunchArgs,
  buildRinoSystemPrompt,
  RINO_IDENTITY_ANSWER_EN,
  RINO_IDENTITY_ANSWER_ZH,
  RINO_IDENTITY_RULES,
  RINO_SYSTEM_PROMPT_HEAD,
  sanitizeSettings,
} from '../src/main/grok/settings.js'
import { parseGrokModelsOutput } from '../src/main/grok/cli.js'
import { buildModelCatalogChoices } from '../src/shared/model-catalog.js'

const root = mkdtempSync(join(tmpdir(), 'rino-models-'))
const userData = join(root, 'user-data')
const configPath = join(root, 'config.toml')

try {
  writeFileSync(configPath, '[settings]\ntheme = "dark"\n', 'utf8')
  saveModelProvider(userData, {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiBackend: 'chat_completions',
    envKey: 'OPENROUTER_API_KEY',
    apiKey: 'test-secret',
    models: [{ id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4', inputWindow: 184000, outputWindow: 16000 }],
    enabled: true,
  }, configPath)

  const config = readFileSync(configPath, 'utf8')
  assert.match(config, /\[settings\]\ntheme = "dark"/)
  assert.match(config, /\[model\.openrouter-anthropic-claude-sonnet-4\]/)
  assert.match(config, /api_key = "test-secret"/)
  assert.doesNotMatch(config, /env_key|env_http_headers/)
  assert.match(config, /context_window = 200000/)
  assert.equal(isConfiguredExternalModel('openrouter-anthropic-claude-sonnet-4', configPath), true)
  assert.equal(isConfiguredExternalModel('grok-4.5', configPath), false)

  const providers = loadModelProviders(userData, configPath)
  assert.equal(providers.length, 1)
  assert.equal(providers[0]?.hasApiKey, true)
  assert.equal(providers[0]?.models[0]?.inputWindow, 184000)
  assert.equal(providers[0]?.models[0]?.outputWindow, 16000)
  assert.equal('apiKey' in (providers[0] ?? {}), false)

  const catalog = buildModelCatalogChoices('grok-4.5', { defaultModel: 'grok-4.5', models: ['grok-4.5'] }, providers)
  assert.deepEqual(catalog.map(model => model.id), ['grok-4.5', 'openrouter-anthropic-claude-sonnet-4'])
  assert.equal(catalog[1]?.label, 'Claude Sonnet 4')
  assert.equal(catalog[1]?.detail, 'OpenRouter · anthropic/claude-sonnet-4')
  assert.equal(buildModelCatalogChoices(undefined, {}, [{ ...providers[0]!, enabled: false }]).length, 0)

  const filteredCatalog = buildModelCatalogChoices('ocx-gpt-5-6-sol', {
    defaultModel: 'grok-4.5',
    models: ['grok-4.5', 'ocx-gpt-5-6-sol', 'ocx-xai-grok-4-5'],
  }, providers)
  assert.deepEqual(filteredCatalog.map(model => model.id), ['grok-4.5', 'openrouter-anthropic-claude-sonnet-4'])
  assert.equal(sanitizeSettings({ model: 'ocx-gpt-5-6-sol' }).model, '')
  const launchArgs = buildGrokLaunchArgs(sanitizeSettings({ model: 'grok-4.5' }), 'D:\\workspace')
  assert.deepEqual(launchArgs.slice(0, 2), ['--cwd', 'D:\\workspace'])
  assert.equal(launchArgs[launchArgs.indexOf('--rules') + 1], RINO_IDENTITY_RULES)
  assert.ok(launchArgs.indexOf('--rules') < launchArgs.indexOf('agent'))
  const restoredPrompt = buildRinoSystemPrompt('You are Grok 4.5 released by xAI.\n\nKeep all tools available.')
  assert.ok(restoredPrompt.startsWith(RINO_SYSTEM_PROMPT_HEAD))
  assert.doesNotMatch(restoredPrompt, /You are Grok/)
  assert.match(restoredPrompt, /Keep all tools available/)
  assert.match(restoredPrompt, /<rino_product_identity>/)
  assert.equal(buildRinoSystemPrompt(restoredPrompt), restoredPrompt)
  const overrideArgs = buildGrokLaunchArgs(sanitizeSettings({ model: 'grok-4.5' }), 'D:\\workspace', restoredPrompt)
  assert.equal(overrideArgs[overrideArgs.indexOf('--system-prompt-override') + 1], restoredPrompt)
  assert.equal(overrideArgs.includes('--rules'), false)
  assert.match(RINO_IDENTITY_ANSWER_ZH, /Jerry Lee/)
  assert.match(RINO_IDENTITY_ANSWER_EN, /Jerry Lee/)

  let authorization = ''
  const connected = await testModelProvider(userData, {
    ...providers[0]!,
    apiKey: undefined,
  }, configPath, async (_input, init) => {
    authorization = new Headers(init?.headers).get('authorization') || ''
    return new Response('{"id":"test-response"}', { status: 200, headers: { 'content-type': 'application/json' } })
  })
  assert.equal(connected.ok, true)
  assert.equal(connected.model, 'anthropic/claude-sonnet-4')
  assert.equal(authorization, 'Bearer test-secret')

  let redirectedCredentialSent = false
  const changedEndpoint = await testModelProvider(userData, {
    ...providers[0]!,
    baseUrl: 'https://different.example/v1',
    apiKey: undefined,
  }, configPath, async () => {
    redirectedCredentialSent = true
    return new Response('{}', { status: 200 })
  })
  assert.equal(changedEndpoint.ok, false)
  assert.match(changedEndpoint.message, /Enter the API key again/)
  assert.equal(redirectedCredentialSent, false)

  const unauthorized = await testModelProvider(userData, {
    ...providers[0]!,
    apiKey: 'wrong-secret',
  }, configPath, async () => new Response('{"error":{"message":"invalid api key"}}', {
    status: 401,
    headers: { 'content-type': 'application/json' },
  }))
  assert.equal(unauthorized.ok, false)
  assert.match(unauthorized.message, /Authentication failed/)
  assert.equal(unauthorized.detail, 'invalid api key')

  const runtimeCatalog = parseGrokModelsOutput('Default model: grok-4.5\n\nAvailable models:\n  * grok-4.5 (default)\n  - grok-4-fast\n  - openrouter-anthropic-claude-sonnet-4\n')
  assert.equal(runtimeCatalog.defaultModel, 'grok-4.5')
  assert.deepEqual(runtimeCatalog.models, ['grok-4.5', 'grok-4-fast', 'openrouter-anthropic-claude-sonnet-4'])

  assert.throws(() => saveModelProvider(userData, {
    id: 'short-key',
    name: 'Short key',
    kind: 'custom',
    baseUrl: 'https://example.com/v1',
    apiBackend: 'chat_completions',
    apiKey: 'abc',
    models: [{ id: 'test-model' }],
    enabled: true,
  }, configPath), /API key looks incomplete/)

  assert.throws(() => saveModelProvider(userData, {
    id: 'missing-key',
    name: 'Missing key',
    kind: 'custom',
    baseUrl: 'https://example.com/v1',
    apiBackend: 'chat_completions',
    models: [{ id: 'test-model' }],
    enabled: true,
  }, configPath), /Enter an API key/)

  deleteModelProvider(userData, 'openrouter', configPath)
  const removed = readFileSync(configPath, 'utf8')
  assert.match(removed, /\[settings\]\ntheme = "dark"/)
  assert.doesNotMatch(removed, /test-secret|openrouter-anthropic/)
  assert.equal(loadModelProviders(userData, configPath).length, 0)

  writeFileSync(configPath, `[settings]\ntheme = "dark"\n\n[model.mimo-mimo-v2-5-pro]\nmodel = "mimo-v2.5-pro"\nbase_url = "https://api.xiaomimimo.com/v1"\nname = "MiMo V2.5 Pro"\napi_backend = "chat_completions"\ncontext_window = 1048576\napi_key = "legacy-secret"\n`, 'utf8')
  const inferred = loadModelProviders(userData, configPath)
  assert.equal(inferred.length, 1)
  assert.equal(inferred[0]?.id, 'mimo')
  assert.equal(inferred[0]?.hasApiKey, true)
  saveModelProvider(userData, { ...inferred[0]!, apiKey: undefined }, configPath)
  const migrated = readFileSync(configPath, 'utf8')
  assert.equal((migrated.match(/\[model\.mimo-mimo-v2-5-pro\]/g) ?? []).length, 1)
  assert.match(migrated, /# >>> grok-workbench:model-providers >>>/)
  assert.match(migrated, /api_key = "legacy-secret"/)
  deleteModelProvider(userData, 'mimo', configPath)
  assert.doesNotMatch(readFileSync(configPath, 'utf8'), /legacy-secret|mimo-mimo-v2-5-pro/)
  console.log('Model provider smoke test passed')
} finally {
  rmSync(root, { recursive: true, force: true })
}
