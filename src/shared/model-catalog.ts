import type { GrokModelProvider, GrokRuntimeInfo } from './types.js'

export interface ModelCatalogChoice {
  id: string
  label: string
  detail?: string
}

export function modelCatalogSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
}

export function providerCatalogModelId(providerId: string, modelId: string): string {
  return `${providerId}-${modelCatalogSlug(modelId)}`
}

/** OCX aliases are internal runtime routes and cannot be loaded by this desktop client. */
export function isAppSelectableModel(modelId: string | undefined): boolean {
  const value = modelId?.trim()
  return Boolean(value) && !/^ocx(?:-|$)/i.test(value!)
}

export function buildModelCatalogChoices(
  selectedModel: string | undefined,
  runtime: Pick<GrokRuntimeInfo, 'defaultModel' | 'models'>,
  providers: GrokModelProvider[] | undefined,
): ModelCatalogChoice[] {
  const choices = new Map<string, ModelCatalogChoice>()
  const addRuntimeModel = (id: string | undefined) => {
    const value = id?.trim()
    if (isAppSelectableModel(value) && !choices.has(value!)) choices.set(value!, { id: value!, label: value! })
  }

  addRuntimeModel(runtime.defaultModel)
  for (const model of runtime.models ?? []) addRuntimeModel(model)

  for (const provider of providers ?? []) {
    if (!provider.enabled) continue
    for (const model of provider.models) {
      const id = providerCatalogModelId(provider.id, model.id)
      if (!id || id.endsWith('-') || !isAppSelectableModel(id)) continue
      choices.set(id, {
        id,
        label: model.name?.trim() || model.id,
        detail: `${provider.name} · ${model.id}`,
      })
    }
  }

  addRuntimeModel(selectedModel)
  return [...choices.values()]
}
