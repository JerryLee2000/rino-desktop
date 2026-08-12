import { copyFile, mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'

import type {
  AgentErrorKind,
  FileChange,
  GrokCoreUpdateChannel,
  GrokEvent,
  GrokModelProvider,
  GrokModelProviderInput,
  GrokRuntimeInfo,
  GrokSessionSettings,
  PermissionPrompt,
  PlanApprovalDecision,
  PlanApprovalPrompt,
  QueuedPrompt,
  TimelineItem,
  TaskAttachment,
  ToolCard,
  UiSnapshot,
  UserQuestionPrompt,
  WorkspaceProject,
} from '../shared/types.js'
import { DEFAULT_GROK_SESSION_SETTINGS } from '../shared/types.js'
import { isAppSelectableModel, providerCatalogModelId } from '../shared/model-catalog.js'
import { defaultProjectDbPath, ProjectStore, projectForWorkspace, projectRoot } from './db/projects.js'
import { defaultTaskDbPath, TaskStore } from './db/tasks.js'
import { defaultTranscriptDbPath, TranscriptStore } from './db/transcripts.js'
import { disablePlugin, enablePlugin, installPlugin, listMcpServers, listPlugins, listSkills, probeGrokRuntime, uninstallPlugin } from './grok/cli.js'
import { loadIntegrationCache, saveIntegrationCache } from './grok/integration-cache.js'
import { installSkillFromUpload } from './grok/skills-install.js'
import { createLocalPlugin } from './grok/plugin-create.js'
import { deleteModelProvider, isConfiguredExternalModel, loadModelProviders, saveModelProvider, testModelProvider } from './grok/model-providers.js'
import { GrokRuntime, type PlanApprovalResolve, type UserQuestionResolve } from './grok/runtime.js'
import { deleteGrokSession, isValidGrokSessionId, listGrokSessions, readGrokSessionTranscript } from './grok/sessions.js'
import { loadSessionSettings, saveSessionSettings, sanitizeSettings } from './grok/settings.js'
import { grokHome, resolveGrokCommand } from './grok/resolve.js'
import { GrokCoreUpdater } from './grok/core-updater.js'
import { ipcChannels } from './ipc.js'
import { listGitChanges, listWorkspaceFiles, pathsFromTool } from './workspace/fs.js'
import { deriveTaskTitle, generatedTaskTitle, shouldRefreshAutoTitle } from './task-title.js'

type PermResolve = (optionId: string | null) => void

interface AgentFailurePresentation {
  title: string
  message: string
  detail?: string
  errorKind: AgentErrorKind
  recoverable: boolean
}

type HostIpcHandler = (event?: unknown, payload?: any) => unknown
const execFileAsync = promisify(execFile)

function imageMimeType(path: string): string | undefined {
  const extension = extname(path).toLowerCase()
  return ({
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
  } as Record<string, string>)[extension]
}

function sanitizeAttachments(value: TaskAttachment[] | undefined): TaskAttachment[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 20).flatMap((attachment, index) => {
    const path = typeof attachment?.path === 'string' ? attachment.path.trim() : ''
    if (!path) return []
    const name = basename(typeof attachment.name === 'string' && attachment.name.trim() ? attachment.name : path)
    return [{
      id: typeof attachment.id === 'string' && attachment.id ? attachment.id : `attachment-${Date.now()}-${index}`,
      name,
      path: resolve(path),
      mimeType: typeof attachment.mimeType === 'string' ? attachment.mimeType : imageMimeType(path),
      size: typeof attachment.size === 'number' && Number.isFinite(attachment.size) ? attachment.size : undefined,
      kind: attachment.kind === 'image' || imageMimeType(path) ? 'image' as const : 'file' as const,
    }]
  })
}

export interface SessionHostPlatform {
  userDataPath: string
  handle: (channel: string, handler: HostIpcHandler) => void
  chooseWorkspace?: () => Promise<string | undefined>
  openPath?: (path: string) => Promise<void>
  publish?: (snapshot: UiSnapshot) => void
}

export class SessionHost {
  private runtime?: GrokRuntime
  private store: TaskStore
  private transcriptStore: TranscriptStore
  private projectStore: ProjectStore
  private seq = 0
  private snapshot: UiSnapshot
  private permResolvers = new Map<string, PermResolve>()
  private planResolvers = new Map<string, PlanApprovalResolve>()
  private questionResolvers = new Map<string, UserQuestionResolve>()
  private workspacePath = resolve(process.cwd(), 'workspaces', 'default')
  private connected = false
  private toolPaths = new Set<string>()
  private materializedToolIds = new Set<string>()
  private settings: GrokSessionSettings
  private modelProviders: GrokModelProvider[]
  private connectPromise?: Promise<void>
  private reconnectTimer?: NodeJS.Timeout
  private reconnectAttempt = 0
  private shuttingDown = false
  private xaiLoginInProgress = false
  private authReconnectPending = false
  private turnInFlight = false
  private cancelRequested = false
  private activeTurnStartedAt?: number
  private queueDrainScheduled = false
  private transcriptTimer?: NodeJS.Timeout
  private lastRuntimeErrorDetail?: string
  private integrationRefreshPromise?: Promise<{ mcpServers: Array<{ name: string; detail?: string }>; plugins: UiSnapshot['plugins']; skills: UiSnapshot['skills'] }>
  private coreUpdater: GrokCoreUpdater

  constructor(private platform: SessionHostPlatform) {
    this.store = new TaskStore(defaultTaskDbPath(platform.userDataPath))
    this.transcriptStore = new TranscriptStore(defaultTranscriptDbPath(platform.userDataPath))
    this.projectStore = new ProjectStore(defaultProjectDbPath(platform.userDataPath))
    this.settings = loadSessionSettings(platform.userDataPath)
    this.modelProviders = loadModelProviders(platform.userDataPath)
    this.coreUpdater = new GrokCoreUpdater(platform.userDataPath)
    this.snapshot = emptySnapshot(this.workspacePath, this.settings, this.modelProviders)
    this.snapshot.coreUpdate = this.coreUpdater.snapshot()
    const cached = loadIntegrationCache(platform.userDataPath)
    if (cached) {
      this.snapshot = {
        ...this.snapshot,
        plugins: cached.plugins,
        skills: cached.skills,
        mcpServers: cached.mcpServers,
      }
    }
  }

  registerIpc(): void {
    this.platform.handle(ipcChannels.getSnapshot, () => this.snapshot)

    this.platform.handle(ipcChannels.bootstrap, async () => {
      try {
        await this.bootstrap()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.createTask, async (_e, raw: { title?: string; workspace?: string }) => {
      try {
        if (this.snapshot.busy) throw new Error('Stop the running task before opening another task')
        const workspace = this.activeWorkspaceRoot()
        if (raw?.workspace && !sameWorkspace(raw.workspace, workspace)) {
          throw new Error('New tasks must use the selected project Workspace Root')
        }
        await mkdir(workspace, { recursive: true })
        const reusable = (await this.store.list(workspace)).find(task => isBlankTask(task))
        if (reusable) {
          await this.selectTask(reusable.id)
          return { ok: true, task: reusable, reused: true }
        }
        const task = await this.store.create({
          title: raw?.title?.trim() || 'New session',
          workspace,
        })
        await this.selectTask(task.id)
        return { ok: true, task }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.selectTask, async (_e, raw: { taskId: string }) => {
      try {
        await this.selectTask(raw.taskId)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.renameTask, async (_e, raw: { taskId: string; title: string }) => {
      try {
        const updated = await this.store.update(raw.taskId, { title: raw.title.trim() || 'Untitled', titleSource: 'manual' })
        if (!updated) throw new Error('Task was not found')
        await this.refreshTasks()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.deleteTask, async (_e, raw: { taskId: string }) => {
      try {
        const removesActiveTask = this.snapshot.activeTaskId === raw.taskId
        if (removesActiveTask && this.snapshot.busy) {
          throw new Error('Stop the active task before deleting it')
        }
        if (removesActiveTask) await this.flushTranscript()
        const removed = await this.store.remove(raw.taskId)
        if (!removed) throw new Error('Task was not found')
        await this.transcriptStore.remove(raw.taskId)
        const tasks = await this.store.list()
        if (removesActiveTask) {
          this.publish({ activeTaskId: undefined, timeline: [], tools: {}, plan: [], sessionId: undefined, tasks })
          const activeProject = (await this.projectStore.list()).find(project => project.id === this.snapshot.activeProjectId)
          const nextTask = activeProject
            ? tasks.find(task => sameWorkspace(task.workspace, projectRoot(activeProject)))
            : undefined
          if (nextTask) await this.selectTask(nextTask.id)
          else if (activeProject) await this.activateProject(activeProject)
          else {
            await this.runtime?.close().catch(() => undefined)
            this.runtime = undefined
            this.connected = false
            this.publish({
              tasks,
              runtime: this.disconnectedRuntimeInfo(),
            })
          }
        } else {
          await this.refreshTasks()
        }
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.chooseProjectFolder, async () => {
      try {
        const path = await this.platform.chooseWorkspace?.()
        return path ? { ok: true, path } : { ok: false, error: 'cancelled' }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.saveProject, async (_e, raw: { id?: string; name?: string; folders?: string[] }) => {
      try {
        if (this.snapshot.busy) throw new Error('Stop the running task before changing projects')
        const folders = Array.isArray(raw?.folders) ? raw.folders.map(folder => folder.trim()).filter(Boolean).slice(0, 1) : []
        for (const folder of folders) await mkdir(folder, { recursive: true })
        const project = await this.projectStore.save({ id: raw?.id, name: raw?.name?.trim() || '', folders })
        const tasks = await this.store.list()
        const projects = await this.projectStore.ensureWorkspaces(tasks.map(task => task.workspace))
        const activeTask = this.snapshot.activeTaskId ? await this.store.get(this.snapshot.activeTaskId) : undefined
        const activeBelongsToProject = Boolean(activeTask && projectForWorkspace([project], activeTask.workspace))
        this.publish({ projects, activeProjectId: project.id })
        if (!activeBelongsToProject) await this.activateProject(project)
        return { ok: true, project }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.selectProject, async (_e, raw: { projectId?: string }) => {
      try {
        if (this.snapshot.busy) throw new Error('Stop the running task before switching projects')
        const project = (await this.projectStore.list()).find(item => item.id === raw?.projectId)
        if (!project) throw new Error('Project not found')
        await this.activateProject(project)
        return { ok: true, project }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.setProjectPinned, async (_e, raw: { projectId?: string; pinned?: boolean }) => {
      try {
        const projectId = raw?.projectId?.trim()
        if (!projectId) throw new Error('Project is required')
        const project = await this.projectStore.setPinned(projectId, Boolean(raw.pinned))
        if (!project) throw new Error('Project not found')
        this.publish({ projects: await this.projectStore.list() })
        return { ok: true, project }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.archiveProjectTasks, async (_e, raw: { projectId?: string }) => {
      try {
        if (this.snapshot.busy) throw new Error('Stop the running task before archiving tasks')
        const project = (await this.projectStore.list()).find(item => item.id === raw?.projectId)
        if (!project) throw new Error('Project not found')
        const archivedIds: string[] = []
        for (const folder of project.folders) archivedIds.push(...await this.store.archiveWorkspace(folder))
        if (this.snapshot.activeTaskId && archivedIds.includes(this.snapshot.activeTaskId)) {
          await this.runtime?.close().catch(() => undefined)
          this.runtime = undefined
          this.connected = false
          this.publish({ activeTaskId: undefined, timeline: [], tools: {}, plan: [], sessionId: undefined })
          await this.activateProject(project)
        } else {
          await this.refreshTasks()
        }
        return { ok: true, archivedTaskIds: archivedIds }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.deleteProject, async (_e, raw: { projectId?: string }) => {
      try {
        const projectId = raw?.projectId?.trim()
        if (!projectId) throw new Error('Project is required')
        const project = (await this.projectStore.list()).find(item => item.id === projectId)
        if (!project) throw new Error('Project not found')
        const tasks = await this.store.list(undefined, true)
        const projectTasks = tasks.filter(task => Boolean(projectForWorkspace([project], task.workspace)))
        const removesActiveTask = Boolean(this.snapshot.activeTaskId && projectTasks.some(task => task.id === this.snapshot.activeTaskId))
        if (this.snapshot.busy && removesActiveTask) throw new Error('Stop the active task before deleting this project')

        await this.flushTranscript()
        if (removesActiveTask) {
          await this.runtime?.close().catch(() => undefined)
          this.runtime = undefined
          this.connected = false
          this.publish({ runtime: this.disconnectedRuntimeInfo() })
        }
        for (const task of projectTasks) {
          await this.store.remove(task.id)
          await this.transcriptStore.remove(task.id)
        }
        await this.projectStore.remove(projectId)

        let projects = await this.projectStore.list()
        if (!projects.length) {
          const fallback = resolve(process.cwd(), 'workspaces', 'default')
          await mkdir(fallback, { recursive: true })
          projects = await this.projectStore.ensureWorkspaces([fallback])
        }
        const remainingTasks = await this.store.list()
        this.publish({ projects, tasks: remainingTasks })
        if (removesActiveTask || this.snapshot.activeProjectId === projectId) {
          this.publish({ activeTaskId: undefined, activeProjectId: undefined, timeline: [], tools: {}, plan: [], sessionId: undefined })
          await this.activateProject(projects[0])
        }
        return { ok: true, removed: projectId, removedTaskIds: projectTasks.map(task => task.id) }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.submit, async (_e, raw: { text: string; attachments?: TaskAttachment[] }) => {
      try {
        const result = await this.submit(raw.text, raw.attachments)
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: errMsg(error), presented: true }
      }
    })

    this.platform.handle(ipcChannels.removeQueuedPrompt, async (_e, raw: { queueId?: string }) => {
      const queueId = raw?.queueId?.trim()
      if (!queueId) return { ok: false, error: 'Queued message not found' }
      const queuedPrompts = this.snapshot.queuedPrompts.filter(item => item.id !== queueId)
      if (queuedPrompts.length === this.snapshot.queuedPrompts.length) return { ok: false, error: 'Queued message not found' }
      this.publish({ queuedPrompts })
      return { ok: true }
    })

    this.platform.handle(ipcChannels.storeAttachment, async (_e, raw: { name?: string; mimeType?: string; dataBase64?: string }) => {
      try {
        const data = Buffer.from(raw?.dataBase64 || '', 'base64')
        if (!data.length) throw new Error('The pasted file is empty')
        if (data.length > 50 * 1024 * 1024) throw new Error('Attachments must be smaller than 50 MB')
        const originalName = basename(raw?.name?.trim() || 'attachment')
        const extension = extname(originalName).slice(0, 16)
        const stem = basename(originalName, extension).replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'attachment'
        const folder = resolve(this.platform.userDataPath, 'attachments')
        await mkdir(folder, { recursive: true })
        const path = resolve(folder, `${stem}-${randomUUID().slice(0, 8)}${extension}`)
        await writeFile(path, data)
        return { ok: true, path, size: data.length, mimeType: raw?.mimeType }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.attachmentPreview, async (_e, raw: { path?: string }) => {
      try {
        const path = resolve(raw?.path || '')
        const mimeType = imageMimeType(path)
        if (!mimeType) return { ok: false, error: 'Preview is only available for image files' }
        const data = await readFile(path)
        if (data.length > 12 * 1024 * 1024) return { ok: false, error: 'Image is too large to preview' }
        return { ok: true, dataUrl: `data:${mimeType};base64,${data.toString('base64')}`, mimeType, size: data.length }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.cancel, async () => {
      if (!this.snapshot.busy && !this.turnInFlight) return { ok: true }
      this.cancelRequested = true
      this.runtime?.cancel()
      const elapsed = this.activeTurnStartedAt ? Math.max(1, Math.round((Date.now() - this.activeTurnStartedAt) / 1000)) : 1
      this.appendStatus(`You stopped after ${elapsed}s`)
      for (const resolvePermission of this.permResolvers.values()) resolvePermission(null)
      for (const resolvePlan of this.planResolvers.values()) resolvePlan({ decision: 'abandon' })
      for (const resolveQuestion of this.questionResolvers.values()) resolveQuestion(null)
      this.permResolvers.clear()
      this.planResolvers.clear()
      this.questionResolvers.clear()
      this.publish({ activity: 'Stopping…', permission: undefined, planApproval: undefined, userQuestion: undefined })
      if (this.snapshot.activeTaskId) {
        await this.store.setStatus(this.snapshot.activeTaskId, 'cancelled').catch(error => this.diag(`Cancel persistence: ${errMsg(error)}`))
        await this.refreshTasks().catch(error => this.diag(`Cancel refresh: ${errMsg(error)}`))
      }
      return { ok: true }
    })

    this.platform.handle(ipcChannels.resolvePermission, async (_e, raw: { requestId: string; optionId: string | null }) => {
      const resolveFn = this.permResolvers.get(raw.requestId)
      if (!resolveFn) return { ok: false, error: 'No pending permission request' }
      this.permResolvers.delete(raw.requestId)
      resolveFn(raw.optionId)
      this.publish({ permission: undefined })
      if (this.snapshot.activeTaskId && this.snapshot.busy) {
        await this.store.setStatus(this.snapshot.activeTaskId, 'running')
        await this.refreshTasks()
      }
      return { ok: true }
    })

    this.platform.handle(ipcChannels.chooseWorkspace, async () => {
      if (this.snapshot.busy) return { ok: false, error: 'Stop the running task before changing workspace' }
      const workspace = await this.platform.chooseWorkspace?.()
      if (!workspace) return { ok: false, error: 'cancelled' }
      const project = await this.ensureProjectForRoot(workspace)
      await this.activateProject(project)
      return { ok: true, path: this.workspacePath, project }
    })

    this.platform.handle(ipcChannels.setWorkspace, async (_e, raw: { path: string }) => {
      try {
        if (this.snapshot.busy) throw new Error('Stop the running task before changing workspace')
        const workspace = raw?.path?.trim()
        if (!workspace) return { ok: false, error: 'No workspace selected' }
        await mkdir(workspace, { recursive: true })
        const project = await this.ensureProjectForRoot(workspace)
        await this.activateProject(project)
        return { ok: true, path: this.workspacePath, project }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.openWorkspace, async () => {
      if (!this.platform.openPath) return { ok: false, error: 'Open path is unavailable' }
      await this.platform.openPath(this.workspacePath)
      return { ok: true }
    })

    this.platform.handle(ipcChannels.openPath, async (_e, raw: { path: string }) => {
      try {
        if (!this.platform.openPath) throw new Error('Open path is unavailable')
        await this.platform.openPath(await this.workspacePathFor(raw.path))
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.reconnect, async () => {
      try {
        if (this.snapshot.busy) throw new Error('The current task is still running')
        await this.ensureRuntime(true)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.refreshWorkspace, async () => {
      try {
        await this.refreshWorkspaceUi()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.answerPlanApproval, async (_e, raw: {
      approvalId: string
      decision: PlanApprovalDecision
      feedback?: string
    }) => {
      const resolveFn = this.planResolvers.get(raw.approvalId)
      if (!resolveFn) return { ok: false, error: 'No pending plan approval' }
      this.planResolvers.delete(raw.approvalId)
      resolveFn({ decision: raw.decision, feedback: raw.feedback })
      this.publish({ planApproval: undefined })
      // Request-changes: seed follow-up (Grok TUI / Codeg behavior)
      if (raw.decision === 'request_changes' && raw.feedback?.trim()) {
        this.appendStatus(`Plan revision notes queued: ${raw.feedback.trim().slice(0, 200)}`)
        setTimeout(() => {
          void this.submit(`Please revise the plan based on this feedback:\n${raw.feedback!.trim()}`).catch(() => undefined)
        }, 400)
      }
      if (this.snapshot.activeTaskId) {
        await this.store.setStatus(this.snapshot.activeTaskId, 'running')
        await this.refreshTasks()
      }
      return { ok: true }
    })

    this.platform.handle(ipcChannels.answerUserQuestion, async (_e, raw: {
      questionId: string
      optionId: string | null
    }) => {
      const resolveFn = this.questionResolvers.get(raw.questionId)
      if (!resolveFn) return { ok: false, error: 'No pending question' }
      this.questionResolvers.delete(raw.questionId)
      resolveFn(raw.optionId)
      this.publish({ userQuestion: undefined })
      return { ok: true }
    })

    this.platform.handle(ipcChannels.listGrokSessions, async () => {
      try {
        const sessions = await listGrokSessions(this.workspacePath)
        this.publish({ grokSessions: sessions })
        return { ok: true, sessions }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.resumeGrokSession, async (_e, raw: { sessionId: string; title?: string }) => {
      try {
        if (!isValidGrokSessionId(raw?.sessionId || '')) throw new Error('Invalid Grok session ID')
        if (this.snapshot.busy || this.turnInFlight) throw new Error('Stop the running task before resuming another session')
        const available = (await listGrokSessions(this.workspacePath)).find(session => session.sessionId === raw.sessionId)
        if (!available) throw new Error('This Grok session does not belong to the current Workspace Root')
        const existing = (await this.store.list(this.workspacePath)).find(task => task.grokSessionId === raw.sessionId)
        if (existing) {
          await this.selectTask(existing.id)
          return { ok: true, taskId: existing.id, reused: true }
        }
        const task = await this.store.create({
          title: available.title || raw.title?.trim() || `Resume ${raw.sessionId.slice(0, 8)}`,
          workspace: this.workspacePath,
          titleSource: 'auto',
        })
        await this.store.update(task.id, { grokSessionId: raw.sessionId })
        await this.selectTask(task.id)
        return { ok: true, taskId: task.id }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.deleteGrokSession, async (_e, raw: { sessionId: string }) => {
      try {
        const sessionId = raw?.sessionId?.trim()
        if (!sessionId) throw new Error('No Grok session selected')
        if (this.snapshot.busy && this.snapshot.sessionId === sessionId) {
          throw new Error('Stop the active task before deleting its Grok session')
        }

        if (this.snapshot.sessionId === sessionId) {
          await this.runtime?.close().catch(() => undefined)
          this.runtime = undefined
          this.connected = false
          this.publish({ runtime: this.disconnectedRuntimeInfo() })
        }

        const removed = await deleteGrokSession(sessionId)
        if (!removed) throw new Error('Grok session was not found')
        const affectedTasks = await this.store.unlinkSession(sessionId)
        const grokSessions = await listGrokSessions(this.workspacePath)
        const activeWasAffected = Boolean(this.snapshot.activeTaskId && affectedTasks.includes(this.snapshot.activeTaskId))
        this.publish({
          grokSessions,
          ...(activeWasAffected ? {
            sessionId: undefined,
            timeline: [],
            tools: {},
            plan: [],
            activity: undefined,
          } : {}),
        })
        await this.refreshTasks()
        return { ok: true, removed: sessionId, affectedTaskIds: affectedTasks, sessions: grokSessions }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.updateSettings, async (_e, raw: Partial<GrokSessionSettings> & { reconnect?: boolean }) => {
      try {
        const prev = this.settings
        const next = sanitizeSettings({ ...prev, ...raw })
        const needsReconnect =
          raw.reconnect === true
          || prev.permissionMode !== next.permissionMode
          || prev.noSubagents !== next.noSubagents
          || prev.disableWebSearch !== next.disableWebSearch
          || prev.noMemory !== next.noMemory
          || prev.noPlan !== next.noPlan

        if (needsReconnect && this.snapshot.busy) {
          return { ok: false, error: 'This setting will be applied after the running task stops' }
        }

        this.settings = next
        saveSessionSettings(this.platform.userDataPath, next)
        this.publish({ settings: next })

        // Live model/effort without reconnect when process already up
        const modelChanged = prev.model !== next.model || prev.reasoningEffort !== next.reasoningEffort
        if (!needsReconnect && modelChanged && this.runtime && this.connected && next.model) {
          try {
            await this.runtime.setModel(next.model, next.reasoningEffort || undefined)
            this.runtime.setSettings(next)
            this.publish({
              activeModel: next.model || this.snapshot.activeModel,
              activeEffort: next.reasoningEffort || undefined,
            })
          } catch (error) {
            const failure = classifyAgentFailure(error)
            this.settings = prev
            this.runtime.setSettings(prev)
            saveSessionSettings(this.platform.userDataPath, prev)
            this.publish({ settings: prev })
            this.appendAgentFailure(failure)
            this.diag(`set_model: ${errMsg(error)}`)
            return { ok: false, error: failure.message, presented: true }
          }
        }

        if (!needsReconnect && this.runtime) this.runtime.setSettings(next)

        if (needsReconnect && this.snapshot.runtime.ok) {
          await this.ensureRuntime(true)
        }
        return { ok: true, settings: next, reconnected: needsReconnect }
      } catch (error) {
        const failure = classifyAgentFailure(error)
        this.appendAgentFailure(failure)
        return { ok: false, error: failure.message, presented: true }
      }
    })

    this.platform.handle(ipcChannels.setModel, async (_e, raw: { model?: string; effort?: string }) => {
      const prev = this.settings
      try {
        const model = (raw.model ?? this.settings.model).trim()
        if (!model) return { ok: false, error: 'No model selected' }
        const effortRaw = raw.effort ?? this.settings.reasoningEffort
        const effort = effortRaw ? String(effortRaw) : undefined
        const next = sanitizeSettings({
          ...this.settings,
          model,
          reasoningEffort: (effort ?? '') as GrokSessionSettings['reasoningEffort'],
        })
        if (this.runtime && this.connected) {
          await this.runtime.setModel(model, effort)
          this.runtime.setSettings(next)
        }
        this.settings = next
        saveSessionSettings(this.platform.userDataPath, next)
        this.publish({ settings: next })
        this.publish({ activeModel: model, activeEffort: effort })
        return { ok: true }
      } catch (error) {
        this.settings = prev
        this.runtime?.setSettings(prev)
        saveSessionSettings(this.platform.userDataPath, prev)
        this.publish({ settings: prev })
        const failure = classifyAgentFailure(error)
        this.appendAgentFailure(failure)
        return { ok: false, error: failure.message, presented: true }
      }
    })

    this.platform.handle(ipcChannels.refreshIntegrations, async () => {
      try {
        const { mcpServers, plugins, skills } = await this.refreshIntegrationsIncrementally()
        return { ok: true, mcpServers, plugins, skills }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.saveModelProvider, async (_e, raw: GrokModelProviderInput) => {
      try {
        this.modelProviders = saveModelProvider(this.platform.userDataPath, raw)
        const runtime = await this.refreshRuntimeSnapshot()
        this.publish({ modelProviders: this.modelProviders, runtime })
        this.diag(`Model provider ${raw.id || raw.name} updated without replacing the active ACP process`)
        return { ok: true, providers: this.modelProviders }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.revealPath, async (_e, raw: { path?: string }) => {
      try {
        const path = await this.workspacePathFor(raw?.path || '')
        if (!this.platform.openPath) throw new Error('Reveal path is unavailable')
        const info = await stat(path).catch(() => undefined)
        const folder = info?.isDirectory() ? path : dirname(path)
        await this.platform.openPath(folder)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.openInCode, async (_e, raw: { path?: string }) => {
      try {
        const path = await this.workspacePathFor(raw?.path || '')
        await execFileAsync(process.platform === 'win32' ? 'code.cmd' : 'code', ['-g', path], { windowsHide: true })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: `VS Code could not be opened: ${errMsg(error)}` }
      }
    })

    this.platform.handle(ipcChannels.filePreview, async (_e, raw: { path?: string }) => {
      const requestedPath = raw?.path?.trim() || ''
      try {
        const resolved = await this.resolvePreviewFile(requestedPath)
        if (!resolved) {
          return {
            ok: false,
            requestedPath,
            error: `File not found in the current Workspace Root: ${this.workspacePath}`,
          }
        }
        const path = resolved.path
        const info = await stat(path)
        if (!info.isFile()) throw new Error('Only files can be previewed')
        if (info.size > 60 * 1024 * 1024) throw new Error('File is larger than the 60 MB preview limit')
        const kind = previewKind(path)
        const mimeType = previewMimeType(path) || 'application/octet-stream'
        const common = {
          ok: true as const,
          kind,
          path,
          requestedPath,
          name: basename(path),
          extension: extname(path).slice(1).toLowerCase(),
          mimeType,
          size: info.size,
          modifiedAt: info.mtimeMs,
          resolvedFrom: resolved.resolvedFrom,
        }
        if (kind === 'image' || kind === 'video' || kind === 'audio') {
          const data = await readFile(path)
          return { ...common, dataUrl: `data:${mimeType};base64,${data.toString('base64')}` }
        }
        if (kind === 'pdf' || kind === 'document' || kind === 'spreadsheet') {
          const data = await readFile(path)
          return { ...common, dataBase64: data.toString('base64') }
        }
        if (kind === 'markdown' || kind === 'code' || kind === 'text') {
          if (info.size > 4 * 1024 * 1024) throw new Error('Text files larger than 4 MB cannot be previewed')
          return { ...common, text: await readFile(path, 'utf8') }
        }
        return {
          ok: false,
          requestedPath,
          error: `.${extname(path).slice(1) || 'unknown'} files are not supported by FilePreview`,
          candidates: [path],
        }
      } catch (error) {
        return { ok: false, requestedPath, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.filePreviewMeta, async (_e, raw: { path?: string }) => {
      const requestedPath = raw?.path?.trim() || ''
      try {
        const resolved = await this.resolvePreviewFile(requestedPath)
        if (!resolved) return { ok: false, requestedPath, error: 'File not found in the current Workspace Root' }
        const info = await stat(resolved.path)
        return { ok: true, requestedPath, path: resolved.path, size: info.size, modifiedAt: info.mtimeMs }
      } catch (error) {
        return { ok: false, requestedPath, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.readFileContent, async (_e, raw: { path?: string }) => {
      try {
        const path = await this.workspacePathFor(raw?.path || '')
        const info = await stat(path)
        if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error('Only text files smaller than 2 MB can be copied')
        return { ok: true, text: await readFile(path, 'utf8') }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.testModelProvider, async (_e, raw: GrokModelProviderInput) => {
      try {
        return await testModelProvider(this.platform.userDataPath, raw)
      } catch (error) {
        return { ok: false, message: 'Could not test the provider.', detail: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.deleteModelProvider, async (_e, raw: { providerId: string }) => {
      try {
        const removedProvider = this.modelProviders.find(provider => provider.id === raw.providerId)
        const removedModelIds = new Set((removedProvider?.models ?? []).map(model => providerCatalogModelId(raw.providerId, model.id)))
        this.modelProviders = deleteModelProvider(this.platform.userDataPath, raw.providerId)
        const runtime = await this.refreshRuntimeSnapshot()
        const selectedWasRemoved = removedModelIds.has(this.settings.model)
        if (selectedWasRemoved) {
          const fallback = [runtime.defaultModel, ...(runtime.models ?? [])]
            .find(model => isAppSelectableModel(model) && !removedModelIds.has(model!)) || ''
          const next = sanitizeSettings({ ...this.settings, model: fallback })
          if (fallback && this.runtime && this.connected && !this.snapshot.busy) {
            await this.runtime.setModel(fallback, next.reasoningEffort || undefined)
          }
          this.settings = next
          this.runtime?.setSettings(next)
          saveSessionSettings(this.platform.userDataPath, next)
          this.publish({ settings: next, activeModel: fallback || runtime.defaultModel })
        }
        this.publish({ modelProviders: this.modelProviders, runtime })
        this.diag(`Model provider ${raw.providerId} removed without replacing the active ACP process`)
        return { ok: true, providers: this.modelProviders }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.startXaiLogin, async () => {
      try {
        if (this.xaiLoginInProgress) return { ok: true, started: false, pending: true }
        const child = spawn(resolveGrokCommand(), ['login', '--oauth'], {
          windowsHide: true,
          stdio: 'ignore',
          env: { ...process.env, GROK_HOME: grokHome() },
        })
        this.xaiLoginInProgress = true
        let settled = false
        child.once('error', error => {
          if (settled) return
          settled = true
          this.xaiLoginInProgress = false
          this.diag(`OAuth login: ${errMsg(error)}`)
        })
        child.once('exit', (code, signal) => {
          if (settled) return
          settled = true
          this.xaiLoginInProgress = false
          void this.handleXaiLoginExit(code, signal)
        })
        return { ok: true, started: true }
      } catch (error) {
        this.xaiLoginInProgress = false
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.logoutXai, async () => {
      try {
        if (this.snapshot.busy) throw new Error('Stop the running task before signing out')
        await execFileAsync(resolveGrokCommand(), ['logout'], { windowsHide: true, timeout: 30_000 })
        await this.runtime?.close().catch(() => undefined)
        this.runtime = undefined
        this.connected = false
        this.authReconnectPending = false
        await this.refreshRuntimeSnapshot()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.refreshRuntime, async () => {
      try {
        const runtime = await this.refreshRuntimeSnapshot()
        if (!runtime.authPresent) return { ok: true, runtime }
        if (this.connected && runtime.authVerified && !this.authReconnectPending) {
          return { ok: true, runtime }
        }
        if (this.snapshot.busy) {
          this.authReconnectPending = true
          return { ok: true, runtime, pendingReconnect: true }
        }
        await this.reconnectAfterAuthentication()
        return { ok: Boolean(this.snapshot.runtime.authVerified), runtime: this.snapshot.runtime, error: this.snapshot.runtime.authError }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.checkGrokCoreUpdate, async () => {
      const state = await this.coreUpdater.check()
      this.publish({ coreUpdate: state })
      return { ok: state.status !== 'error', state, error: state.error }
    })

    this.platform.handle(ipcChannels.configureGrokCoreUpdate, async (_e, raw: { autoUpdate?: boolean; channel?: GrokCoreUpdateChannel }) => {
      try {
        const state = await this.coreUpdater.configure(raw || {})
        this.publish({ coreUpdate: state })
        return { ok: true, state }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.updateGrokCore, async () => this.installGrokCoreUpdate())

    this.platform.handle(ipcChannels.openGrokHome, async () => {
      if (!this.platform.openPath) return { ok: false, error: 'Open path is unavailable' }
      await this.platform.openPath(grokHome())
      return { ok: true }
    })

    this.platform.handle(ipcChannels.installSkill, async (_e, raw: { name?: string; dataBase64?: string; overwrite?: boolean }) => {
      try {
        const name = typeof raw?.name === 'string' ? raw.name : ''
        const dataBase64 = typeof raw?.dataBase64 === 'string' ? raw.dataBase64 : ''
        if (!name || !dataBase64) return { ok: false, error: 'Skill package is required' }
        const result = await installSkillFromUpload({
          name,
          dataBase64,
          overwrite: raw?.overwrite !== false,
        })
        if (!result.ok) return result
        const skills = await listSkills(this.workspacePath)
        this.publish({ skills })
        this.persistIntegrationCache()
        this.diag(`Installed skill: ${result.skill?.name || name}`)
        return { ok: true, skill: result.skill, skills }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.installPlugin, async (_e, raw: { source?: string; trust?: boolean }) => {
      try {
        const source = typeof raw?.source === 'string' ? raw.source.trim() : ''
        if (!source) return { ok: false, error: 'Plugin source is required (git URL, owner/repo, or local path)' }
        const result = await installPlugin(source, { trust: raw?.trust !== false })
        if (!result.ok) {
          return {
            ok: false,
            error: (result.stderr || result.stdout || 'Plugin install failed').trim().slice(0, 400),
          }
        }
        const [plugins, skills, mcpServers] = await Promise.all([
          listPlugins(),
          listSkills(this.workspacePath),
          listMcpServers(),
        ])
        this.publish({ plugins, skills, mcpServers })
        this.persistIntegrationCache()
        this.diag(`Installed plugin from: ${source}`)
        return { ok: true, plugins, skills, mcpServers }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.createPlugin, async (_e, raw: { name?: string; description?: string; skillPrompt?: string; install?: boolean }) => {
      try {
        const result = await createLocalPlugin({
          name: typeof raw?.name === 'string' ? raw.name : '',
          description: typeof raw?.description === 'string' ? raw.description : undefined,
          skillPrompt: typeof raw?.skillPrompt === 'string' ? raw.skillPrompt : undefined,
          install: raw?.install !== false,
        })
        if (!result.ok) return result
        const [plugins, skills, mcpServers] = await Promise.all([
          listPlugins(),
          listSkills(this.workspacePath),
          listMcpServers(),
        ])
        this.publish({ plugins, skills, mcpServers })
        this.persistIntegrationCache()
        this.diag(`Created plugin: ${result.name}`)
        return { ...result, plugins, skills, mcpServers }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.uninstallPlugin, async (_e, raw: { name?: string }) => {
      try {
        const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
        if (!name) return { ok: false, error: 'Plugin name is required' }
        const result = await uninstallPlugin(name)
        if (!result.ok) {
          return {
            ok: false,
            error: (result.stderr || result.stdout || 'Plugin uninstall failed').trim().slice(0, 400),
          }
        }
        const plugins = await listPlugins()
        this.publish({ plugins })
        this.persistIntegrationCache()
        this.diag(`Uninstalled plugin: ${name}`)
        return { ok: true, plugins }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.enablePlugin, async (_e, raw: { name?: string }) => {
      try {
        const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
        if (!name) return { ok: false, error: 'Plugin name is required' }
        const result = await enablePlugin(name)
        if (!result.ok) {
          return { ok: false, error: (result.stderr || result.stdout || 'Enable failed').trim().slice(0, 400) }
        }
        const plugins = await listPlugins()
        this.publish({ plugins })
        this.persistIntegrationCache()
        return { ok: true, plugins }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })

    this.platform.handle(ipcChannels.disablePlugin, async (_e, raw: { name?: string }) => {
      try {
        const name = typeof raw?.name === 'string' ? raw.name.trim() : ''
        if (!name) return { ok: false, error: 'Plugin name is required' }
        const result = await disablePlugin(name)
        if (!result.ok) {
          return { ok: false, error: (result.stderr || result.stdout || 'Disable failed').trim().slice(0, 400) }
        }
        const plugins = await listPlugins()
        this.publish({ plugins })
        this.persistIntegrationCache()
        return { ok: true, plugins }
      } catch (error) {
        return { ok: false, error: errMsg(error) }
      }
    })
  }

  async bootstrap(): Promise<void> {
    this.publish({
      bootstrapping: true,
      error: undefined,
      activity: 'Detecting Grok…',
      settings: this.settings,
      modelProviders: this.modelProviders,
    })
    await mkdir(this.workspacePath, { recursive: true })
    const runtime = await probeGrokRuntime({ includeModels: false })
    const tasks = await this.store.list()
    let projects = await this.projectStore.ensureWorkspaces(tasks.map(task => task.workspace))
    if (!projects.length) projects = await this.projectStore.ensureWorkspaces([this.workspacePath])
    const initialProject = projects[0]
    this.workspacePath = projectRoot(initialProject)
    this.publish({
      runtime,
      tasks,
      projects,
      workspacePath: this.workspacePath,
      activity: runtime.ok ? 'Connecting ACP…' : undefined,
      diagnostics: [
        ...this.snapshot.diagnostics.slice(-40),
        `Grok: ${runtime.ok ? runtime.version : runtime.detail}`,
        `Auth: ${runtime.authPresent ? 'present' : 'missing — run grok login'}`,
        runtime.defaultModel ? `Catalog model: ${runtime.defaultModel}` : '',
        `Shell settings: mode=${this.settings.permissionMode} model=${this.settings.model || 'default'} effort=${this.settings.reasoningEffort || 'default'}`,
      ].filter(Boolean),
    })
    await this.refreshWorkspaceUi()
    // Session history stays on demand. Integrations render from the local cache
    // and refresh incrementally after the task shell becomes interactive.

    if (!runtime.ok) {
      this.publish({ bootstrapping: false, error: runtime.detail, activity: undefined })
      return
    }

    try {
      await this.activateProject(initialProject)
      this.publish({ bootstrapping: false, activity: undefined })
      // Cached integration data is already visible. Refresh it after the task
      // shell is interactive, one CLI query at a time, to avoid launch spikes.
      setTimeout(() => {
        void this.refreshRuntimeSnapshot().catch(error => this.diag(`Model catalog refresh: ${errMsg(error)}`))
      }, 250)
      setTimeout(() => {
        void this.refreshIntegrationsIncrementally().catch(error => this.diag(`Integration refresh: ${errMsg(error)}`))
      }, 1_200)
      setTimeout(() => {
        void this.checkForAutomaticCoreUpdate()
      }, 2_500)
    } catch (error) {
      const failure = classifyAgentFailure(error)
      this.publish({
        bootstrapping: false,
        error: undefined,
        activity: failure.errorKind === 'connection' || failure.errorKind === 'service'
          ? 'Restoring Grok connection…'
          : undefined,
      })
      if (failure.errorKind === 'connection' || failure.errorKind === 'service') this.scheduleReconnect()
      else this.appendAgentFailure(failure)
      this.diag(`Connect failed: ${errMsg(error)}`)
    }
  }

  private persistIntegrationCache(): void {
    void saveIntegrationCache(this.platform.userDataPath, {
      workspacePath: this.workspacePath,
      plugins: this.snapshot.plugins ?? [],
      skills: this.snapshot.skills ?? [],
      mcpServers: this.snapshot.mcpServers ?? [],
    }).catch(error => this.diag(`Integration cache: ${errMsg(error)}`))
  }

  private async refreshIntegrationsIncrementally(): Promise<{
    mcpServers: Array<{ name: string; detail?: string }>
    plugins: UiSnapshot['plugins']
    skills: UiSnapshot['skills']
  }> {
    if (this.integrationRefreshPromise) return this.integrationRefreshPromise
    const operation = (async () => {
      const root = this.workspacePath
      const skills = await listSkills(root)
      if (!sameWorkspace(root, this.workspacePath)) return { mcpServers: [], plugins: [], skills: [] }
      this.publish({ skills })
      this.persistIntegrationCache()

      const mcpServers = await listMcpServers()
      if (!sameWorkspace(root, this.workspacePath)) return { mcpServers: [], plugins: [], skills: [] }
      this.publish({ mcpServers })
      this.persistIntegrationCache()

      const plugins = await listPlugins()
      if (!sameWorkspace(root, this.workspacePath)) return { mcpServers: [], plugins: [], skills: [] }
      this.publish({ plugins })
      this.persistIntegrationCache()
      return { mcpServers, plugins, skills }
    })()
    this.integrationRefreshPromise = operation
    try {
      return await operation
    } finally {
      if (this.integrationRefreshPromise === operation) this.integrationRefreshPromise = undefined
    }
  }

  private async ensureRuntime(force: boolean): Promise<void> {
    if (this.connectPromise) return this.connectPromise
    const operation = this.connectRuntime(force)
    this.connectPromise = operation
    try {
      await operation
    } finally {
      if (this.connectPromise === operation) this.connectPromise = undefined
    }
  }

  private async connectRuntime(force: boolean): Promise<void> {
    if (this.runtime && this.connected && !force) return
    await this.assertWorkspaceInvariant()
    if (this.runtime) {
      this.publish({ runtime: { ...this.snapshot.runtime, authVerified: false, authMethod: undefined } })
      await this.runtime.close().catch(() => undefined)
      this.runtime = undefined
      this.connected = false
    }

    const runtime = new GrokRuntime(this.workspacePath)
    runtime.setSettings(this.settings)
    this.runtime = runtime

    runtime.on('stderr', line => {
      if (this.runtime !== runtime) return
      const clean = stripRuntimeControlCodes(line)
      this.diag(clean)
      if (/unauthorized|forbidden|invalid api.?key|\b40[13]\b|\berror\b|internal error/i.test(clean)) {
        this.lastRuntimeErrorDetail = clean.slice(-1200)
      }
    })
    runtime.on('event', (event: GrokEvent) => {
      if (this.runtime === runtime) this.onEvent(event)
    })
    runtime.on('disconnect', (info: { expected: boolean; code?: number | null; signal?: string | null; wasBusy?: boolean }) => {
      this.onRuntimeDisconnect(runtime, info)
    })
    runtime.on('permission', (prompt: PermissionPrompt, resolveFn: PermResolve) => {
      if (this.runtime !== runtime) { resolveFn(null); return }
      this.permResolvers.set(prompt.requestId, resolveFn)
      this.publish({
        permission: prompt,
        busy: true,
        activity: 'Waiting for permission…',
      })
      if (this.snapshot.activeTaskId) {
        void this.store.setStatus(this.snapshot.activeTaskId, 'waiting_permission')
        void this.refreshTasks()
      }
    })

    runtime.on('planApproval', (prompt: PlanApprovalPrompt, resolveFn: PlanApprovalResolve) => {
      if (this.runtime !== runtime) { resolveFn({ decision: 'abandon' }); return }
      this.planResolvers.set(prompt.approvalId, resolveFn)
      this.publish({
        planApproval: prompt,
        busy: true,
        activity: 'Plan ready for review…',
      })
      if (this.snapshot.activeTaskId) {
        void this.store.setStatus(this.snapshot.activeTaskId, 'waiting_plan_review')
        void this.refreshTasks()
      }
      this.appendStatus('Grok finished planning — approve, request changes, or abandon.')
    })

    runtime.on('userQuestion', (prompt: UserQuestionPrompt, resolveFn: UserQuestionResolve) => {
      if (this.runtime !== runtime) { resolveFn(null); return }
      this.questionResolvers.set(prompt.questionId, resolveFn)
      this.publish({
        userQuestion: prompt,
        busy: true,
        activity: 'rino is asking a question…',
      })
    })

    const active = this.snapshot.activeTaskId
      ? await this.store.get(this.snapshot.activeTaskId)
      : undefined
    let sessionId: string
    try {
      sessionId = await runtime.connect(active && !isBlankTask(active) ? active.grokSessionId : undefined, this.settings)
    } catch (error) {
      const authError = runtime.authenticationError
      await runtime.close().catch(() => undefined)
      if (this.runtime === runtime) this.runtime = undefined
      this.connected = false
      this.publish({
        runtime: {
          ...this.snapshot.runtime,
          authVerified: false,
          authMethod: undefined,
          authError,
        },
      })
      throw error
    }
    this.connected = true
    this.reconnectAttempt = 0
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = undefined
    }
    this.publish({
      sessionId,
      error: undefined,
      activity: undefined,
      runtime: {
        ...this.snapshot.runtime,
        workspaceRoot: runtime.workspaceRoot,
        authPresent: this.snapshot.runtime.authPresent || runtime.isAuthenticated,
        authVerified: runtime.isAuthenticated,
        authMethod: runtime.authenticationMethod,
        authError: runtime.authenticationError,
      },
      launchPermissionMode: this.settings.permissionMode,
      activeModel: this.settings.model || this.snapshot.runtime.defaultModel,
      activeEffort: this.settings.reasoningEffort || undefined,
      settings: this.settings,
    })
    this.diag(`ACP session ${sessionId} · permission=${this.settings.permissionMode}`)

    if (!sameWorkspace(runtime.workspaceRoot, this.workspacePath)) {
      await runtime.close().catch(() => undefined)
      this.runtime = undefined
      this.connected = false
      throw new Error('Grok cwd does not match the selected Workspace Root')
    }

    if (active) {
      await this.store.update(active.id, { grokSessionId: sessionId, status: 'idle' })
      await this.refreshTasks()
    }
  }

  private onRuntimeDisconnect(
    runtime: GrokRuntime,
    info: { expected: boolean; code?: number | null; signal?: string | null; wasBusy?: boolean },
  ): void {
    if (runtime !== this.runtime) return
    this.connected = false
    if (info.expected || this.shuttingDown) return
    this.diag(`Grok connection interrupted (code=${info.code ?? 'unknown'} signal=${info.signal ?? 'none'})`)
    this.publish({
      error: undefined,
      activity: info.wasBusy ? this.snapshot.activity : 'Restoring Grok connection…',
      runtime: this.disconnectedRuntimeInfo(),
    })
    this.scheduleReconnect()
  }

  private scheduleReconnect(): void {
    if (this.shuttingDown || this.reconnectTimer || this.connectPromise || !this.snapshot.runtime.ok) return
    if (!this.snapshot.activeTaskId) return
    const delay = Math.min(15_000, 750 * 2 ** Math.min(this.reconnectAttempt, 5))
    this.reconnectAttempt += 1
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined
      void this.restoreConnection()
    }, delay)
  }

  private async restoreConnection(): Promise<void> {
    if (this.shuttingDown || this.connected) return
    try {
      await this.ensureRuntime(true)
      this.publish({ error: undefined, activity: undefined })
      this.diag('Grok connection restored')
    } catch (error) {
      this.diag(`Reconnect attempt ${this.reconnectAttempt}: ${errMsg(error)}`)
      this.publish({ error: undefined, activity: 'Restoring Grok connection…' })
      this.scheduleReconnect()
    }
  }

  private async selectTask(taskId: string): Promise<void> {
    if ((this.snapshot.busy || this.turnInFlight) && this.snapshot.activeTaskId && this.snapshot.activeTaskId !== taskId) {
      throw new Error('Stop the running task before switching tasks')
    }
    const task = await this.store.get(taskId)
    if (!task) throw new Error('Task not found')
    await this.flushTranscript()
    let transcript = await this.transcriptStore.get(task.id)
    if (task.grokSessionId && transcript?.projectionVersion !== 2) {
      const imported = await readGrokSessionTranscript(task.workspace, task.grokSessionId)
      if (imported && (imported.timeline.length || imported.plan.length)) {
        await this.transcriptStore.set(task.id, imported)
        transcript = { ...imported, projectionVersion: 2, updatedAt: new Date().toISOString() }
      }
    }
    const projects = await this.projectStore.ensureWorkspaces([task.workspace])
    const activeProject = projectForWorkspace(projects, task.workspace)
    if (!activeProject) throw new Error('Task is not attached to a project Workspace Root')
    const root = projectRoot(activeProject)
    if (!sameWorkspace(task.workspace, root)) {
      throw new Error('Task workspace does not match its project Workspace Root')
    }
    this.workspacePath = root
    await this.projectStore.setActiveTask(activeProject.id, task.id)
    const updatedProjects = await this.projectStore.list()
    this.toolPaths.clear()
    this.materializedToolIds.clear()
    this.publish({
      activeTaskId: task.id,
      activeProjectId: activeProject.id,
      projects: updatedProjects,
      workspacePath: root,
      timeline: transcript?.timeline ?? [],
      tools: transcript?.tools ?? {},
      plan: transcript?.plan ?? [],
      sessionId: task.grokSessionId,
      activity: undefined,
    })
    for (const tool of Object.values(transcript?.tools ?? {})) {
      if (tool.status === 'success' && tool.paths?.length) await this.materializeToolArtifacts(tool)
    }
    await this.refreshTasks()
    await this.refreshWorkspaceUi()
    if (isBlankTask(task)) {
      await this.runtime?.close().catch(() => undefined)
      this.runtime = undefined
      this.connected = false
      this.publish({ sessionId: undefined, activity: undefined, runtime: this.disconnectedRuntimeInfo() })
      return
    }
    await this.ensureRuntime(true)
    this.scheduleQueueDrain()
  }

  private async submit(textValue: string, attachmentValue: TaskAttachment[] = []): Promise<{ queued: boolean; queueId?: string }> {
    const text = textValue.trim()
    const attachments = sanitizeAttachments(attachmentValue)
    if (!text && !attachments.length) throw new Error('Empty prompt')
    if (this.snapshot.busy || this.turnInFlight) {
      const queued: QueuedPrompt = {
        id: `queue-${randomUUID()}`,
        taskId: this.snapshot.activeTaskId,
        text,
        attachments,
        createdAt: Date.now(),
      }
      this.publish({ queuedPrompts: [...this.snapshot.queuedPrompts, queued].slice(-20) })
      return { queued: true, queueId: queued.id }
    }

    this.turnInFlight = true
    this.cancelRequested = false
    this.activeTurnStartedAt = Date.now()

    const promptPreview = text || `Attached ${attachments[0]?.name || 'file'}`

    let taskId = this.snapshot.activeTaskId
    try {
      if (!taskId) {
        const task = await this.store.create({
          title: deriveTaskTitle(promptPreview),
          titleSource: 'auto',
          lastPromptPreview: promptPreview.slice(0, 120),
          workspace: this.workspacePath,
        })
        taskId = task.id
        this.publish({ activeTaskId: taskId })
      } else {
        const task = await this.store.get(taskId)
        if (task && ['New task', 'New session', 'Welcome', '新建任务', '新会话'].includes(task.title)) {
          await this.store.updateMeta(taskId, {
            title: deriveTaskTitle(promptPreview),
            titleSource: 'auto',
            lastPromptPreview: promptPreview.slice(0, 120),
          })
        } else {
          await this.store.updateMeta(taskId, { lastPromptPreview: promptPreview.slice(0, 120) })
        }
      }
    } catch (error) {
      this.turnInFlight = false
      this.activeTurnStartedAt = undefined
      this.cancelRequested = false
      this.publish({ busy: false, activity: undefined })
      throw error
    }

    const skillMatch = text.match(/^\$([a-z0-9][a-z0-9:_-]{0,127})(?=\s|$)/i)
    const requestedSkill = skillMatch?.[1]
    const resolvedSkill = requestedSkill
      ? (this.snapshot.skills ?? []).find(skill => skill.userInvocable !== false && skill.name.toLowerCase() === requestedSkill.toLowerCase())
      : undefined
    const translatedText = resolvedSkill && skillMatch
      ? `/${resolvedSkill.name}${text.slice(skillMatch[0].length)}`
      : text
    const attachmentContext = attachments.map((attachment, index) => (
      attachment.kind === 'image'
        ? `[Image #${index + 1}] @${attachment.path}`
        : `@${attachment.path}`
    )).join('\n')
    const agentText = [translatedText, attachmentContext].filter(Boolean).join('\n\n')

    this.appendMessage('user', text, false, attachments)
    this.publish({ busy: true, error: undefined, activity: 'rino is working…' })
    await this.store.setStatus(taskId, 'running')
    await this.refreshTasks()

    this.lastRuntimeErrorDetail = undefined
    try {
      await this.assertWorkspaceInvariant()
      if (!this.runtime || !this.connected) await this.ensureRuntime(true)
      if (!sameWorkspace(this.runtime!.workspaceRoot, this.workspacePath)) {
        throw new Error('Grok cwd does not match the selected Workspace Root')
      }
      if (this.cancelRequested) throw new Error('Cancel requested before the task started')
      await this.runtime!.send(agentText)
      await this.store.setStatus(taskId, this.cancelRequested ? 'cancelled' : 'completed')
      if (this.runtime?.activeSessionId) {
        const sessionId = this.runtime.activeSessionId
        await this.store.update(taskId, { grokSessionId: sessionId })
        await this.refreshGeneratedTaskTitle(taskId, sessionId)
      }
    } catch (error) {
      const rawError = errMsg(error)
      if (this.cancelRequested || /cancelled|canceled|cancel requested/i.test(rawError)) {
        await this.store.setStatus(taskId, 'cancelled')
        return { queued: false }
      }
      const presentationError = /internal error|unknown error/i.test(rawError) && this.lastRuntimeErrorDetail
        ? new Error(this.lastRuntimeErrorDetail)
        : error
      let failure = classifyAgentFailure(presentationError)
      const selectedProvider = this.modelProviderForModel(this.settings.model)
      const externalModel = Boolean(selectedProvider || isConfiguredExternalModel(this.settings.model))
      if (failure.errorKind === 'authentication' && externalModel) {
        failure = {
          title: `${selectedProvider?.name || 'Model provider'} API authentication failed`,
          message: `The API key for ${selectedProvider?.name || this.settings.model} was rejected. Update or test this provider in Settings, then retry.`,
          detail: failure.detail,
          errorKind: 'model',
          recoverable: true,
        }
      }
      this.appendAgentFailure(failure)
      this.publish({ error: undefined })
      if (failure.errorKind === 'authentication') {
        this.runtime?.markAuthenticationInvalid(failure.detail || failure.message)
        this.publish({
          runtime: {
            ...this.snapshot.runtime,
            authVerified: false,
            authMethod: undefined,
            authError: failure.detail || failure.message,
          },
        })
      } else if (failure.errorKind === 'connection') {
        this.connected = false
        this.scheduleReconnect()
      }
      await this.store.setStatus(taskId, 'failed')
      throw error
    } finally {
      this.finishStreaming()
      for (const resolvePermission of this.permResolvers.values()) resolvePermission(null)
      for (const resolvePlan of this.planResolvers.values()) resolvePlan({ decision: 'abandon' })
      for (const resolveQuestion of this.questionResolvers.values()) resolveQuestion(null)
      this.permResolvers.clear()
      this.planResolvers.clear()
      this.questionResolvers.clear()
      this.turnInFlight = false
      this.activeTurnStartedAt = undefined
      this.cancelRequested = false
      this.publish({ busy: false, activity: undefined, permission: undefined, planApproval: undefined, userQuestion: undefined })
      await this.refreshTasks().catch(error => this.diag(`Task refresh: ${errMsg(error)}`))
      await this.refreshWorkspaceUi().catch(error => this.diag(`Workspace refresh: ${errMsg(error)}`))
      if (this.authReconnectPending) {
        await this.reconnectAfterAuthentication().catch(error => this.diag(`Authentication reconnect: ${errMsg(error)}`))
      }
      this.scheduleQueueDrain()
    }
    return { queued: false }
  }

  private scheduleQueueDrain(): void {
    if (this.queueDrainScheduled || this.shuttingDown || !this.snapshot.queuedPrompts.length) return
    this.queueDrainScheduled = true
    setTimeout(() => {
      this.queueDrainScheduled = false
      void this.drainQueuedPrompt()
    }, 0)
  }

  private async drainQueuedPrompt(): Promise<void> {
    if (this.shuttingDown || this.snapshot.busy || this.turnInFlight) return
    const activeTaskId = this.snapshot.activeTaskId
    if (!activeTaskId) return
    const nextIndex = this.snapshot.queuedPrompts.findIndex(item => item.taskId === activeTaskId)
    if (nextIndex < 0) return
    const next = this.snapshot.queuedPrompts[nextIndex]
    this.publish({ queuedPrompts: this.snapshot.queuedPrompts.filter((_, index) => index !== nextIndex) })
    try {
      await this.submit(next.text, next.attachments)
    } catch {
      // The normal submit path already presents the failure in the transcript.
    }
  }

  private onEvent(event: GrokEvent): void {
    if (event.type === 'text.delta') {
      this.appendDelta('assistant', event.text)
      this.publish({ activity: 'Streaming response…' })
      return
    }
    if (event.type === 'thinking.delta') {
      this.appendDelta('thinking', event.text)
      this.publish({ activity: 'Thinking…' })
      return
    }
    if (event.type === 'tool.started' || event.type === 'tool.updated') {
      const prev = this.snapshot.tools[event.tool.id]
      const paths = event.tool.paths
        ?? pathsFromTool(event.tool.title, event.tool.details)
        ?? prev?.paths
      const tool: ToolCard = {
        ...prev,
        ...event.tool,
        details: event.tool.details ?? prev?.details,
        summary: event.tool.summary ?? prev?.summary,
        paths: paths?.length ? paths : prev?.paths,
        completedAt: event.tool.status === 'success' || event.tool.status === 'failed'
          ? Date.now()
          : prev?.completedAt,
      }
      if (tool.paths) {
        for (const p of tool.paths) this.toolPaths.add(p)
      }
      const tools = { ...this.snapshot.tools, [tool.id]: tool }
      let timeline = this.snapshot.timeline
      if (!prev) {
        timeline = [...timeline, { id: `tl-${Date.now()}-${this.seq++}`, type: 'tool', toolId: tool.id }]
      }
      this.publish({
        tools,
        timeline,
        activity: tool.status === 'running' ? `Tool · ${tool.title}` : this.snapshot.activity,
      })
      if (tool.status === 'failed' && prev?.status !== 'failed') {
        const detail = formatUnknown(tool.details)
        if (/zero data retention|output\.upload_url/i.test(detail)) this.appendAgentFailure(classifyAgentFailure(new Error(detail)))
      }
      if (tool.status === 'success' && tool.paths?.length) void this.materializeToolArtifacts(tool)
      void this.mergeToolChanges()
      return
    }
    if (event.type === 'plan.updated') {
      this.publish({
        plan: event.entries,
        activity: 'Plan updated',
      })
      if (this.snapshot.activeTaskId) {
        void this.store.setStatus(this.snapshot.activeTaskId, 'waiting_plan_review')
        void this.refreshTasks()
      }
      return
    }
    if (event.type === 'model.changed') {
      this.publish({
        activeModel: event.modelId ?? this.snapshot.activeModel,
        activeEffort: event.reasoningEffort ?? this.snapshot.activeEffort,
      })
      this.diag(`Model: ${event.modelId ?? '?'}${event.reasoningEffort ? ` / effort ${event.reasoningEffort}` : ''}`)
      return
    }
    if (event.type === 'session.completed') {
      this.finishStreaming()
      this.publish({ activity: undefined })
      void this.refreshWorkspaceUi()
      return
    }
    if (event.type === 'runtime.error') {
      this.appendAgentFailure({
        title: event.title || 'Grok could not continue',
        message: event.message,
        detail: event.detail,
        errorKind: event.errorKind || 'unknown',
        recoverable: event.recoverable ?? true,
      })
      return
    }
    if (event.type === 'status') {
      // Runtime lifecycle messages belong in diagnostics. Putting them in the
      // conversation makes a brand-new task look non-empty and hides its start UI.
      this.diag(event.text)
    }
  }

  private async mergeToolChanges(): Promise<void> {
    const root = this.workspacePath
    const git = await listGitChanges(root)
    if (!sameWorkspace(root, this.workspacePath)) return
    const fromTools: FileChange[] = [...this.toolPaths].map(path => ({
      path: path.replace(/\\/g, '/'),
      status: '?' as const,
    }))
    const map = new Map<string, FileChange>()
    for (const c of fromTools) map.set(c.path, c)
    for (const c of git) map.set(c.path, c)
    this.publish({ changes: [...map.values()].slice(0, 50) })
  }

  private async refreshWorkspaceUi(): Promise<void> {
    try {
      const root = this.workspacePath
      const [files, gitChanges] = await Promise.all([
        listWorkspaceFiles(root, { limit: 100 }),
        listGitChanges(root),
      ])
      if (!sameWorkspace(root, this.workspacePath)) return
      const map = new Map<string, FileChange>()
      for (const p of this.toolPaths) {
        map.set(p.replace(/\\/g, '/'), { path: p.replace(/\\/g, '/'), status: '?' })
      }
      for (const c of gitChanges) map.set(c.path, c)
      this.publish({
        files,
        changes: [...map.values()].slice(0, 50),
      })
    } catch (error) {
      this.diag(`Workspace refresh: ${errMsg(error)}`)
    }
  }

  private async refreshRuntimeSnapshot(): Promise<GrokRuntimeInfo> {
    const probed = await probeGrokRuntime()
    const runtime: GrokRuntimeInfo = {
      ...probed,
      workspaceRoot: this.connected ? this.runtime?.workspaceRoot : this.workspacePath,
      authVerified: Boolean(this.connected && this.runtime?.isAuthenticated),
      authMethod: this.connected ? this.runtime?.authenticationMethod : undefined,
      authError: this.runtime?.authenticationError,
    }
    this.publish({ runtime })
    return runtime
  }

  private async checkForAutomaticCoreUpdate(): Promise<void> {
    const state = await this.coreUpdater.check()
    this.publish({ coreUpdate: state })
    if (state.autoUpdate && state.updateAvailable && !this.snapshot.busy && !this.turnInFlight && !this.xaiLoginInProgress) {
      await this.installGrokCoreUpdate()
    }
  }

  private async installGrokCoreUpdate(): Promise<{ ok: boolean; state: UiSnapshot['coreUpdate']; error?: string }> {
    if (this.snapshot.busy || this.turnInFlight) {
      return { ok: false, state: this.snapshot.coreUpdate, error: 'Stop the running task before updating Grok Build.' }
    }
    if (this.xaiLoginInProgress) {
      return { ok: false, state: this.snapshot.coreUpdate, error: 'Finish xAI sign-in before updating Grok Build.' }
    }

    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    await this.runtime?.close().catch(() => undefined)
    this.runtime = undefined
    this.connected = false
    this.publish({
      activity: 'Updating Grok Build…',
      runtime: this.disconnectedRuntimeInfo(),
      coreUpdate: { ...this.snapshot.coreUpdate, status: 'updating', error: undefined, message: 'Preparing the official Grok Build update…' },
    })

    const state = await this.coreUpdater.update()
    this.publish({ coreUpdate: state })
    if (state.status === 'error') {
      await this.refreshRuntimeSnapshot().catch(() => undefined)
      await this.ensureRuntime(true).catch(error => this.diag(`Previous Grok kernel reconnect: ${errMsg(error)}`))
      this.publish({ activity: undefined })
      return { ok: false, state, error: state.error }
    }

    try {
      const runtime = await this.refreshRuntimeSnapshot()
      if (!runtime.ok) throw new Error(runtime.detail)
      await this.ensureRuntime(true)
      const ready = this.coreUpdater.markReady(extractVersion(runtime.version))
      this.publish({ coreUpdate: ready, activity: undefined })
      return { ok: true, state: ready }
    } catch (error) {
      this.runtime = undefined
      this.connected = false
      const failed = await this.coreUpdater.rollbackAfterReconnectFailure(error)
      this.publish({ coreUpdate: failed, activity: 'Restoring the previous Grok Build kernel…' })
      await this.refreshRuntimeSnapshot().catch(() => undefined)
      await this.ensureRuntime(true).catch(reconnectError => this.diag(`Kernel rollback reconnect: ${errMsg(reconnectError)}`))
      this.publish({ activity: undefined })
      return { ok: false, state: failed, error: failed.error }
    }
  }

  private modelProviderForModel(modelId: string): GrokModelProvider | undefined {
    if (!modelId) return undefined
    return this.modelProviders.find(provider => provider.models.some(model => (
      providerCatalogModelId(provider.id, model.id) === modelId
    )))
  }

  private async materializeToolArtifacts(tool: ToolCard): Promise<void> {
    if (this.materializedToolIds.has(tool.id)) return
    this.materializedToolIds.add(tool.id)
    const sessionRoot = resolve(grokHome(), 'sessions')
    const sessionFolder = this.snapshot.sessionId
      ? resolve(sessionRoot, encodeURIComponent(this.workspacePath), this.snapshot.sessionId)
      : undefined
    const destinationFolder = resolve(this.workspacePath, 'generated', safePathSegment(tool.title || tool.kind || 'output'))
    const nextPaths: string[] = []
    let copied = false
    for (const rawPath of tool.paths ?? []) {
      const candidates = isAbsolute(rawPath)
        ? [resolve(rawPath)]
        : [resolve(this.workspacePath, rawPath), ...(sessionFolder ? [resolve(sessionFolder, rawPath)] : [])]
      let source: string | undefined
      for (const candidate of candidates) {
        try {
          if ((await stat(candidate)).isFile()) { source = candidate; break }
        } catch { /* Try the next candidate. */ }
      }
      if (!source) { nextPaths.push(rawPath); continue }
      if (isPathInside(this.workspacePath, source)) { nextPaths.push(source); continue }
      if (!isPathInside(sessionRoot, source)) { nextPaths.push(rawPath); continue }
      try {
        await mkdir(destinationFolder, { recursive: true })
        const destination = await availableDestination(destinationFolder, basename(source))
        await copyFile(source, destination)
        nextPaths.push(destination)
        this.toolPaths.delete(rawPath)
        this.toolPaths.delete(rawPath.replace(/\\/g, '/'))
        this.toolPaths.add(relative(this.workspacePath, destination).replace(/\\/g, '/'))
        copied = true
      } catch (error) {
        this.diag(`Generated file copy failed: ${errMsg(error)}`)
        nextPaths.push(rawPath)
      }
    }
    if (!copied) return
    const current = this.snapshot.tools[tool.id]
    if (current) this.publish({ tools: { ...this.snapshot.tools, [tool.id]: { ...current, paths: nextPaths } } })
    await this.refreshWorkspaceUi()
  }

  private async resolvePreviewFile(requestedPath: string): Promise<{
    path: string
    resolvedFrom: 'exact' | 'workspace-relative' | 'workspace-search'
  } | undefined> {
    if (!requestedPath) return undefined
    const raw = requestedPath.replace(/^["']|["']$/g, '')
    const exact = isAbsolute(raw) ? resolve(raw) : resolve(this.workspacePath, raw)
    const allowedExact = await this.workspacePathFor(exact, true).catch(() => undefined)
    if (allowedExact && (await stat(allowedExact)).isFile()) return { path: allowedExact, resolvedFrom: 'exact' }

    const normalized = raw.replace(/\\/g, '/').replace(/^\.\//, '')
    const relativeCandidate = resolve(this.workspacePath, normalized)
    if (await isRegularWorkspaceFile(this.workspacePath, relativeCandidate)) {
      return { path: relativeCandidate, resolvedFrom: 'workspace-relative' }
    }

    const relativeMatch = this.snapshot.files.find(file =>
      !file.isDirectory && file.relativePath.replace(/\\/g, '/').toLowerCase() === normalized.toLowerCase())
    if (relativeMatch && await isRegularWorkspaceFile(this.workspacePath, relativeMatch.absolutePath)) {
      return { path: resolve(relativeMatch.absolutePath), resolvedFrom: 'workspace-search' }
    }

    const wantedName = basename(raw).toLowerCase()
    const knownMatches = [
      ...this.snapshot.files.filter(file => !file.isDirectory && file.name.toLowerCase() === wantedName).map(file => file.absolutePath),
      ...[...this.toolPaths].map(path => resolve(this.workspacePath, path)).filter(path => basename(path).toLowerCase() === wantedName),
    ]
    for (const candidate of knownMatches) {
      if (await isRegularWorkspaceFile(this.workspacePath, candidate)) {
        return { path: resolve(candidate), resolvedFrom: 'workspace-search' }
      }
    }

    const discovered = await findWorkspaceFile(this.workspacePath, wantedName)
    return discovered ? { path: discovered, resolvedFrom: 'workspace-search' } : undefined
  }

  private disconnectedRuntimeInfo(authError = this.snapshot.runtime.authError): GrokRuntimeInfo {
    return {
      ...this.snapshot.runtime,
      workspaceRoot: this.workspacePath,
      authVerified: false,
      authMethod: undefined,
      authError,
    }
  }

  private async workspacePathFor(input: string, allowAttachments = true): Promise<string> {
    const raw = String(input || '').trim().replace(/^["']|["']$/g, '')
    if (!raw) throw new Error('A workspace path is required')
    const candidate = isAbsolute(raw) ? resolve(raw) : resolve(this.workspacePath, raw)
    const candidatePath = await realpath(candidate)
    const roots = [this.workspacePath, ...(allowAttachments ? [resolve(this.platform.userDataPath, 'attachments')] : [])]
    for (const root of roots) {
      const rootPath = await realpath(root).catch(() => undefined)
      if (rootPath && isPathInside(rootPath, candidatePath)) return candidatePath
    }
    throw new Error('Path is outside the current Workspace Root and attachment storage')
  }

  private async handleXaiLoginExit(code: number | null, signal: NodeJS.Signals | null): Promise<void> {
    const runtime = await this.refreshRuntimeSnapshot()
    if (code !== 0) {
      const authError = `xAI sign-in did not complete (code=${code ?? 'unknown'} signal=${signal ?? 'none'})`
      this.publish({ runtime: { ...runtime, authVerified: false, authError } })
      this.diag(authError)
      return
    }
    if (!runtime.authPresent) {
      const authError = 'xAI sign-in completed without saving a local credential.'
      this.publish({ runtime: { ...runtime, authVerified: false, authError } })
      this.diag(authError)
      return
    }
    this.authReconnectPending = true
    if (this.snapshot.busy) {
      this.publish({ runtime: { ...runtime, authVerified: false, authError: undefined } })
      this.diag('xAI sign-in completed; ACP authentication will refresh when the running task finishes')
      return
    }
    await this.reconnectAfterAuthentication()
  }

  private async reconnectAfterAuthentication(): Promise<void> {
    if (this.snapshot.busy) {
      this.authReconnectPending = true
      return
    }
    this.authReconnectPending = false
    this.publish({
      activity: 'Verifying xAI sign-in…',
      runtime: { ...this.snapshot.runtime, authVerified: false, authMethod: undefined, authError: undefined },
    })
    try {
      await this.ensureRuntime(true)
      const runtime = await this.refreshRuntimeSnapshot()
      if (!runtime.authVerified) throw new Error('The Grok ACP process did not verify the saved xAI credential.')
      this.publish({ activity: undefined })
      this.diag(`xAI authentication verified through ${runtime.authMethod || 'ACP'}`)
    } catch (error) {
      const authError = errMsg(error)
      this.publish({
        activity: undefined,
        runtime: {
          ...this.snapshot.runtime,
          authVerified: false,
          authMethod: undefined,
          authError,
        },
      })
      this.diag(`xAI authentication handshake: ${authError}`)
    }
  }

  private appendDelta(role: 'assistant' | 'thinking', text: string): void {
    if (!text) return
    let streamingId: string | undefined
    for (let index = this.snapshot.timeline.length - 1; index >= 0; index -= 1) {
      const item = this.snapshot.timeline[index]
      if (item.type === 'message' && item.role === 'user') break
      if (item.type === 'message' && item.role === role && item.streaming) {
        streamingId = item.id
        break
      }
    }
    if (streamingId) {
      const timeline = this.snapshot.timeline.map(item =>
        item.id === streamingId && item.type === 'message'
          ? { ...item, text: item.text + text }
          : item,
      )
      this.publish({ timeline })
      return
    }
    this.appendMessage(role, text, true)
  }

  private appendMessage(
    role: 'user' | 'assistant' | 'thinking' | 'status' | 'error',
    text: string,
    streaming = false,
    attachments?: TaskAttachment[],
  ): void {
    const item: TimelineItem = {
      id: `tl-${Date.now()}-${this.seq++}`,
      type: 'message',
      role,
      text,
      streaming,
      attachments,
      createdAt: Date.now(),
    }
    this.publish({ timeline: [...this.snapshot.timeline, item].slice(-400) })
  }

  private appendAgentFailure(failure: AgentFailurePresentation): void {
    const item: TimelineItem = {
      id: `tl-${Date.now()}-${this.seq++}`,
      type: 'message',
      role: 'error',
      title: failure.title,
      text: failure.message,
      detail: failure.detail,
      errorKind: failure.errorKind,
      recoverable: failure.recoverable,
      createdAt: Date.now(),
    }
    this.publish({ timeline: [...this.snapshot.timeline, item].slice(-400) })
  }

  private appendStatus(text: string): void {
    this.appendMessage('status', text)
  }

  private finishStreaming(): void {
    const timeline = this.snapshot.timeline.map(item =>
      item.type === 'message' && item.streaming ? { ...item, streaming: false } : item,
    )
    this.publish({ timeline })
  }

  private async refreshTasks(): Promise<void> {
    const tasks = await this.store.list()
    const projects = await this.projectStore.ensureWorkspaces(tasks.map(task => task.workspace))
    const activeTask = this.snapshot.activeTaskId ? tasks.find(task => task.id === this.snapshot.activeTaskId) : undefined
    this.publish({
      tasks,
      projects,
      activeProjectId: activeTask ? projectForWorkspace(projects, activeTask.workspace)?.id : this.snapshot.activeProjectId,
    })
  }

  private async activateProject(project: WorkspaceProject): Promise<void> {
    const root = projectRoot(project)
    await mkdir(root, { recursive: true })
    const tasks = await this.store.list(root)
    const task = tasks.find(item => item.id === project.activeTaskId)
      ?? tasks[0]
      ?? await this.store.create({ title: 'New task', workspace: root })
    this.workspacePath = root
    this.publish({
      activeProjectId: project.id,
      workspacePath: root,
      files: [],
      changes: [],
    })
    await this.selectTask(task.id)
  }

  private async refreshGeneratedTaskTitle(taskId: string, sessionId: string): Promise<void> {
    const task = await this.store.get(taskId)
    if (!task || !shouldRefreshAutoTitle(task)) return

    // Grok writes summary.json at turn completion. A short retry covers the
    // filesystem flush without making a second model request just for naming.
    for (const delay of [0, 120, 320]) {
      if (delay) await new Promise(resolveDelay => setTimeout(resolveDelay, delay))
      const session = (await listGrokSessions(task.workspace)).find(item => item.sessionId === sessionId)
      const title = generatedTaskTitle(session?.title)
      if (!title) continue
      await this.store.update(taskId, { title, titleSource: 'auto' })
      return
    }
  }

  private activeWorkspaceRoot(): string {
    const project = this.snapshot.projects.find(item => item.id === this.snapshot.activeProjectId)
    return project ? projectRoot(project) : resolve(this.workspacePath)
  }

  private async ensureProjectForRoot(workspace: string): Promise<WorkspaceProject> {
    const root = resolve(workspace)
    const projects = await this.projectStore.ensureWorkspaces([root])
    const project = projectForWorkspace(projects, root)
    if (!project) throw new Error('Could not create a project for this Workspace Root')
    return project
  }

  private async assertWorkspaceInvariant(): Promise<void> {
    const root = resolve(this.workspacePath)
    const project = this.snapshot.projects.find(item => item.id === this.snapshot.activeProjectId)
    if (!project) throw new Error('Select a project before starting Grok')
    if (!sameWorkspace(projectRoot(project), root)) {
      throw new Error('Selected project and Workspace Root are out of sync')
    }
    if (this.snapshot.workspacePath && !sameWorkspace(this.snapshot.workspacePath, root)) {
      throw new Error('Displayed Workspace Root and runtime cwd are out of sync')
    }
    if (this.snapshot.activeTaskId) {
      const task = await this.store.get(this.snapshot.activeTaskId)
      if (!task || !sameWorkspace(task.workspace, root)) {
        throw new Error('Active task does not belong to the selected Workspace Root')
      }
    }
  }

  private diag(line: string): void {
    this.publish({
      diagnostics: [...this.snapshot.diagnostics.slice(-100), line],
    })
  }

  private publish(patch: Partial<UiSnapshot>): void {
    const next = { ...this.snapshot, ...patch }
    const activeProject = next.projects.find(project => project.id === next.activeProjectId)
    if (activeProject) next.workspacePath = projectRoot(activeProject)
    this.snapshot = next
    this.platform.publish?.(this.snapshot)
    if ('timeline' in patch || 'tools' in patch || 'plan' in patch) this.scheduleTranscriptPersist()
  }

  private scheduleTranscriptPersist(): void {
    if (!this.snapshot.activeTaskId) return
    if (this.transcriptTimer) clearTimeout(this.transcriptTimer)
    this.transcriptTimer = setTimeout(() => {
      this.transcriptTimer = undefined
      void this.flushTranscript()
    }, 500)
  }

  private async flushTranscript(): Promise<void> {
    if (this.transcriptTimer) clearTimeout(this.transcriptTimer)
    this.transcriptTimer = undefined
    const taskId = this.snapshot.activeTaskId
    if (!taskId) return
    await this.transcriptStore.set(taskId, {
      timeline: this.snapshot.timeline,
      tools: this.snapshot.tools,
      plan: this.snapshot.plan,
    })
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true
    await this.flushTranscript().catch(() => undefined)
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    await this.runtime?.close().catch(() => undefined)
    this.runtime = undefined
  }
}

function emptySnapshot(
  workspacePath: string,
  settings: GrokSessionSettings,
  modelProviders: GrokModelProvider[],
): UiSnapshot {
  return {
    bootstrapping: true,
    runtime: {
      command: 'grok',
      workspaceRoot: workspacePath,
      ok: false,
      detail: 'Starting…',
      authPresent: false,
      models: [],
    },
    tasks: [],
    projects: [],
    workspacePath,
    busy: false,
    queuedPrompts: [],
    timeline: [],
    tools: {},
    plan: [],
    diagnostics: [],
    files: [],
    changes: [],
    grokSessions: [],
    settings: settings ?? { ...DEFAULT_GROK_SESSION_SETTINGS },
    mcpServers: [],
    plugins: [],
    skills: [],
    modelProviders,
    coreUpdate: {
      updateAvailable: false,
      channel: 'stable',
      autoUpdate: true,
      status: 'idle',
    },
  }
}

function extractVersion(value?: string): string | undefined {
  return value?.match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/)?.[1]
}

function isBlankTask(task: { title: string; status: string; lastPromptPreview?: string }): boolean {
  return task.status === 'idle'
    && !task.lastPromptPreview
    && ['New task', 'New session', 'Welcome', '新建任务', '新会话'].includes(task.title)
}

function classifyAgentFailure(error: unknown): AgentFailurePresentation {
  const raw = error instanceof Error ? error.message : String(error)
  const message = raw.trim() || 'Unknown Grok error'
  const lower = message.toLowerCase()
  const detail = message.slice(0, 1200)

  if (/zero data retention|output\.upload_url|presigned upload/i.test(lower)) {
    return {
      title: 'Video output storage is required',
      message: 'This xAI team uses Zero Data Retention. Add a one-time presigned upload URL for video output, or disable ZDR for the team, then run the video request again.',
      detail,
      errorKind: 'storage',
      recoverable: true,
    }
  }

  if (/unauthorized|forbidden|authentication|not authenticated|invalid api.?key|\b401\b|\b403\b/.test(lower)) {
    return {
      title: 'Sign-in required',
      message: 'The model provider rejected this request. Check the account or API key in Settings, then try again.',
      detail,
      errorKind: 'authentication',
      recoverable: true,
    }
  }
  if (/rate.?limit|too many requests|quota|capacity|\b429\b/.test(lower)) {
    return {
      title: 'Model is temporarily rate limited',
      message: 'The provider could not accept this request right now. Wait briefly or choose another model, then retry.',
      detail,
      errorKind: 'rate_limit',
      recoverable: true,
    }
  }
  if (/context length|context window|too many tokens|token limit|maximum context/.test(lower)) {
    return {
      title: 'Conversation is too long for this model',
      message: 'Start a new task, compact the conversation, or choose a model with a larger context window.',
      detail,
      errorKind: 'context',
      recoverable: true,
    }
  }
  if (/acp session replaced|agent exited|process is not running|epipe|econnreset|connection|channel closed|socket|transport/.test(lower)) {
    return {
      title: 'Connection interrupted',
      message: 'The runtime disconnected while processing this message. rino is restoring the session automatically.',
      detail: lower.includes('acp session replaced')
        ? 'The request was not repeated automatically to avoid running file or terminal actions twice.'
        : detail,
      errorKind: 'connection',
      recoverable: true,
    }
  }
  if (/model|provider|deployment|endpoint|unsupported.*effort|not found/.test(lower)) {
    return {
      title: 'Model request failed',
      message: 'The selected model could not complete this request. Review the model configuration or choose another model.',
      detail,
      errorKind: 'model',
      recoverable: true,
    }
  }
  if (/overloaded|service unavailable|bad gateway|gateway timeout|internal server|\b50[0234]\b/.test(lower)) {
    return {
      title: 'Model service unavailable',
      message: 'The provider is temporarily unavailable. The task is still here and can be retried when the service recovers.',
      detail,
      errorKind: 'service',
      recoverable: true,
    }
  }
  return {
    title: 'Grok could not complete this request',
    message: 'The task stopped before a response was completed. Review the details below and try again.',
    detail,
    errorKind: 'unknown',
    recoverable: true,
  }
}

function errMsg(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message === 'ACP session replaced' ? 'Grok session changed' : message
}

function formatUnknown(value: unknown): string {
  if (typeof value === 'string') return value
  try { return JSON.stringify(value) } catch { return String(value) }
}

function previewMimeType(path: string): string | undefined {
  const extension = extname(path).toLowerCase()
  return imageMimeType(path) ?? ({
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.xls': 'application/vnd.ms-excel',
    '.csv': 'text/csv',
    '.md': 'text/markdown', '.mdx': 'text/markdown',
  } as Record<string, string>)[extension]
}

function previewKind(path: string): 'pdf' | 'document' | 'spreadsheet' | 'image' | 'markdown' | 'code' | 'text' | 'video' | 'audio' | 'system' {
  const extension = extname(path).toLowerCase()
  if (imageMimeType(path)) return 'image'
  if (extension === '.pdf') return 'pdf'
  if (extension === '.docx') return 'document'
  if (new Set(['.xlsx', '.xls', '.csv']).has(extension)) return 'spreadsheet'
  if (new Set(['.mp4', '.webm', '.mov']).has(extension)) return 'video'
  if (new Set(['.mp3', '.wav', '.ogg']).has(extension)) return 'audio'
  if (new Set(['.md', '.mdx']).has(extension)) return 'markdown'
  if (new Set([
    '.json', '.jsonl', '.js', '.jsx', '.ts', '.tsx', '.css', '.scss', '.less',
    '.html', '.htm', '.xml', '.yml', '.yaml', '.toml', '.ini', '.env', '.py',
    '.rs', '.go', '.java', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.rb',
    '.swift', '.kt', '.kts', '.sql', '.sh', '.ps1', '.bat', '.cmd',
  ]).has(extension)) return 'code'
  if (new Set(['.txt', '.log']).has(extension)) return 'text'
  return 'system'
}

async function isRegularWorkspaceFile(root: string, candidate: string): Promise<boolean> {
  try {
    const [rootPath, candidatePath] = await Promise.all([realpath(root), realpath(candidate)])
    return isPathInside(rootPath, candidatePath) && (await stat(candidatePath)).isFile()
  } catch {
    return false
  }
}

async function findWorkspaceFile(root: string, wantedName: string): Promise<string | undefined> {
  const skipped = new Set(['node_modules', '.git', 'target', 'dist', 'release', 'build', '.next', '.cache', '__pycache__'])
  const queue: Array<{ dir: string; depth: number }> = [{ dir: resolve(root), depth: 0 }]
  let visited = 0
  while (queue.length && visited < 2_500) {
    const current = queue.shift()!
    let entries
    try {
      entries = await readdir(current.dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      visited += 1
      if (visited >= 2_500) break
      const candidate = resolve(current.dir, entry.name)
      if (entry.isFile() && entry.name.toLowerCase() === wantedName) return candidate
      if (entry.isDirectory() && current.depth < 6 && !skipped.has(entry.name) && !entry.name.startsWith('.')) {
        queue.push({ dir: candidate, depth: current.depth + 1 })
      }
    }
  }
  return undefined
}

function isPathInside(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function sameWorkspace(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const normalized = resolve(value).normalize('NFC').replace(/[\\/]+$/, '')
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized
  }
  return normalize(left) === normalize(right)
}

function safePathSegment(value: string): string {
  return value.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'output'
}

async function availableDestination(folder: string, filename: string): Promise<string> {
  const extension = extname(filename)
  const stem = basename(filename, extension)
  for (let index = 0; index < 1000; index += 1) {
    const candidate = resolve(folder, index ? `${stem}-${index + 1}${extension}` : filename)
    try { await stat(candidate) } catch { return candidate }
  }
  return resolve(folder, `${stem}-${Date.now()}${extension}`)
}

function stripRuntimeControlCodes(value: string): string {
  return value
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
}
