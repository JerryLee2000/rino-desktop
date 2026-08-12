import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { open } from '@tauri-apps/plugin-dialog'

import type { GrokWorkbenchApi } from '../shared/api.js'
import type { GrokCoreUpdateChannel, GrokModelProviderInput, GrokModelProviderTestResult, GrokSessionSettings, TaskAttachment, UiSnapshot } from '../shared/types.js'

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown
  }
}

export function isTauriRuntime(): boolean {
  return Boolean(window.__TAURI_INTERNALS__)
}

function call<T = any>(channel: string, payload?: unknown): Promise<T> {
  return invoke<T>('gw_invoke', { channel, payload })
}

export function createTauriApi(): GrokWorkbenchApi {
  return {
    getSnapshot: () => call<UiSnapshot>('gw:getSnapshot'),
    bootstrap: () => call('gw:bootstrap'),
    createTask: (title?: string, workspace?: string) => call('gw:createTask', { title, workspace }),
    selectTask: (taskId: string) => call('gw:selectTask', { taskId }),
    renameTask: (taskId: string, title: string) => call('gw:renameTask', { taskId, title }),
    deleteTask: (taskId: string) => call('gw:deleteTask', { taskId }),
    saveProject: project => call('gw:saveProject', project),
    deleteProject: (projectId: string) => call('gw:deleteProject', { projectId }),
    setProjectPinned: (projectId: string, pinned: boolean) => call('gw:setProjectPinned', { projectId, pinned }),
    archiveProjectTasks: (projectId: string) => call('gw:archiveProjectTasks', { projectId }),
    selectProject: (projectId: string) => call('gw:selectProject', { projectId }),
    chooseProjectFolder: async () => {
      const selected = await open({ directory: true, multiple: false, title: 'Add source folder' })
      return !selected || Array.isArray(selected) ? { ok: false, error: 'cancelled' } : { ok: true, path: selected }
    },
    submit: (text: string, attachments?: TaskAttachment[]) => call('gw:submit', { text, attachments }),
    removeQueuedPrompt: (queueId: string) => call('gw:removeQueuedPrompt', { queueId }),
    storeAttachment: input => call('gw:storeAttachment', input),
    attachmentPreview: (path: string) => call('gw:attachmentPreview', { path }),
    filePreview: (path: string) => call('gw:filePreview', { path }),
    filePreviewMeta: (path: string) => call('gw:filePreviewMeta', { path }),
    readFileContent: (path: string) => call('gw:readFileContent', { path }),
    cancel: () => call('gw:cancel'),
    resolvePermission: (requestId: string, optionId: string | null) =>
      call('gw:resolvePermission', { requestId, optionId }),
    chooseWorkspace: async () => {
      const selected = await open({ directory: true, multiple: false, title: 'Choose workspace' })
      if (!selected || Array.isArray(selected)) return { ok: false, error: 'cancelled' }
      return call('gw:setWorkspace', { path: selected })
    },
    openWorkspace: () => call('gw:openWorkspace'),
    openPath: (path: string) => call('gw:openPath', { path }),
    revealPath: async (path: string) => {
      try {
        await invoke('reveal_in_file_explorer', { path })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
    openInCode: (path: string) => call('gw:openInCode', { path }),
    reconnect: () => call('gw:reconnect'),
    refreshWorkspace: () => call('gw:refreshWorkspace'),
    answerPlanApproval: (
      approvalId: string,
      decision: 'approve' | 'request_changes' | 'abandon',
      feedback?: string,
    ) => call('gw:answerPlanApproval', { approvalId, decision, feedback }),
    answerUserQuestion: (questionId: string, optionId: string | null) =>
      call('gw:answerUserQuestion', { questionId, optionId }),
    listGrokSessions: () => call('gw:listGrokSessions'),
    resumeGrokSession: (sessionId: string, title?: string) =>
      call('gw:resumeGrokSession', { sessionId, title }),
    deleteGrokSession: (sessionId: string) => call('gw:deleteGrokSession', { sessionId }),
    updateSettings: (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) =>
      call('gw:updateSettings', patch),
    setModel: (model?: string, effort?: string) => call('gw:setModel', { model, effort }),
    refreshIntegrations: () => call('gw:refreshIntegrations'),
    saveModelProvider: (provider: GrokModelProviderInput) => call('gw:saveModelProvider', provider),
    testModelProvider: (provider: GrokModelProviderInput) => call<GrokModelProviderTestResult>('gw:testModelProvider', provider),
    deleteModelProvider: (providerId: string) => call('gw:deleteModelProvider', { providerId }),
    startXaiLogin: () => call('gw:startXaiLogin'),
    logoutXai: () => call('gw:logoutXai'),
    refreshRuntime: () => call('gw:refreshRuntime'),
    checkGrokCoreUpdate: () => call('gw:checkGrokCoreUpdate'),
    updateGrokCore: () => call('gw:updateGrokCore'),
    configureGrokCoreUpdate: (input: { autoUpdate?: boolean; channel?: GrokCoreUpdateChannel }) => call('gw:configureGrokCoreUpdate', input),
    openGrokHome: () => call('gw:openGrokHome'),
    installSkill: input => call('gw:installSkill', input),
    installPlugin: input => call('gw:installPlugin', input),
    createPlugin: input => call('gw:createPlugin', input),
    uninstallPlugin: name => call('gw:uninstallPlugin', { name }),
    enablePlugin: name => call('gw:enablePlugin', { name }),
    disablePlugin: name => call('gw:disablePlugin', { name }),
    onSnapshot: listener => {
      let unlisten: UnlistenFn | undefined
      let disposed = false
      void listen<UiSnapshot>('gw:snapshot', event => listener(event.payload)).then(dispose => {
        if (disposed) dispose()
        else unlisten = dispose
      })
      return () => {
        disposed = true
        unlisten?.()
      }
    },
  }
}
