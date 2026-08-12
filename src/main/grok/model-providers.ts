import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type {
  GrokApiBackend,
  GrokModelProvider,
  GrokModelProviderInput,
  GrokModelProviderTestResult,
  GrokProviderKind,
  GrokProviderModel,
} from '../../shared/types.js'
import { modelCatalogSlug, providerCatalogModelId } from '../../shared/model-catalog.js'
import { isAppSelectableModel } from '../../shared/model-catalog.js'
import { grokHome } from './resolve.js'

const START = '# >>> grok-workbench:model-providers >>>'
const END = '# <<< grok-workbench:model-providers <<<'
const BACKENDS = new Set<GrokApiBackend>(['chat_completions', 'responses', 'messages'])
const KINDS = new Set<GrokProviderKind>([
  'openai', 'anthropic', 'google', 'openrouter', 'deepseek', 'mistral', 'together',
  'ollama', 'azure-openai', 'mimo', 'kimi', 'glm', 'qwen', 'custom',
])

export function modelProvidersPath(userData: string): string {
  return join(userData, 'grok-model-providers.json')
}

/**
 * Detects custom models already present in Grok config, including entries made
 * by older Rino builds before the provider registry was introduced.
 */
export function isConfiguredExternalModel(
  modelId: string,
  configPath = join(grokHome(), 'config.toml'),
): boolean {
  const id = modelId.trim()
  if (!id || !existsSync(configPath)) return false
  const config = readFileSync(configPath, 'utf8')
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const header = new RegExp(`^\\[model\\.${escaped}\\]\\s*$`, 'm').exec(config)
  if (!header) return false
  const sectionStart = header.index + header[0].length
  const remaining = config.slice(sectionStart)
  const nextHeader = remaining.search(/^\[/m)
  const section = nextHeader < 0 ? remaining : remaining.slice(0, nextHeader)
  return /^(?:base_url|api_key|api_backend|extra_headers)\s*=/m.test(section)
}

export function loadModelProviders(
  userData: string,
  configPath = join(grokHome(), 'config.toml'),
): GrokModelProvider[] {
  const path = modelProvidersPath(userData)
  try {
    const raw = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
    if (!Array.isArray(raw)) return []
    const config = existsSync(configPath) ? readFileSync(configPath, 'utf8') : ''
    const savedProviders = raw.map(item => sanitizeProvider(item)).filter((item): item is GrokModelProvider => Boolean(item))
    const inferredProviders = inferLegacyProviders(config).filter(inferred => !savedProviders.some(saved => saved.id === inferred.id))
    const providers = [...savedProviders, ...inferredProviders].sort((a, b) => a.name.localeCompare(b.name))
    const keys = readManagedKeys(config, providers)
    return providers.map(provider => {
      const key = keys.get(provider.id)
      return {
        ...provider,
        hasApiKey: Boolean(key),
        credentialIssue: key && key.length < 8 ? 'Stored API key looks incomplete' : undefined,
      }
    })
  } catch {
    return []
  }
}

export function saveModelProvider(
  userData: string,
  input: GrokModelProviderInput,
  configPath = join(grokHome(), 'config.toml'),
): GrokModelProvider[] {
  const provider = sanitizeProvider(input)
  if (!provider) throw new Error('Invalid model provider configuration')
  if (!provider.models.length) throw new Error('Add at least one model')

  const currentConfig = existsSync(configPath) ? readFileSync(configPath, 'utf8') : ''
  const previousProviders = loadModelProviders(userData, configPath)
  const keys = readManagedKeys(currentConfig, previousProviders)
  const newKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  if (newKey && newKey.length < 8) {
    throw new Error('API key looks incomplete. Paste the full provider API key.')
  }
  if (newKey) keys.set(provider.id, newKey)
  if (!keys.get(provider.id) && !allowsKeylessProvider(provider)) {
    throw new Error('Enter an API key before saving this provider.')
  }
  provider.hasApiKey = Boolean(keys.get(provider.id))

  const providers = [
    ...previousProviders.filter(item => item.id !== provider.id),
    provider,
  ].sort((a, b) => a.name.localeCompare(b.name))
  writeProviders(userData, providers)
  writeManagedConfig(configPath, currentConfig, providers, keys, [
    ...previousProviders.flatMap(item => item.models.map(model => providerCatalogModelId(item.id, model.id))),
    ...providers.flatMap(item => item.models.map(model => providerCatalogModelId(item.id, model.id))),
  ])
  return providers
}

export function deleteModelProvider(
  userData: string,
  providerId: string,
  configPath = join(grokHome(), 'config.toml'),
): GrokModelProvider[] {
  const id = modelCatalogSlug(providerId)
  const currentConfig = existsSync(configPath) ? readFileSync(configPath, 'utf8') : ''
  const previousProviders = loadModelProviders(userData, configPath)
  const keys = readManagedKeys(currentConfig, previousProviders)
  keys.delete(id)
  const providers = previousProviders.filter(item => item.id !== id)
  writeProviders(userData, providers)
  writeManagedConfig(
    configPath,
    currentConfig,
    providers,
    keys,
    previousProviders.flatMap(item => item.models.map(model => providerCatalogModelId(item.id, model.id))),
  )
  return providers
}

type ProviderFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

/**
 * Sends one small, non-streaming request using the values currently shown in the
 * provider editor. Existing saved credentials are reused when the key field is blank.
 */
export async function testModelProvider(
  userData: string,
  input: GrokModelProviderInput,
  configPath = join(grokHome(), 'config.toml'),
  fetchImpl: ProviderFetch = fetch,
): Promise<GrokModelProviderTestResult> {
  const provider = sanitizeProvider(input)
  if (!provider) return { ok: false, message: 'Enter a valid provider name and Base URL.' }
  const model = provider.models.find(item => item.id.trim())?.id.trim()
  if (!model) return { ok: false, message: 'Add a model ID before testing.' }

  const currentConfig = existsSync(configPath) ? readFileSync(configPath, 'utf8') : ''
  const savedProviders = loadModelProviders(userData, configPath)
  const savedProvider = savedProviders.find(item => item.id === provider.id)
  const savedKey = savedProvider?.baseUrl === provider.baseUrl
    ? readManagedKeys(currentConfig, savedProviders).get(provider.id)
    : undefined
  const enteredKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  const apiKey = enteredKey || savedKey || ''
  if (input.hasApiKey && !apiKey) {
    return {
      ok: false,
      message: savedProvider && savedProvider.baseUrl !== provider.baseUrl
        ? 'Enter the API key again after changing the Base URL.'
        : 'The saved API key could not be read.',
      detail: 'For security, a stored key is reused only with the endpoint where it was saved.',
      model,
    }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  const startedAt = Date.now()
  try {
    const request = providerTestRequest(provider, model, apiKey, controller.signal)
    const response = await fetchImpl(request.url, request.init)
    const latencyMs = Date.now() - startedAt
    if (response.ok) {
      return {
        ok: true,
        message: 'Connection successful',
        detail: `${provider.name} accepted a request for ${model}.`,
        status: response.status,
        latencyMs,
        model,
      }
    }

    const detail = await providerErrorDetail(response)
    return {
      ok: false,
      message: providerStatusMessage(response.status),
      detail,
      status: response.status,
      latencyMs,
      model,
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    if (error instanceof Error && error.name === 'AbortError') {
      return { ok: false, message: 'Connection timed out after 20 seconds.', latencyMs, model }
    }
    const detail = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      message: 'Could not reach the provider.',
      detail: detail.slice(0, 500),
      latencyMs,
      model,
    }
  } finally {
    clearTimeout(timeout)
  }
}

function providerTestRequest(
  provider: GrokModelProvider,
  model: string,
  apiKey: string,
  signal: AbortSignal,
): { url: string; init: RequestInit } {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' }
  if (apiKey) {
    if (provider.kind === 'anthropic' || provider.apiBackend === 'messages') {
      headers['x-api-key'] = apiKey
      headers['anthropic-version'] = '2023-06-01'
    } else if (provider.kind === 'azure-openai') {
      headers['api-key'] = apiKey
    } else {
      headers.authorization = `Bearer ${apiKey}`
    }
  } else if (provider.apiBackend === 'messages') {
    headers['anthropic-version'] = '2023-06-01'
  }

  let endpoint = 'chat/completions'
  let body: Record<string, unknown> = {
    model,
    messages: [{ role: 'user', content: 'Reply with OK.' }],
    max_tokens: 1,
    stream: false,
  }
  if (provider.apiBackend === 'responses') {
    endpoint = 'responses'
    body = { model, input: 'Reply with OK.', max_output_tokens: 16, stream: false }
  } else if (provider.apiBackend === 'messages') {
    endpoint = 'messages'
    body = { model, messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 1, stream: false }
  }

  return {
    url: providerEndpoint(provider.baseUrl, endpoint),
    init: { method: 'POST', headers, body: JSON.stringify(body), signal },
  }
}

function providerEndpoint(baseUrl: string, endpoint: string): string {
  const url = new URL(baseUrl)
  const basePath = url.pathname.replace(/\/+$/, '')
  const endpointPath = endpoint.replace(/^\/+/, '')
  if (!basePath.toLowerCase().endsWith(`/${endpointPath.toLowerCase()}`)) {
    url.pathname = `${basePath}/${endpointPath}`.replace(/\/{2,}/g, '/')
  }
  return url.toString()
}

function providerStatusMessage(status: number): string {
  if (status === 401 || status === 403) return 'Authentication failed. Check the API key.'
  if (status === 404) return 'The endpoint or model was not found.'
  if (status === 408) return 'The provider timed out while handling the request.'
  if (status === 429) return 'The provider is reachable, but the account is rate limited.'
  if (status >= 500) return 'The provider is reachable, but its service is unavailable.'
  return `The provider rejected the request (HTTP ${status}).`
}

async function providerErrorDetail(response: Response): Promise<string | undefined> {
  const raw = (await response.text()).trim()
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw) as any
    const detail = parsed?.error?.message ?? parsed?.error?.detail ?? parsed?.message ?? parsed?.detail ?? parsed?.error
    if (typeof detail === 'string') return detail.replace(/\s+/g, ' ').slice(0, 500)
  } catch {
    // Some compatible endpoints return plain-text errors.
  }
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 500)
}

function writeProviders(userData: string, providers: GrokModelProvider[]): void {
  const path = modelProvidersPath(userData)
  mkdirSync(dirname(path), { recursive: true })
  const safe = providers.map(({ hasApiKey, credentialIssue: _credentialIssue, ...provider }) => ({ ...provider, hasApiKey: Boolean(hasApiKey) }))
  writeFileSync(path, `${JSON.stringify(safe, null, 2)}\n`, 'utf8')
}

function writeManagedConfig(
  path: string,
  current: string,
  providers: GrokModelProvider[],
  keys: Map<string, string>,
  replaceModelIds: string[] = [],
): void {
  const before = stripModelBlocks(stripManagedBlock(current), new Set(replaceModelIds)).trimEnd()
  const blocks = providers.filter(provider => provider.enabled).flatMap(provider => (
    provider.models.map(model => modelBlock(provider, model, keys.get(provider.id)))
  ))
  const managed = [
    START,
    '# Generated by rino. Edit providers in Settings > Models.',
    ...blocks,
    END,
  ].join('\n\n')
  const next = `${before}${before ? '\n\n' : ''}${managed}\n`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, next, 'utf8')
}

function modelBlock(provider: GrokModelProvider, model: GrokProviderModel, apiKey?: string): string {
  const catalogId = providerCatalogModelId(provider.id, model.id)
  const lines = [
    `# provider-id = ${tomlString(provider.id)}`,
    `[model.${catalogId}]`,
    `model = ${tomlString(model.id)}`,
    `base_url = ${tomlString(provider.baseUrl)}`,
    `name = ${tomlString(model.name?.trim() || model.id)}`,
    `api_backend = ${tomlString(provider.apiBackend)}`,
  ]
  const splitContext = Number(model.inputWindow || 0) + Number(model.outputWindow || 0)
  const contextWindow = splitContext > 0 ? splitContext : Number(model.contextWindow || 0)
  if (contextWindow && Number.isFinite(contextWindow)) {
    lines.push(`context_window = ${Math.max(1024, Math.round(contextWindow))}`)
  }

  if (provider.kind === 'anthropic') {
    const headers: string[] = ['"anthropic-version" = "2023-06-01"']
    if (apiKey) headers.unshift(`"x-api-key" = ${tomlString(apiKey)}`)
    lines.push(`extra_headers = { ${headers.join(', ')} }`)
  } else if (provider.kind === 'azure-openai') {
    if (apiKey) lines.push(`extra_headers = { "api-key" = ${tomlString(apiKey)} }`)
  } else if (apiKey) {
    lines.push(`api_key = ${tomlString(apiKey)}`)
  }
  return lines.join('\n')
}

function readManagedKeys(config: string, providers: GrokModelProvider[]): Map<string, string> {
  const managed = managedBlock(config)
  const keys = new Map<string, string>()
  for (const provider of providers) {
    const marker = `# provider-id = ${tomlString(provider.id)}`
    const start = managed.indexOf(marker)
    const section = start < 0
      ? ''
      : managed.slice(start, managed.indexOf('# provider-id = ', start + marker.length) < 0
        ? undefined
        : managed.indexOf('# provider-id = ', start + marker.length))
    const direct = section.match(/^api_key\s*=\s*"((?:\\.|[^"])*)"/m)?.[1]
    const anthropic = section.match(/"x-api-key"\s*=\s*"((?:\\.|[^"])*)"/)?.[1]
    const azure = section.match(/"api-key"\s*=\s*"((?:\\.|[^"])*)"/)?.[1]
    const value = direct ?? anthropic ?? azure
    if (value) {
      keys.set(provider.id, unescapeToml(value))
      continue
    }
    for (const model of provider.models) {
      const legacy = modelSection(config, providerCatalogModelId(provider.id, model.id))
        ?.match(/^api_key\s*=\s*"((?:\\.|[^"])*)"/m)?.[1]
      if (legacy) {
        keys.set(provider.id, unescapeToml(legacy))
        break
      }
    }
  }
  return keys
}

function inferLegacyProviders(config: string): GrokModelProvider[] {
  const groups = new Map<string, GrokModelProvider>()
  const header = /^\[model\.([^\]]+)\]\s*$/gm
  for (const match of config.matchAll(header)) {
    const catalogId = match[1]?.trim() || ''
    if (!isAppSelectableModel(catalogId)) continue
    const section = modelSection(config, catalogId)
    if (!section) continue
    const modelId = tomlField(section, 'model')
    const baseUrl = tomlField(section, 'base_url')
    if (!modelId || !baseUrl) continue
    const modelSlug = modelCatalogSlug(modelId)
    const suffix = `-${modelSlug}`
    const inferredId = catalogId.endsWith(suffix)
      ? modelCatalogSlug(catalogId.slice(0, -suffix.length))
      : modelCatalogSlug(catalogId)
    if (!inferredId || groups.has(inferredId) && groups.get(inferredId)!.baseUrl !== baseUrl) continue
    const backendRaw = tomlField(section, 'api_backend')
    const apiBackend = BACKENDS.has(backendRaw as GrokApiBackend) ? backendRaw as GrokApiBackend : 'chat_completions'
    const contextWindow = Number(section.match(/^context_window\s*=\s*(\d+)/m)?.[1]) || undefined
    const model: GrokProviderModel = {
      id: modelId,
      name: tomlField(section, 'name') || modelId,
      contextWindow,
    }
    const existing = groups.get(inferredId)
    if (existing) {
      if (!existing.models.some(item => item.id === model.id)) existing.models.push(model)
      continue
    }
    groups.set(inferredId, {
      id: inferredId,
      name: inferredProviderName(inferredId),
      kind: KINDS.has(inferredId as GrokProviderKind) ? inferredId as GrokProviderKind : 'custom',
      baseUrl,
      apiBackend,
      models: [model],
      enabled: true,
      hasApiKey: Boolean(section.match(/^api_key\s*=/m)),
    })
  }
  return [...groups.values()]
}

function inferredProviderName(id: string): string {
  if (id === 'mimo') return 'Xiaomi MiMo'
  if (id === 'kimi') return 'Moonshot Kimi'
  if (id === 'glm') return 'Zhipu GLM'
  if (id === 'qwen') return 'Alibaba Qwen'
  return id.split(/[-_]+/).map(part => part ? part[0]!.toUpperCase() + part.slice(1) : '').join(' ')
}

function tomlField(section: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const value = section.match(new RegExp(`^${escaped}\\s*=\\s*"((?:\\\\.|[^"])*)"`, 'm'))?.[1]
  return value ? unescapeToml(value) : undefined
}

function modelSection(config: string, modelId: string): string | undefined {
  const escaped = modelId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const header = new RegExp(`^\\[model\\.${escaped}\\]\\s*$`, 'm').exec(config)
  if (!header) return undefined
  const start = header.index + header[0].length
  const remaining = config.slice(start)
  const nextHeader = remaining.search(/^\[/m)
  return nextHeader < 0 ? remaining : remaining.slice(0, nextHeader)
}

function stripModelBlocks(config: string, modelIds: Set<string>): string {
  if (!modelIds.size) return config
  const lines = config.split(/\r?\n/)
  const output: string[] = []
  let skipping = false
  for (const line of lines) {
    const section = line.match(/^\[([^\]]+)\]\s*$/)?.[1]
    if (section) {
      const targeted = [...modelIds].some(id => section === `model.${id}` || section.startsWith(`model.${id}.`))
      skipping = targeted
      if (targeted) continue
    }
    if (!skipping) output.push(line)
  }
  return output.join('\n').replace(/^# provider-id = .*\n(?=\s*(?:# provider-id = |$))/gm, '')
}

function sanitizeProvider(raw: any): GrokModelProvider | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const id = modelCatalogSlug(String(raw.id || raw.name || 'provider'))
  const kind = KINDS.has(raw.kind) ? raw.kind as GrokProviderKind : 'custom'
  const apiBackend = BACKENDS.has(raw.apiBackend) ? raw.apiBackend as GrokApiBackend : 'chat_completions'
  const baseUrl = String(raw.baseUrl || '').trim().replace(/\/$/, '')
  if (!id || !baseUrl) return undefined
  const models = Array.isArray(raw.models)
    ? raw.models.map(sanitizeModel).filter((item: GrokProviderModel | undefined): item is GrokProviderModel => Boolean(item))
    : []
  return {
    id,
    name: String(raw.name || id).trim().slice(0, 80) || id,
    kind,
    baseUrl,
    apiBackend,
    envKey: undefined,
    models,
    enabled: raw.enabled !== false,
    hasApiKey: Boolean(raw.hasApiKey),
  }
}

function allowsKeylessProvider(provider: GrokModelProvider): boolean {
  if (provider.kind === 'ollama') return true
  try {
    const hostname = new URL(provider.baseUrl).hostname.toLowerCase()
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  } catch {
    return false
  }
}

function sanitizeModel(raw: any): GrokProviderModel | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const id = String(raw.id || '').trim()
  if (!id) return undefined
  const context = Number(raw.contextWindow)
  const inputWindow = Number(raw.inputWindow)
  const outputWindow = Number(raw.outputWindow)
  return {
    id: id.slice(0, 160),
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : undefined,
    contextWindow: Number.isFinite(context) && context > 0 ? Math.round(context) : undefined,
    inputWindow: Number.isFinite(inputWindow) && inputWindow > 0 ? Math.round(inputWindow) : undefined,
    outputWindow: Number.isFinite(outputWindow) && outputWindow > 0 ? Math.round(outputWindow) : undefined,
  }
}

function managedBlock(text: string): string {
  const start = text.indexOf(START)
  const end = text.indexOf(END)
  if (start < 0 || end < start) return ''
  return text.slice(start, end + END.length)
}

function stripManagedBlock(text: string): string {
  const start = text.indexOf(START)
  const end = text.indexOf(END)
  if (start < 0 || end < start) return text
  return `${text.slice(0, start)}${text.slice(end + END.length)}`
}

function tomlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`
}

function unescapeToml(value: string): string {
  return value.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
}
