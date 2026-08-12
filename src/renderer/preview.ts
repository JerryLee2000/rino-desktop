import type { GrokWorkbenchApi } from '../shared/api.js'
import type { GrokModelProviderInput, GrokSessionSettings, Task, TaskAttachment, UiSnapshot, WorkspaceProject } from '../shared/types.js'
import { DEFAULT_GROK_SESSION_SETTINGS } from '../shared/types.js'
import { deriveTaskTitle } from '../main/task-title.js'

const now = new Date().toISOString()

const previewTasks: Task[] = [
  {
    id: 'preview-active',
    title: 'Refine Codex-style workspace',
    workspace: 'D:\\Augment\\grok\\my_agent',
    grokSessionId: '019fa63a-e40b-75a2-a7b7-97ce0342a008',
    status: 'running',
    lastPromptPreview: 'Review the interface and align it with Codex.',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'preview-plan',
    title: 'Fix ACP authentication handshake',
    workspace: 'D:\\Augment\\grok\\my_agent',
    status: 'waiting_plan_review',
    createdAt: now,
    updatedAt: new Date(Date.now() - 28 * 60_000).toISOString(),
  },
  {
    id: 'preview-done',
    title: 'Map Grok feature surface',
    workspace: 'D:\\Augment\\grok\\my_agent',
    status: 'completed',
    createdAt: now,
    updatedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
  },
  {
    id: 'preview-review',
    title: 'Audit session resume behavior',
    workspace: 'D:\\Augment\\grok\\everything',
    status: 'idle',
    createdAt: now,
    updatedAt: new Date(Date.now() - 24 * 60 * 60_000).toISOString(),
  },
]

const previewProjects: WorkspaceProject[] = [
  { id: 'project-my-agent', name: 'my_agent', workspaceRoot: 'D:\\Augment\\grok\\my_agent', folders: ['D:\\Augment\\grok\\my_agent'], activeTaskId: 'preview-active', createdAt: now, updatedAt: now },
  { id: 'project-everything', name: 'everything', workspaceRoot: 'D:\\Augment\\grok\\everything', folders: ['D:\\Augment\\grok\\everything'], activeTaskId: 'preview-review', createdAt: now, updatedAt: new Date(Date.now() - 60_000).toISOString() },
]

const previewSnapshot: UiSnapshot = {
  bootstrapping: false,
  runtime: {
    command: 'grok',
    ok: true,
    detail: 'grok 0.2.112 [preview]',
    version: 'grok 0.2.112',
    authPresent: true,
    authVerified: true,
    authMethod: 'cached_token',
    defaultModel: 'grok-4.5',
    models: ['grok-4.5'],
  },
  tasks: previewTasks,
  projects: previewProjects,
  activeProjectId: 'project-my-agent',
  activeTaskId: 'preview-active',
  workspacePath: 'D:\\Augment\\grok\\my_agent',
  busy: false,
  queuedPrompts: [],
  timeline: [
    {
      id: 'preview-user',
      type: 'message',
      role: 'user',
      text: 'Review this project and make the interface feel as close to Codex desktop as possible.',
      createdAt: Date.now() - 102_000,
    },
    {
      id: 'preview-thinking',
      type: 'message',
      role: 'thinking',
      text: 'I’m mapping the existing Grok capabilities onto Codex’s navigation, conversation canvas, composer, and review surfaces.',
    },
    { id: 'preview-tool-row', type: 'tool', toolId: 'preview-tool' },
    {
      id: 'preview-assistant',
      type: 'message',
      role: 'assistant',
      text: '## Workspace review\n\nThe workspace now follows the Codex hierarchy.\n\n- Project tasks stay in the left rail.\n- Generated outputs are saved in the project, for example `src/renderer/main.tsx`.\n- Product documentation can be reviewed at https://docs.x.ai/developers/faq/security.\n- Files, changes, plans, logs, MCP, and plugins stay in the focused inspector.',
      createdAt: Date.now() - 2_000,
    },
  ],
  tools: {
    'preview-tool': {
      id: 'preview-tool',
      type: 'analysis',
      title: 'Inspected renderer and workspace structure',
      status: 'success',
      kind: 'workspace',
      startedAt: Date.now() - 98_000,
      completedAt: Date.now(),
      summary: 'Reviewed the current layout, feature panels, task state, and Grok ACP controls.',
      paths: ['src/renderer/main.tsx', 'src/renderer/styles.css'],
    },
  },
  plan: [
    { content: 'Capture the current Codex visual reference', status: 'completed' },
    { content: 'Refactor the workspace hierarchy', status: 'completed' },
    { content: 'Preserve Grok session and approval flows', status: 'in_progress' },
    { content: 'Build and visually verify the interface', status: 'pending' },
  ],
  diagnostics: [
    'Grok: grok 0.2.112 [preview]',
    'Auth: present',
    'ACP session 019fa63a · permission=default',
    'Renderer preview fixture active',
  ],
  files: [
    { name: 'main', relativePath: 'src/main', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\main', isDirectory: true },
    { name: 'renderer', relativePath: 'src/renderer', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\renderer', isDirectory: true },
    { name: 'main.tsx', relativePath: 'src/renderer/main.tsx', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\renderer\\main.tsx', isDirectory: false, size: 32000 },
    { name: 'styles.css', relativePath: 'src/renderer/styles.css', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\renderer\\styles.css', isDirectory: false, size: 21000 },
    { name: 'session-host.ts', relativePath: 'src/main/session-host.ts', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\main\\session-host.ts', isDirectory: false, size: 26000 },
    { name: 'package.json', relativePath: 'package.json', absolutePath: 'D:\\Augment\\grok\\my_agent\\package.json', isDirectory: false, size: 1000 },
    { name: 'preview-sample.svg', relativePath: 'assets/preview-sample.svg', absolutePath: 'D:\\Augment\\grok\\my_agent\\assets\\preview-sample.svg', isDirectory: false, size: 1400 },
  ],
  changes: [
    { path: 'src/renderer/main.tsx', status: 'M', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\renderer\\main.tsx' },
    { path: 'src/renderer/styles.css', status: 'M', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\renderer\\styles.css' },
    { path: 'src/renderer/preview.ts', status: 'A', absolutePath: 'D:\\Augment\\grok\\my_agent\\src\\renderer\\preview.ts' },
  ],
  grokSessions: [
    { sessionId: '019fa63a-e40b-75a2-a7b7-97ce0342a008', title: 'Refine Codex-style workspace', cwd: 'D:\\Augment\\grok\\my_agent', updatedAt: now, path: '' },
    { sessionId: '019fa631-b0a1-7a20-bcc4-a531ac3b79d3', title: 'ACP protocol investigation', cwd: 'D:\\Augment\\grok\\my_agent', updatedAt: new Date(Date.now() - 86 * 60_000).toISOString(), path: '' },
  ],
  settings: { ...DEFAULT_GROK_SESSION_SETTINGS, model: 'grok-4.5', reasoningEffort: 'medium', language: 'zh-CN' },
  mcpServers: [{ name: 'filesystem', detail: 'ready' }, { name: 'browser', detail: 'ready' }],
  plugins: [
    { name: 'imagegen', detail: 'Installed · local', description: 'Generate and edit images', status: 'installed', marketplace: 'local' },
    { name: 'playwright', detail: 'Installed · local', description: 'Automate browsers from the terminal', status: 'installed', marketplace: 'local' },
    { name: 'vercel', detail: 'Available · xAI Official', description: 'Vercel deployment platform integration.', status: 'available', marketplace: 'xAI Official', skillCount: 20 },
    { name: 'sentry', detail: 'Available · xAI Official', description: 'Sentry error monitoring integration.', status: 'available', marketplace: 'xAI Official', skillCount: 8 },
    { name: 'chrome-devtools', detail: 'Available · xAI Official', description: 'Chrome DevTools integration.', status: 'available', marketplace: 'xAI Official', skillCount: 6 },
  ],
  skills: [
    { name: 'check-work', description: 'Verify changes, builds, and tests before handoff.', source: 'user', path: 'C:\\Users\\33563\\.grok\\skills\\check-work\\SKILL.md', userInvocable: true },
    { name: 'code-review', description: 'Run a strict maintainability and code-quality review.', source: 'user', path: 'C:\\Users\\33563\\.grok\\skills\\code-review\\SKILL.md', userInvocable: true },
    { name: 'create-skill', description: 'Create a new Grok skill with instructions and optional scripts.', source: 'user', path: 'C:\\Users\\33563\\.grok\\skills\\create-skill\\SKILL.md', userInvocable: true },
    { name: 'implement', description: 'Run an implementation, review, and fix loop.', source: 'bundled', path: 'C:\\Users\\33563\\.grok\\bundled\\skills\\implement\\SKILL.md', userInvocable: true },
    { name: 'review', description: 'Review local changes, a branch, or a pull request.', source: 'bundled', path: 'C:\\Users\\33563\\.grok\\bundled\\skills\\review\\SKILL.md', userInvocable: true },
  ],
  modelProviders: [
    {
      id: 'openai',
      name: 'OpenAI',
      kind: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiBackend: 'responses',
      models: [{ id: 'gpt-5.4', name: 'GPT-5.4', contextWindow: 200000 }],
      enabled: true,
      hasApiKey: true,
    },
  ],
  activeModel: 'grok-4.5',
  activeEffort: 'medium',
  launchPermissionMode: 'default',
  sessionId: '019fa63a-e40b-75a2-a7b7-97ce0342a008',
  coreUpdate: {
    currentVersion: '0.2.118',
    latestVersion: '1.0.0',
    updateAvailable: true,
    channel: 'stable',
    autoUpdate: true,
    status: 'idle',
    source: 'bundled',
    lastCheckedAt: now,
    message: 'Grok Build 1.0.0 is available.',
  },
}

export function createPreviewApi(): GrokWorkbenchApi {
  let snapshot = structuredClone(previewSnapshot)
  let previewTimer: ReturnType<typeof setTimeout> | undefined
  const taskTranscripts = new Map<string, Pick<UiSnapshot, 'timeline' | 'tools' | 'plan'>>([
    ['preview-active', { timeline: structuredClone(snapshot.timeline), tools: structuredClone(snapshot.tools), plan: structuredClone(snapshot.plan) }],
    ['preview-plan', {
      timeline: [
        { id: 'plan-user', type: 'message', role: 'user', text: 'Find the ACP authentication failure and propose a safe recovery plan.' },
        { id: 'plan-tool', type: 'tool', toolId: 'plan-inspect' },
        { id: 'plan-assistant', type: 'message', role: 'assistant', text: 'The disconnect originates in the authentication handshake. I prepared a recovery plan that preserves the current task history and reconnects without exposing transport errors in the conversation.' },
      ],
      tools: { 'plan-inspect': { id: 'plan-inspect', type: 'analysis', title: 'Inspected ACP handshake logs', status: 'success', kind: 'diagnostics' } },
      plan: [{ content: 'Preserve the active transcript', status: 'completed' }, { content: 'Reconnect the ACP transport', status: 'in_progress' }],
    }],
    ['preview-done', {
      timeline: [
        { id: 'done-user', type: 'message', role: 'user', text: 'Map every Grok capability into the desktop interface.' },
        { id: 'done-assistant', type: 'message', role: 'assistant', text: 'Completed the feature map for tasks, sessions, skills, plugins, MCP servers, approvals, model selection, terminal output, and the embedded browser.' },
      ],
      tools: {},
      plan: [],
    }],
  ])
  const previewState = new URLSearchParams(window.location.search).get('state')
  if (previewState === 'auth-required') {
    snapshot.runtime = { ...snapshot.runtime, authPresent: false, authVerified: false, authMethod: undefined }
  }
  if (previewState === 'approval') {
    snapshot = {
      ...snapshot,
      busy: true,
      activity: 'Waiting for approval…',
      permission: {
        requestId: 'preview-permission',
        title: 'Grok wants to run a command',
        toolName: 'PowerShell',
        detail: 'npm run build',
        options: [
          { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'allow_command_always', name: 'Always allow this command', kind: 'allow_always' },
          { optionId: 'always_allow_all_sessions', name: 'Enable full access', kind: 'allow_always' },
          { optionId: 'reject', name: 'Reject once', kind: 'reject_once' },
        ],
      },
    }
  }
  if (previewState === 'model-error') {
    snapshot = {
      ...snapshot,
      tasks: snapshot.tasks.map(task => task.id === snapshot.activeTaskId ? { ...task, status: 'failed' } : task),
      timeline: [
        ...snapshot.timeline,
        {
          id: 'preview-model-error',
          type: 'message',
          role: 'error',
          title: 'Model request failed',
          text: 'The selected model could not complete this request. Review the model configuration or choose another model.',
          detail: 'Provider returned 503: model is temporarily overloaded',
          errorKind: 'model',
          recoverable: true,
        },
      ],
    }
  }
  const listeners = new Set<(value: unknown) => void>()

  const publish = (patch: Partial<UiSnapshot>) => {
    snapshot = { ...snapshot, ...patch }
    if (snapshot.activeTaskId && ('timeline' in patch || 'tools' in patch || 'plan' in patch)) {
      taskTranscripts.set(snapshot.activeTaskId, {
        timeline: structuredClone(snapshot.timeline),
        tools: structuredClone(snapshot.tools),
        plan: structuredClone(snapshot.plan),
      })
    }
    for (const listener of listeners) listener(structuredClone(snapshot))
  }

  const ok = async () => ({ ok: true })

  const api = {
    getSnapshot: async () => structuredClone(snapshot),
    bootstrap: ok,
    createTask: async (title = 'New task', workspace = snapshot.workspacePath) => {
      const reusable = snapshot.tasks.find(task => (
        task.workspace === workspace
        && task.status === 'idle'
        && !task.lastPromptPreview
        && ['New task', 'New session', 'Welcome'].includes(task.title)
      ))
      if (reusable) {
        const transcript = taskTranscripts.get(reusable.id)
        publish({ activeTaskId: reusable.id, timeline: transcript?.timeline ?? [], tools: transcript?.tools ?? {}, plan: transcript?.plan ?? [] })
        return { ok: true, task: reusable, reused: true }
      }
      const task: Task = {
        id: `preview-${Date.now()}`,
        title,
        workspace,
        status: 'idle',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      publish({ tasks: [task, ...snapshot.tasks], activeTaskId: task.id, timeline: [], tools: {}, plan: [] })
      return { ok: true, task }
    },
    selectTask: async (taskId: string) => {
      if (snapshot.activeTaskId) {
        taskTranscripts.set(snapshot.activeTaskId, {
          timeline: structuredClone(snapshot.timeline),
          tools: structuredClone(snapshot.tools),
          plan: structuredClone(snapshot.plan),
        })
      }
      const transcript = taskTranscripts.get(taskId)
      publish({ activeTaskId: taskId, timeline: structuredClone(transcript?.timeline ?? []), tools: structuredClone(transcript?.tools ?? {}), plan: structuredClone(transcript?.plan ?? []) })
      return { ok: true }
    },
    renameTask: async (taskId: string, title: string) => {
      publish({ tasks: snapshot.tasks.map(task => task.id === taskId ? { ...task, title } : task) })
      return { ok: true }
    },
    deleteTask: async (taskId: string) => {
      taskTranscripts.delete(taskId)
      const tasks = snapshot.tasks.filter(task => task.id !== taskId)
      const next = tasks[0]
      const transcript = next ? taskTranscripts.get(next.id) : undefined
      publish({ tasks, activeTaskId: next?.id, timeline: transcript?.timeline ?? [], tools: transcript?.tools ?? {}, plan: transcript?.plan ?? [] })
      return { ok: true }
    },
    chooseProjectFolder: async () => ({ ok: true, path: 'D:\\Augment\\grok\\new-project' }),
    saveProject: async (input: { id?: string; name: string; folders: string[] }) => {
      const owner = snapshot.projects.find(project => project.id !== input.id && project.folders.some(folder => input.folders.some(candidate => samePreviewPath(folder, candidate))))
      if (owner) return { ok: false, error: `This folder already belongs to project “${owner.name}”` }
      const existing = input.id ? snapshot.projects.find(project => project.id === input.id) : undefined
      const root = input.folders[0]
      const project: WorkspaceProject = existing
        ? { ...existing, name: input.name, workspaceRoot: root, folders: [root], updatedAt: new Date().toISOString() }
        : { id: `project-${Date.now()}`, name: input.name, workspaceRoot: root, folders: [root], createdAt: now, updatedAt: now }
      const projects = existing
        ? snapshot.projects.map(item => item.id === project.id ? project : item)
        : [project, ...snapshot.projects]
      const currentTask = snapshot.tasks.find(task => task.id === snapshot.activeTaskId && samePreviewPath(task.workspace, root))
      const task = currentTask ?? {
        id: `preview-${Date.now()}`,
        title: 'New task',
        titleSource: 'auto' as const,
        workspace: root,
        status: 'idle' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      const tasks = currentTask ? snapshot.tasks : [task, ...snapshot.tasks]
      publish({ projects, tasks, activeProjectId: project.id, activeTaskId: task.id, workspacePath: root, timeline: [], tools: {}, plan: [] })
      return { ok: true, project }
    },
    deleteProject: async (projectId: string) => {
      const project = snapshot.projects.find(item => item.id === projectId)
      if (!project) return { ok: false, error: 'Project not found' }
      const removedTasks = snapshot.tasks.filter(task => project.folders.some(folder => samePreviewPath(folder, task.workspace)))
      for (const task of removedTasks) taskTranscripts.delete(task.id)
      const tasks = snapshot.tasks.filter(task => !removedTasks.some(removed => removed.id === task.id))
      const projects = snapshot.projects.filter(item => item.id !== projectId)
      const nextProject = projects[0]
      const nextTask = tasks.find(task => nextProject?.folders.some(folder => samePreviewPath(folder, task.workspace)))
      publish({ projects, tasks, activeProjectId: nextProject?.id, activeTaskId: nextTask?.id, workspacePath: nextProject?.folders[0] ?? snapshot.workspacePath, timeline: [], tools: {}, plan: [] })
      return { ok: true }
    },
    setProjectPinned: async (projectId: string, pinned: boolean) => {
      publish({ projects: snapshot.projects.map(project => project.id === projectId ? { ...project, pinned, updatedAt: new Date().toISOString() } : project) })
      return { ok: true }
    },
    archiveProjectTasks: async (projectId: string) => {
      const project = snapshot.projects.find(item => item.id === projectId)
      if (!project) return { ok: false, error: 'Project not found' }
      const archivedTaskIds = snapshot.tasks.filter(task => project.folders.includes(task.workspace)).map(task => task.id)
      publish({ tasks: snapshot.tasks.filter(task => !archivedTaskIds.includes(task.id)), activeTaskId: undefined, timeline: [], tools: {}, plan: [] })
      return { ok: true, archivedTaskIds }
    },
    selectProject: async (projectId: string) => {
      const project = snapshot.projects.find(item => item.id === projectId)
      if (!project) return { ok: false, error: 'Project not found' }
      const task = snapshot.tasks.find(item => project.folders.includes(item.workspace))
      publish({ activeProjectId: projectId, activeTaskId: task?.id, workspacePath: project.folders[0] })
      return { ok: true, project }
    },
    submit: async (text: string, attachments: TaskAttachment[] = []) => {
      if (snapshot.busy) {
        const queued = { id: `preview-queue-${Date.now()}`, taskId: snapshot.activeTaskId, text, attachments, createdAt: Date.now() }
        publish({ queuedPrompts: [...snapshot.queuedPrompts, queued] })
        return { ok: true, queued: true, queueId: queued.id }
      }
      const timeline = [
        ...snapshot.timeline,
        { id: `preview-user-${Date.now()}`, type: 'message' as const, role: 'user' as const, text, attachments, createdAt: Date.now() },
      ]
      const activeTask = snapshot.tasks.find(task => task.id === snapshot.activeTaskId)
      if (activeTask && ['New task', 'New session', 'Welcome', '新建任务', '新会话'].includes(activeTask.title)) {
        publish({
          tasks: snapshot.tasks.map(task => task.id === activeTask.id
            ? { ...task, title: deriveTaskTitle(text), titleSource: 'auto', lastPromptPreview: text.slice(0, 120) }
            : task),
        })
      }
      publish({ timeline, busy: true, activity: 'Rino is working…' })
      previewTimer = setTimeout(() => {
        previewTimer = undefined
        publish({
          timeline: [
            ...snapshot.timeline,
            {
              id: `preview-assistant-${Date.now()}`,
              type: 'message',
              role: 'assistant',
              text: 'Preview response: the composer, task navigation, and inspector are wired and ready for the real Grok runtime.',
              createdAt: Date.now(),
            },
          ],
          busy: false,
          activity: undefined,
        })
        const next = snapshot.queuedPrompts[0]
        if (next) {
          publish({ queuedPrompts: snapshot.queuedPrompts.slice(1) })
          void api.submit(next.text, next.attachments)
        }
      }, 8000)
      return { ok: true }
    },
    removeQueuedPrompt: async (queueId: string) => {
      const queuedPrompts = snapshot.queuedPrompts.filter(item => item.id !== queueId)
      if (queuedPrompts.length === snapshot.queuedPrompts.length) return { ok: false, error: 'Queued message not found' }
      publish({ queuedPrompts })
      return { ok: true }
    },
    storeAttachment: async (input: { name: string; mimeType?: string; dataBase64: string }) => ({
      ok: true,
      path: `C:\\Users\\Preview\\AppData\\Local\\rino\\attachments\\${input.name}`,
      size: Math.floor(input.dataBase64.length * 0.75),
      mimeType: input.mimeType,
    }),
    attachmentPreview: async () => ({ ok: false, error: 'Preview fixture does not read local files' }),
    filePreview: async (path: string) => {
      const name = path.split(/[\\/]/).pop() || path
      if (/\.(?:png|jpe?g|gif|webp|svg)$/i.test(path)) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#0f172a"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/><circle cx="600" cy="390" r="170" fill="#60a5fa" opacity=".28"/><path d="M420 520 600 210l180 310z" fill="#fff" opacity=".92"/><text x="600" y="690" text-anchor="middle" fill="#fff" font-family="Segoe UI" font-size="42">Rino Image Preview</text></svg>`
        return { ok: true, kind: 'image', path, requestedPath: path, name, extension: 'svg', dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, mimeType: 'image/svg+xml', size: 1400, modifiedAt: Date.now(), resolvedFrom: 'exact' }
      }
      return {
        ok: true,
        kind: path.toLowerCase().endsWith('.md') ? 'markdown' : 'code',
        path,
        requestedPath: path,
        name,
        extension: path.split('.').pop() || '',
        text: `# Unified FilePreview\n\nPreview mode is rendering **${path}** through the same shell used by the desktop build.\n\n\`\`\`ts\nconst preview = \"PDF.js + docx-preview + SheetJS + Monaco\"\n\`\`\``,
        mimeType: 'text/plain',
        size: 128,
        modifiedAt: Date.now(),
        resolvedFrom: 'exact',
      }
    },
    filePreviewMeta: async (path: string) => ({ ok: true, path, requestedPath: path, size: 128, modifiedAt: 1_722_000_000_000 }),
    readFileContent: async (path: string) => ({ ok: true, text: `Preview content for ${path}` }),
    cancel: async () => {
      if (previewTimer) clearTimeout(previewTimer)
      previewTimer = undefined
      publish({
        timeline: [...snapshot.timeline, { id: `preview-stopped-${Date.now()}`, type: 'message', role: 'status', text: 'You stopped after 1s', createdAt: Date.now() }],
      })
      publish({ busy: false, activity: undefined })
      const next = snapshot.queuedPrompts[0]
      if (next) {
        publish({ queuedPrompts: snapshot.queuedPrompts.slice(1) })
        void api.submit(next.text, next.attachments)
      }
      return { ok: true }
    },
    resolvePermission: async () => {
      publish({ permission: undefined, busy: false, activity: undefined })
      return { ok: true }
    },
    chooseWorkspace: async () => ({ ok: true, path: snapshot.workspacePath }),
    openWorkspace: ok,
    openPath: ok,
    revealPath: ok,
    openInCode: ok,
    reconnect: ok,
    refreshWorkspace: ok,
    answerPlanApproval: ok,
    answerUserQuestion: ok,
    listGrokSessions: async () => ({ ok: true, sessions: snapshot.grokSessions }),
    resumeGrokSession: async () => ({ ok: true, taskId: snapshot.activeTaskId }),
    deleteGrokSession: async (sessionId: string) => {
      const grokSessions = (snapshot.grokSessions ?? []).filter(session => session.sessionId !== sessionId)
      publish({ grokSessions })
      return { ok: true, sessions: grokSessions }
    },
    updateSettings: async (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) => {
      const { reconnect: _reconnect, ...settingsPatch } = patch
      const settings = { ...snapshot.settings, ...settingsPatch }
      publish({ settings })
      return { ok: true, settings, reconnected: Boolean(patch.reconnect) }
    },
    setModel: async (model?: string, effort?: string) => {
      publish({ activeModel: model, activeEffort: effort })
      return { ok: true }
    },
    refreshIntegrations: async () => ({ ok: true, mcpServers: snapshot.mcpServers, plugins: snapshot.plugins, skills: snapshot.skills }),
    saveModelProvider: async (provider: GrokModelProviderInput) => {
      if (!provider.apiKey && !provider.hasApiKey && provider.kind !== 'ollama') {
        return { ok: false, error: 'Enter an API key before saving this provider.' }
      }
      const { apiKey, ...safe } = provider
      const providers = [
        ...(snapshot.modelProviders ?? []).filter(item => item.id !== provider.id),
        { ...safe, hasApiKey: Boolean(apiKey || provider.hasApiKey) },
      ]
      publish({ modelProviders: providers })
      return { ok: true, providers }
    },
    testModelProvider: async (provider: GrokModelProviderInput) => {
      const model = provider.models.find(item => item.id.trim())?.id.trim()
      if (!provider.baseUrl.trim()) return { ok: false, message: 'Enter a Base URL before testing.' }
      if (!model) return { ok: false, message: 'Add a model ID before testing.' }
      await new Promise(resolve => window.setTimeout(resolve, 350))
      return { ok: true, message: 'Connection successful', detail: `${provider.name} accepted the test request.`, status: 200, latencyMs: 350, model }
    },
    deleteModelProvider: async (providerId: string) => {
      const providers = (snapshot.modelProviders ?? []).filter(item => item.id !== providerId)
      publish({ modelProviders: providers })
      return { ok: true, providers }
    },
    startXaiLogin: async () => {
      publish({ runtime: { ...snapshot.runtime, authPresent: true, authVerified: true, authMethod: 'cached_token', authError: undefined } })
      return { ok: true, started: true }
    },
    logoutXai: async () => {
      publish({ runtime: { ...snapshot.runtime, authPresent: false, authVerified: false, authMethod: undefined } })
      return { ok: true }
    },
    refreshRuntime: async () => ({ ok: true, runtime: snapshot.runtime }),
    checkGrokCoreUpdate: async () => ({ ok: true, state: snapshot.coreUpdate }),
    updateGrokCore: async () => {
      snapshot = { ...snapshot, coreUpdate: { ...snapshot.coreUpdate, currentVersion: snapshot.coreUpdate.latestVersion, updateAvailable: false, status: 'idle', source: 'managed', message: `Grok Build ${snapshot.coreUpdate.latestVersion} is active.` } }
      publish({ coreUpdate: snapshot.coreUpdate })
      return { ok: true, state: snapshot.coreUpdate }
    },
    configureGrokCoreUpdate: async (input: { autoUpdate?: boolean; channel?: 'stable' | 'alpha' }) => {
      snapshot = { ...snapshot, coreUpdate: { ...snapshot.coreUpdate, ...input } }
      publish({ coreUpdate: snapshot.coreUpdate })
      return { ok: true, state: snapshot.coreUpdate }
    },
    openGrokHome: ok,
    installPlugin: async (input: { source: string }) => {
      const name = input.source.split(/[\\/]/).pop()?.replace(/\.git$/, '') || 'plugin'
      const plugin = { name, detail: 'Installed', description: `Installed from ${input.source}`, status: 'installed' as const, marketplace: 'local' }
      const plugins = [...(snapshot.plugins ?? []).filter(item => item.name !== plugin.name), plugin]
      publish({ plugins })
      return { ok: true, plugins }
    },
    createPlugin: async (input: { name: string; description?: string }) => {
      const name = input.name.trim() || 'my-plugin'
      const plugin = {
        name,
        detail: 'Installed · local',
        description: input.description || `Local ${name} plugin`,
        status: 'installed' as const,
        marketplace: 'local',
        path: `C:\\Users\\preview\\.grok\\plugins\\${name}`,
      }
      const skill = {
        name,
        description: input.description || `Skill from ${name}`,
        source: 'plugin',
        path: `C:\\Users\\preview\\.grok\\plugins\\${name}\\skills\\${name}\\SKILL.md`,
        userInvocable: true,
      }
      const plugins = [...(snapshot.plugins ?? []).filter(item => item.name !== plugin.name), plugin]
      const skills = [...(snapshot.skills ?? []).filter(item => item.name !== skill.name), skill]
      publish({ plugins, skills })
      return { ok: true, name, path: plugin.path, installed: true, plugins, skills }
    },
    uninstallPlugin: async (name: string) => {
      const plugins = (snapshot.plugins ?? []).filter(item => item.name !== name)
      publish({ plugins })
      return { ok: true, plugins }
    },
    enablePlugin: async (name: string) => {
      const plugins = (snapshot.plugins ?? []).map(item => item.name === name ? { ...item, status: 'installed' as const, detail: 'Installed' } : item)
      publish({ plugins })
      return { ok: true, plugins }
    },
    disablePlugin: async (name: string) => {
      const plugins = (snapshot.plugins ?? []).map(item => item.name === name ? { ...item, status: 'disabled' as const, detail: 'Disabled' } : item)
      publish({ plugins })
      return { ok: true, plugins }
    },
    installSkill: async (input: { name: string; dataBase64: string }) => {
      const name = input.name.replace(/\.(zip|skill)$/i, '') || 'uploaded-skill'
      const skill = {
        name,
        description: 'Uploaded skill package (preview mode).',
        source: 'user',
        path: `C:\\Users\\preview\\.grok\\skills\\${name}\\SKILL.md`,
        userInvocable: true,
      }
      const skills = [...(snapshot.skills ?? []).filter(item => item.name !== skill.name), skill]
      publish({ skills })
      return { ok: true, skill, skills }
    },
    onSnapshot: (listener: (value: unknown) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  return api as unknown as GrokWorkbenchApi
}

function samePreviewPath(left: string, right: string): boolean {
  return left.replace(/[\\/]+$/, '').toLowerCase() === right.replace(/[\\/]+$/, '').toLowerCase()
}
