/** Product + UI types — shell only; agent behavior lives in official Grok Build. */

export type TaskStatus =
  | 'idle'
  | 'running'
  | 'waiting_permission'
  | 'waiting_plan_review'
  | 'completed'
  | 'failed'
  | 'cancelled'

export interface Task {
  id: string
  title: string
  titleSource?: 'auto' | 'manual'
  workspace: string
  grokSessionId?: string
  status: TaskStatus
  lastPromptPreview?: string
  archived?: boolean
  createdAt: string
  updatedAt: string
}

export interface WorkspaceProject {
  id: string
  name: string
  /** The one filesystem root used by files, terminal and Grok for this project. */
  workspaceRoot: string
  /** Storage/API compatibility; always contains workspaceRoot as its only entry. */
  folders: string[]
  pinned?: boolean
  /** Last task/session used in this project. */
  activeTaskId?: string
  createdAt: string
  updatedAt: string
}

export type ToolStatus = 'pending' | 'running' | 'success' | 'failed' | 'waiting'

export interface ToolCard {
  id: string
  type: string
  title: string
  status: ToolStatus
  summary?: string
  details?: unknown
  kind?: string
  paths?: string[]
  startedAt?: number
  completedAt?: number
}

export interface TaskAttachment {
  id: string
  name: string
  path: string
  mimeType?: string
  size?: number
  kind: 'image' | 'file'
}

export interface QueuedPrompt {
  id: string
  taskId?: string
  text: string
  attachments: TaskAttachment[]
  createdAt: number
}

export type AgentErrorKind = 'connection' | 'model' | 'authentication' | 'rate_limit' | 'context' | 'service' | 'storage' | 'unknown'

export type TimelineItem =
  | {
      id: string
      type: 'message'
      role: 'user' | 'assistant' | 'thinking' | 'status' | 'error'
      text: string
      streaming?: boolean
      title?: string
      detail?: string
      errorKind?: AgentErrorKind
      recoverable?: boolean
      attachments?: TaskAttachment[]
      createdAt?: number
    }
  | { id: string; type: 'tool'; toolId: string }

export interface PlanEntry {
  content: string
  status?: string
  priority?: string
}

export interface PermissionOption {
  optionId: string
  name: string
  kind?: string
}

export interface PermissionPrompt {
  requestId: string
  title: string
  options: PermissionOption[]
  toolName?: string
  detail?: string
}

/** Grok plan-mode gate (exit_plan_mode). */
export type PlanApprovalDecision = 'approve' | 'request_changes' | 'abandon'

export interface PlanApprovalPrompt {
  approvalId: string
  toolCallId?: string
  planMarkdown: string
}

/** Grok ask_user_question style card. */
export interface UserQuestionPrompt {
  questionId: string
  title: string
  options: PermissionOption[]
  allowMultiple?: boolean
}

/**
 * Grok CLI permission modes (`--permission-mode`).
 * Product aliases (always-approve / ask) are normalized before launch.
 * @see ~/.grok/docs/user-guide/22-permissions-and-safety.md
 */
export type GrokPermissionMode =
  | 'default'
  | 'acceptEdits'
  | 'auto'
  | 'dontAsk'
  | 'bypassPermissions'
  | 'plan'

/** Reasoning effort levels accepted by Grok (`--reasoning-effort` / set_model meta). */
export type GrokReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh'

/**
 * Shell session preferences mapped 1:1 onto Grok launch flags / ACP.
 * Never invent agent policy here — only pass through to grok.
 */
export interface GrokSessionSettings {
  /** Model id, empty = Grok default from config / catalog. */
  model: string
  /** Empty = do not override (use Grok default). */
  reasoningEffort: '' | GrokReasoningEffort
  /**
   * Permission mode for the agent process.
   * Changing this requires reconnect (Grok has no live ACP mode channel).
   */
  permissionMode: GrokPermissionMode
  /** Pass --no-subagents on the root CLI. */
  noSubagents: boolean
  /** Pass --disable-web-search. */
  disableWebSearch: boolean
  /** Pass --no-memory for this session process. */
  noMemory: boolean
  /** Pass --no-plan (disable plan mode entirely). */
  noPlan: boolean
  /** Send with Enter; when false Ctrl/Cmd+Enter sends and Enter inserts a line. */
  enterToSend: boolean
  /** Show streamed model reasoning in the task transcript. */
  showThinking: boolean
  /** Desktop notification after a turn finishes. */
  notifyOnCompletion: boolean
  /** Desktop notification when Grok pauses for approval. */
  notifyOnApproval: boolean
  /** App color scheme. */
  theme: 'system' | 'light' | 'dark' | 'eyecare'
  /** Interface language. */
  language: UiLanguage
  /** Base UI font size in CSS pixels. */
  uiFontSize: number
  /** Code and diagnostics font size in CSS pixels. */
  codeFontSize: number
  /** Reduce non-essential application motion. */
  reduceMotion: boolean
}

export const DEFAULT_GROK_SESSION_SETTINGS: GrokSessionSettings = {
  model: '',
  reasoningEffort: '',
  permissionMode: 'default',
  noSubagents: false,
  disableWebSearch: false,
  noMemory: false,
  noPlan: false,
  enterToSend: true,
  showThinking: true,
  notifyOnCompletion: true,
  notifyOnApproval: true,
  theme: 'system',
  language: 'zh-CN',
  uiFontSize: 14,
  codeFontSize: 13,
  reduceMotion: false,
}

export type UiLanguage = 'en' | 'zh-CN' | 'zh-TW' | 'ja' | 'ko' | 'fr' | 'de'

export type GrokProviderKind =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'openrouter'
  | 'deepseek'
  | 'mistral'
  | 'together'
  | 'ollama'
  | 'azure-openai'
  | 'mimo'
  | 'kimi'
  | 'glm'
  | 'qwen'
  | 'custom'

export type GrokApiBackend = 'chat_completions' | 'responses' | 'messages'

export interface GrokProviderModel {
  id: string
  name?: string
  /** Maximum prompt/input tokens. Combined with outputWindow for runtime context_window. */
  inputWindow?: number
  /** Reserved maximum response/output tokens. */
  outputWindow?: number
  /** Legacy total context-window value kept for backwards compatibility. */
  contextWindow?: number
}

/** Provider metadata safe to expose to the renderer; API keys are never returned. */
export interface GrokModelProvider {
  id: string
  name: string
  kind: GrokProviderKind
  baseUrl: string
  apiBackend: GrokApiBackend
  envKey?: string
  models: GrokProviderModel[]
  enabled: boolean
  hasApiKey?: boolean
  credentialIssue?: string
}

/** Save payload. Empty/undefined apiKey preserves an existing stored key. */
export interface GrokModelProviderInput extends GrokModelProvider {
  apiKey?: string
}

/** Result of a minimal, user-initiated request to a model provider. */
export interface GrokModelProviderTestResult {
  ok: boolean
  message: string
  detail?: string
  status?: number
  latencyMs?: number
  model?: string
}

/** Official Grok slash commands the shell surfaces (sent as prompts to the agent). */
export interface GrokSlashCommand {
  command: string
  label: string
  description: string
  /** If true, appends user text after the command. */
  takesArg?: boolean
}

export const GROK_SLASH_COMMANDS: GrokSlashCommand[] = [
  { command: '/plan', label: 'Plan mode', description: 'Enter plan mode (next prompt is planned first)', takesArg: true },
  { command: '/view-plan', label: 'View plan', description: 'Reopen saved plan preview' },
  { command: '/compact', label: 'Compact', description: 'Compress conversation context', takesArg: true },
  { command: '/context', label: 'Context', description: 'Show context-window breakdown' },
  { command: '/session-info', label: 'Session info', description: 'Auth, model, turns, usage' },
  { command: '/model', label: 'Model', description: 'Switch model (or use shell model picker)', takesArg: true },
  { command: '/effort', label: 'Effort', description: 'Set reasoning effort on current model', takesArg: true },
  { command: '/always-approve', label: 'Always approve', description: 'Toggle always-approve permission mode' },
  { command: '/auto', label: 'Auto mode', description: 'Toggle auto permission mode' },
  { command: '/rename', label: 'Rename', description: 'Rename current Grok session', takesArg: true },
  { command: '/export', label: 'Export', description: 'Export conversation' },
  { command: '/fork', label: 'Fork', description: 'Branch session keeping history' },
  { command: '/rewind', label: 'Rewind', description: 'Roll conversation back to an earlier turn' },
]

export interface GrokRuntimeInfo {
  command: string
  /** Canonical cwd of the running ACP process. */
  workspaceRoot?: string
  version?: string
  ok: boolean
  detail: string
  authPath?: string
  /** A local OAuth/API-key credential was discovered. This does not prove the live ACP process accepted it. */
  authPresent: boolean
  /** The currently running ACP process completed its authenticate handshake. */
  authVerified?: boolean
  authMethod?: string
  authError?: string
  defaultModel?: string
  models?: string[]
}

export type GrokCoreUpdateChannel = 'stable' | 'alpha'
export type GrokCoreUpdateStatus = 'idle' | 'checking' | 'updating' | 'restarting' | 'error'

/** State for Rino's isolated, official Grok Build kernel updater. */
export interface GrokCoreUpdateState {
  currentVersion?: string
  latestVersion?: string
  updateAvailable: boolean
  channel: GrokCoreUpdateChannel
  autoUpdate: boolean
  status: GrokCoreUpdateStatus
  source?: 'managed' | 'bundled' | 'override' | 'system'
  lastCheckedAt?: string
  lastUpdatedAt?: string
  message?: string
  error?: string
}

export interface FileEntry {
  name: string
  relativePath: string
  absolutePath: string
  isDirectory: boolean
  size?: number
}

export interface FileChange {
  path: string
  status: 'M' | 'A' | 'D' | 'R' | '?'
  absolutePath?: string
}

export type BottomTab = 'files' | 'changes' | 'logs' | 'plan' | 'browser' | 'preview'

export interface PreviewTarget {
  kind: 'file' | 'url'
  value: string
  label?: string
}

export type FilePreviewKind =
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'image'
  | 'markdown'
  | 'code'
  | 'text'
  | 'video'
  | 'audio'
  | 'system'

export interface FilePreviewSuccess {
  ok: true
  kind: FilePreviewKind
  path: string
  requestedPath: string
  name: string
  extension: string
  mimeType: string
  size: number
  modifiedAt: number
  dataUrl?: string
  dataBase64?: string
  text?: string
  resolvedFrom?: 'exact' | 'workspace-relative' | 'workspace-search'
}

export interface FilePreviewFailure {
  ok: false
  error: string
  requestedPath: string
  candidates?: string[]
}

export type FilePreviewResult = FilePreviewSuccess | FilePreviewFailure

export interface FilePreviewMeta {
  ok: boolean
  path?: string
  requestedPath: string
  size?: number
  modifiedAt?: number
  error?: string
}

export interface GrokMcpServer {
  name: string
  detail?: string
}

export interface GrokPluginInfo {
  name: string
  detail?: string
  /** installed | available | disabled */
  status?: 'installed' | 'available' | 'disabled'
  version?: string
  marketplace?: string
  description?: string
  source?: string
  path?: string
  skillCount?: number
  hasMcp?: boolean
  hasHooks?: boolean
  hasAgents?: boolean
}

export interface GrokSkillInfo {
  name: string
  description?: string
  source: string
  path?: string
  userInvocable?: boolean
}

export interface UiSnapshot {
  bootstrapping: boolean
  runtime: GrokRuntimeInfo
  /** Workbench task rows (UI org only — each links to one Grok session). */
  tasks: Task[]
  /** Local projects shown in the sidebar; tasks are grouped by their workspace folder. */
  projects: WorkspaceProject[]
  activeProjectId?: string
  activeTaskId?: string
  workspacePath: string
  busy: boolean
  queuedPrompts: QueuedPrompt[]
  timeline: TimelineItem[]
  tools: Record<string, ToolCard>
  plan: PlanEntry[]
  permission?: PermissionPrompt
  planApproval?: PlanApprovalPrompt
  userQuestion?: UserQuestionPrompt
  sessionId?: string
  error?: string
  diagnostics: string[]
  files: FileEntry[]
  changes: FileChange[]
  activity?: string
  grokSessions?: GrokSessionSummary[]
  /** Live shell → Grok session settings. */
  settings: GrokSessionSettings
  /** MCP servers from `grok mcp list` (read-only shell surface). */
  mcpServers?: GrokMcpServer[]
  /** Plugins from `grok plugin list --json --available` (installed + marketplace). */
  plugins?: GrokPluginInfo[]
  /** Skills discovered by `grok inspect --json` for the active workspace. */
  skills?: GrokSkillInfo[]
  /** Workbench-managed custom model providers backed by Grok config.toml. */
  modelProviders?: GrokModelProvider[]
  /** Active model after set_model (if known). */
  activeModel?: string
  activeEffort?: string
  /** Launch permission mode actually applied to the process. */
  launchPermissionMode?: string
  /** Official Grok Build kernel update state. */
  coreUpdate: GrokCoreUpdateState
}

export interface GrokSessionSummary {
  sessionId: string
  title?: string
  cwd?: string
  updatedAt?: string
  path: string
}

export type GrokEvent =
  | { type: 'text.delta'; text: string }
  | { type: 'thinking.delta'; text: string }
  | { type: 'tool.started' | 'tool.updated'; tool: ToolCard }
  | { type: 'plan.updated'; entries: PlanEntry[] }
  | { type: 'permission.requested'; prompt: PermissionPrompt }
  | { type: 'plan.approval.requested'; prompt: PlanApprovalPrompt }
  | { type: 'user.question.requested'; prompt: UserQuestionPrompt }
  | { type: 'session.completed'; stopReason?: string }
  | { type: 'runtime.error'; message: string; title?: string; detail?: string; errorKind?: AgentErrorKind; recoverable?: boolean }
  | { type: 'status'; text: string }
  | { type: 'model.changed'; modelId?: string; reasoningEffort?: string }
