import type { FilePreviewMeta, FilePreviewResult, GrokCoreUpdateChannel, GrokModelProviderInput, GrokModelProviderTestResult, GrokSessionSettings, TaskAttachment, UiSnapshot, WorkspaceProject } from './types.js'

export interface GrokWorkbenchApi {
  getSnapshot: () => Promise<UiSnapshot>
  bootstrap: () => Promise<unknown>
  createTask: (title?: string, workspace?: string) => Promise<any>
  selectTask: (taskId: string) => Promise<any>
  renameTask: (taskId: string, title: string) => Promise<any>
  deleteTask: (taskId: string) => Promise<any>
  saveProject: (project: Pick<WorkspaceProject, 'name' | 'folders'> & { id?: string }) => Promise<any>
  deleteProject: (projectId: string) => Promise<any>
  setProjectPinned: (projectId: string, pinned: boolean) => Promise<any>
  archiveProjectTasks: (projectId: string) => Promise<any>
  selectProject: (projectId: string) => Promise<any>
  chooseProjectFolder: () => Promise<any>
  submit: (text: string, attachments?: TaskAttachment[]) => Promise<any>
  removeQueuedPrompt: (queueId: string) => Promise<any>
  storeAttachment: (input: { name: string; mimeType?: string; dataBase64: string }) => Promise<any>
  attachmentPreview: (path: string) => Promise<any>
  filePreview: (path: string) => Promise<FilePreviewResult>
  filePreviewMeta: (path: string) => Promise<FilePreviewMeta>
  readFileContent: (path: string) => Promise<any>
  cancel: () => Promise<any>
  resolvePermission: (requestId: string, optionId: string | null) => Promise<any>
  chooseWorkspace: () => Promise<any>
  openWorkspace: () => Promise<any>
  openPath: (path: string) => Promise<any>
  revealPath: (path: string) => Promise<any>
  openInCode: (path: string) => Promise<any>
  reconnect: () => Promise<any>
  refreshWorkspace: () => Promise<any>
  answerPlanApproval: (
    approvalId: string,
    decision: 'approve' | 'request_changes' | 'abandon',
    feedback?: string,
  ) => Promise<any>
  answerUserQuestion: (questionId: string, optionId: string | null) => Promise<any>
  listGrokSessions: () => Promise<any>
  resumeGrokSession: (sessionId: string, title?: string) => Promise<any>
  deleteGrokSession: (sessionId: string) => Promise<any>
  updateSettings: (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) => Promise<any>
  setModel: (model?: string, effort?: string) => Promise<any>
  refreshIntegrations: () => Promise<any>
  saveModelProvider: (provider: GrokModelProviderInput) => Promise<any>
  testModelProvider: (provider: GrokModelProviderInput) => Promise<GrokModelProviderTestResult>
  deleteModelProvider: (providerId: string) => Promise<any>
  startXaiLogin: () => Promise<any>
  logoutXai: () => Promise<any>
  refreshRuntime: () => Promise<any>
  checkGrokCoreUpdate: () => Promise<any>
  updateGrokCore: () => Promise<any>
  configureGrokCoreUpdate: (input: { autoUpdate?: boolean; channel?: GrokCoreUpdateChannel }) => Promise<any>
  openGrokHome: () => Promise<any>
  installSkill: (input: { name: string; dataBase64: string; overwrite?: boolean }) => Promise<any>
  installPlugin: (input: { source: string; trust?: boolean }) => Promise<any>
  createPlugin: (input: { name: string; description?: string; skillPrompt?: string; install?: boolean }) => Promise<any>
  uninstallPlugin: (name: string) => Promise<any>
  enablePlugin: (name: string) => Promise<any>
  disablePlugin: (name: string) => Promise<any>
  onSnapshot: (listener: (snapshot: UiSnapshot) => void) => () => void
}
