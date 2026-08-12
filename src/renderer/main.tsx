/** @jsxImportSource react */
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowsInSimple,
  ArrowsOutSimple,
  BookOpen,
  Brain,
  Browser,
  CaretDown,
  CaretRight,
  ChartBar,
  ChatCircleDots,
  Check,
  CheckCircle,
  Circle,
  ClockCounterClockwise,
  Cloud,
  Code,
  CopySimple,
  Cube,
  Database,
  DotsThree,
  DotsThreeVertical,
  DownloadSimple,
  File,
  FilePdf,
  FileText,
  FolderOpen,
  FolderSimple,
  GearSix,
  GitDiff,
  GithubLogo,
  GitPullRequest,
  GlobeSimple,
  GoogleChromeLogo,
  Hand,
  Image,
  ListChecks,
  Keyboard,
  Key,
  LockKeyOpen,
  MagicWand,
  MagnifyingGlass,
  MicrosoftExcelLogo,
  MicrosoftOutlookLogo,
  MicrosoftPowerpointLogo,
  MicrosoftTeamsLogo,
  Minus,
  Monitor,
  Moon,
  NotePencil,
  Sidebar,
  Paperclip,
  PlugsConnected,
  Plus,
  Palette,
  PresentationChart,
  PushPin,
  PuzzlePiece,
  Robot,
  ShieldCheck,
  SidebarSimple,
  SlidersHorizontal,
  SpinnerGap,
  Square,
  Stack,
  Stop,
  Sun,
  Table,
  TerminalWindow,
  Trash,
  UploadSimple,
  WarningCircle,
  Wrench,
  X,
} from '@phosphor-icons/react'
import {
  SiAtlassian,
  SiAtlassianHex,
  SiBox,
  SiBoxHex,
  SiCloudflare,
  SiCloudflareHex,
  SiFigma,
  SiFigmaHex,
  SiGithub,
  SiGmail,
  SiGmailHex,
  SiGooglecalendar,
  SiGooglecalendarHex,
  SiGooglechrome,
  SiGooglechromeHex,
  SiGoogledrive,
  SiGoogledriveHex,
  SiNotion,
  SiOpenai,
  SiOpenaiHex,
  SiSentry,
  SiSentryHex,
  SiSlack,
  SiSlackHex,
  SiVercel,
  type IconType as SimpleIconType,
} from '@icons-pack/react-simple-icons'
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type {
  BottomTab,
  FileChange,
  FileEntry,
  FilePreviewResult,
  GrokPermissionMode,
  GrokPluginInfo,
  GrokApiBackend,
  GrokCoreUpdateChannel,
  GrokModelProvider,
  GrokModelProviderInput,
  GrokModelProviderTestResult,
  GrokProviderKind,
  GrokReasoningEffort,
  GrokProviderModel,
  GrokSessionSummary,
  GrokSessionSettings,
  GrokSkillInfo,
  PermissionPrompt,
  QueuedPrompt,
  PreviewTarget,
  Task,
  TaskAttachment,
  TimelineItem,
  ToolCard,
  UiSnapshot,
  UiLanguage,
  WorkspaceProject,
} from '../shared/types.js'
import {
  DEFAULT_GROK_SESSION_SETTINGS,
  GROK_SLASH_COMMANDS,
} from '../shared/types.js'
import { buildModelCatalogChoices, type ModelCatalogChoice } from '../shared/model-catalog.js'
import type { GrokWorkbenchApi } from '../shared/api.js'
import { createPreviewApi } from './preview.js'
import { createTauriApi, isTauriRuntime } from './tauri.js'
import { FilePreview } from './file-preview/FilePreview.js'

declare global {
  interface Window {
    gw?: GrokWorkbenchApi
  }
}

const EMPTY: UiSnapshot = {
  bootstrapping: true,
  runtime: { command: 'grok', ok: false, detail: 'Starting...', authPresent: false, models: [] },
  tasks: [],
  projects: [],
  workspacePath: '',
  busy: false,
  queuedPrompts: [],
  timeline: [],
  tools: {},
  plan: [],
  diagnostics: [],
  files: [],
  changes: [],
  grokSessions: [],
  settings: { ...DEFAULT_GROK_SESSION_SETTINGS },
  mcpServers: [],
  plugins: [],
  skills: [],
  coreUpdate: {
    updateAvailable: false,
    channel: 'stable',
    autoUpdate: true,
    status: 'idle',
  },
}

const STARTERS = [
  { label: 'Analyze this project', text: 'Analyze this project structure and summarize architecture, risks, and next steps.' },
  { label: 'Fix a bug', text: 'Investigate and fix the most likely bug in this workspace. Explain the root cause and verification.' },
  { label: 'Build a feature', text: 'Propose and implement a useful feature for this project with tests where applicable.' },
  { label: 'Create a plan', text: '/plan ' },
]

const ACCESS_PROFILES: Array<{ value: GrokPermissionMode; label: string; compact: string; description: string }> = [
  { value: 'default', label: 'Ask first', compact: 'Ask first', description: 'Read-only work runs automatically. Grok asks before edits, commands, or external actions.' },
  { value: 'auto', label: 'Automatic', compact: 'Automatic', description: 'Rino reviews routine local actions and escalates or blocks anything uncertain.' },
  { value: 'bypassPermissions', label: 'Full access', compact: 'Full access', description: 'Run tools without ordinary approval prompts. Deny rules and hooks still apply.' },
]

const EFFORTS: Array<{ value: '' | GrokReasoningEffort; label: string }> = [
  { value: '', label: 'Default' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'XHigh' },
]

type ProviderPreset = { name: string; baseUrl: string; backend: GrokApiBackend; models?: GrokProviderModel[] }

const PROVIDER_PRESETS: Record<GrokProviderKind, ProviderPreset> = {
  openai: { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', backend: 'responses' },
  anthropic: { name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', backend: 'messages' },
  google: { name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', backend: 'chat_completions' },
  openrouter: { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', backend: 'chat_completions' },
  deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', backend: 'chat_completions' },
  mistral: { name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', backend: 'chat_completions' },
  together: { name: 'Together AI', baseUrl: 'https://api.together.xyz/v1', backend: 'chat_completions' },
  ollama: { name: 'Ollama', baseUrl: 'http://localhost:11434/v1', backend: 'chat_completions' },
  'azure-openai': { name: 'Azure OpenAI', baseUrl: '', backend: 'chat_completions' },
  mimo: { name: 'Xiaomi MiMo', baseUrl: 'https://api.xiaomimimo.com/v1', backend: 'chat_completions', models: [
    { id: 'mimo-v2.5-pro', name: 'MiMo V2.5 Pro', inputWindow: 1016576, outputWindow: 32000 },
    { id: 'mimo-v2.5', name: 'MiMo V2.5', inputWindow: 230144, outputWindow: 32000 },
  ] },
  kimi: { name: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', backend: 'chat_completions', models: [
    { id: 'kimi-k3', name: 'Kimi K3', inputWindow: 983040, outputWindow: 65536 },
    { id: 'kimi-k2.7-code-highspeed', name: 'Kimi K2.7 Code Highspeed', inputWindow: 245760, outputWindow: 16384 },
  ] },
  glm: { name: 'Zhipu GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', backend: 'chat_completions', models: [
    { id: 'glm-5.2', name: 'GLM-5.2', inputWindow: 184000, outputWindow: 16000 },
    { id: 'glm-5-turbo', name: 'GLM-5 Turbo', inputWindow: 184000, outputWindow: 16000 },
  ] },
  qwen: { name: 'Alibaba Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', backend: 'chat_completions', models: [
    { id: 'qwen3.7-plus', name: 'Qwen 3.7 Plus', inputWindow: 983040, outputWindow: 65536 },
    { id: 'qwen3.6-plus', name: 'Qwen 3.6 Plus', inputWindow: 245760, outputWindow: 16384 },
  ] },
  custom: { name: 'Custom provider', baseUrl: '', backend: 'chat_completions' },
}

const STORED_API_KEY_MASK = 'saved-api-key'

const LANGUAGE_OPTIONS: Array<{ value: UiLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'zh-CN', label: '中文（简体）' },
  { value: 'zh-TW', label: '中文（繁體）' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
]

const COPY: Record<UiLanguage, Record<string, string>> = {
  en: {},
  'zh-CN': { 'New task': '新建任务', Sessions: '会话', Marketplace: '插件', Projects: '项目', Settings: '设置', 'Search tasks': '搜索任务', 'No matching projects': '没有匹配的项目', General: '常规', Appearance: '外观', Agent: '智能体', Permissions: '权限', 'Models & accounts': '模型与账户', Integrations: '集成', Application: '应用', Shortcuts: '快捷键', Theme: '主题', 'Color scheme': '配色方案', Light: '浅色', Dark: '深色', 'Eye care': '护眼', System: '跟随系统', Language: '语言', 'Display language': '界面语言', Typography: '字体', 'UI font size': '界面字号', 'Code font size': '代码字号', 'Reduce motion': '减少动态效果', 'Custom providers': '模型提供商', 'Add provider': '添加提供商', 'Popular providers': '国内提供商', 'Default model': '默认模型', 'Reasoning effort': '推理强度' },
  'zh-TW': { 'New task': '新增任務', Sessions: '工作階段', Marketplace: '外掛', Projects: '專案', Settings: '設定', 'Search tasks': '搜尋任務', 'No matching projects': '沒有相符的專案', General: '一般', Appearance: '外觀', Agent: '代理程式', Permissions: '權限', 'Models & accounts': '模型與帳戶', Integrations: '整合', Application: '應用程式', Shortcuts: '快速鍵', Theme: '主題', 'Color scheme': '色彩配置', Light: '淺色', Dark: '深色', 'Eye care': '護眼', System: '跟隨系統', Language: '語言', 'Display language': '介面語言', Typography: '字型', 'Custom providers': '模型提供商', 'Add provider': '新增提供商', 'Popular providers': '熱門提供商' },
  ja: { 'New task': '新しいタスク', Sessions: 'セッション', Marketplace: 'プラグイン', Projects: 'プロジェクト', Settings: '設定', 'Search tasks': 'タスクを検索', General: '一般', Appearance: '外観', Agent: 'エージェント', Permissions: '権限', 'Models & accounts': 'モデルとアカウント', Integrations: '連携', Application: 'アプリ', Shortcuts: 'ショートカット', Theme: 'テーマ', 'Color scheme': '配色', Light: 'ライト', Dark: 'ダーク', System: 'システム', Language: '言語', 'Display language': '表示言語', Typography: '文字', 'Custom providers': 'モデルプロバイダー', 'Add provider': 'プロバイダーを追加', 'Popular providers': '人気のプロバイダー' },
  ko: { 'New task': '새 작업', Sessions: '세션', Marketplace: '플러그인', Projects: '프로젝트', Settings: '설정', 'Search tasks': '작업 검색', General: '일반', Appearance: '모양', Agent: '에이전트', Permissions: '권한', 'Models & accounts': '모델 및 계정', Integrations: '통합', Application: '애플리케이션', Shortcuts: '단축키', Theme: '테마', 'Color scheme': '색 구성표', Light: '라이트', Dark: '다크', System: '시스템', Language: '언어', 'Display language': '표시 언어', Typography: '타이포그래피', 'Custom providers': '모델 제공업체', 'Add provider': '제공업체 추가', 'Popular providers': '인기 제공업체' },
  fr: { 'New task': 'Nouvelle tâche', Sessions: 'Sessions', Marketplace: 'Extensions', Projects: 'Projets', Settings: 'Paramètres', 'Search tasks': 'Rechercher des tâches', General: 'Général', Appearance: 'Apparence', Agent: 'Agent', Permissions: 'Autorisations', 'Models & accounts': 'Modèles et comptes', Integrations: 'Intégrations', Application: 'Application', Shortcuts: 'Raccourcis', Theme: 'Thème', 'Color scheme': 'Palette', Light: 'Clair', Dark: 'Sombre', System: 'Système', Language: 'Langue', 'Display language': "Langue de l’interface", Typography: 'Typographie', 'Custom providers': 'Fournisseurs de modèles', 'Add provider': 'Ajouter un fournisseur', 'Popular providers': 'Fournisseurs populaires' },
  de: { 'New task': 'Neue Aufgabe', Sessions: 'Sitzungen', Marketplace: 'Erweiterungen', Projects: 'Projekte', Settings: 'Einstellungen', 'Search tasks': 'Aufgaben suchen', General: 'Allgemein', Appearance: 'Darstellung', Agent: 'Agent', Permissions: 'Berechtigungen', 'Models & accounts': 'Modelle und Konten', Integrations: 'Integrationen', Application: 'Anwendung', Shortcuts: 'Tastenkürzel', Theme: 'Design', 'Color scheme': 'Farbschema', Light: 'Hell', Dark: 'Dunkel', System: 'System', Language: 'Sprache', 'Display language': 'Anzeigesprache', Typography: 'Typografie', 'Custom providers': 'Modellanbieter', 'Add provider': 'Anbieter hinzufügen', 'Popular providers': 'Beliebte Anbieter' },
}

function copyFor(language: UiLanguage) {
  return (text: string) => COPY[language]?.[text] ?? text
}

const gw = window.gw ?? (isTauriRuntime() ? createTauriApi() : createPreviewApi())

type DeleteTarget =
  | { kind: 'task'; id: string; title: string }
  | { kind: 'project'; id: string; title: string }
  | { kind: 'session'; id: string; title: string }

type AppSurface = 'task' | 'marketplace'

type MarketplaceTab = 'plugins' | 'skills' | 'mcp'
type ComposerInvocation = { label: string; submit: boolean }

interface ProjectDraft {
  id?: string
  name: string
  folders: string[]
}

interface ComposerAttachment extends TaskAttachment {
  previewUrl?: string
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'])

function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) || 'attachment'
}

function extensionFromName(name: string): string {
  return name.includes('.') ? name.split('.').at(-1)!.toLowerCase() : ''
}

function isImageFile(name: string, mimeType?: string): boolean {
  return Boolean(mimeType?.startsWith('image/') || IMAGE_EXTENSIONS.has(extensionFromName(name)))
}

function fileToDataUrl(file: globalThis.File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('Could not read the pasted file'))
    reader.onload = () => resolve(String(reader.result || ''))
    reader.readAsDataURL(file)
  })
}

const clampPanelWidth = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function storedPanelWidth(key: string, fallback: number): number {
  const value = Number(window.localStorage.getItem(key))
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function WindowTitlebar(props: {
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onOpenAbout: () => void
}) {
  const runWindowAction = (action: 'minimize' | 'maximize' | 'close') => {
    if (!isTauriRuntime()) return
    const appWindow = getCurrentWindow()
    if (action === 'minimize') void appWindow.minimize()
    else if (action === 'maximize') void appWindow.toggleMaximize()
    else void appWindow.close()
  }

  return (
    <header className="window-titlebar" data-tauri-drag-region onDoubleClick={() => runWindowAction('maximize')}>
      <div className="window-titlebar-left" data-tauri-drag-region>
        <button
          type="button"
          className={`window-sidebar-toggle ${props.sidebarOpen ? 'active' : ''}`}
          onClick={props.onToggleSidebar}
          title={`${props.sidebarOpen ? 'Hide' : 'Show'} sidebar (Ctrl+B)`}
          aria-label={`${props.sidebarOpen ? 'Hide' : 'Show'} sidebar`}
          aria-pressed={props.sidebarOpen}
        >
          <SidebarSimple size={17} />
        </button>
        <button type="button" className="window-about-button" onClick={props.onOpenAbout}>About</button>
      </div>
      <div className="window-titlebar-right">
        <div className="window-controls" aria-label="Window controls">
          <button type="button" onClick={() => runWindowAction('minimize')} title="Minimize"><Minus size={16} /></button>
          <button type="button" onClick={() => runWindowAction('maximize')} title="Maximize or restore"><Square size={13} /></button>
          <button type="button" className="window-close" onClick={() => runWindowAction('close')} title="Close"><X size={16} /></button>
        </div>
      </div>
    </header>
  )
}

function RinoLogo(props: { size: number; alt?: string; className?: string }) {
  return (
    <img
      src="./assets/rino-logo.png"
      width={props.size}
      height={props.size}
      className={`rino-logo ${props.className ?? ''}`.trim()}
      alt={props.alt ?? ''}
      draggable={false}
    />
  )
}

type TimelineMessage = Extract<TimelineItem, { type: 'message' }>

interface ConversationTurn {
  id: string
  user?: TimelineMessage
  assistant?: TimelineMessage
  process: TimelineItem[]
  remaining: TimelineItem[]
}

function groupConversationTurns(items: TimelineItem[]): ConversationTurn[] {
  const turns: ConversationTurn[] = []
  let turn: ConversationTurn | undefined

  const ensureTurn = (id: string) => {
    if (!turn) turn = { id, process: [], remaining: [] }
    return turn
  }
  const finishTurn = () => {
    if (turn) turns.push(turn)
    turn = undefined
  }

  for (const item of items) {
    if (item.type === 'message' && item.role === 'user') {
      finishTurn()
      turn = { id: item.id, user: item, process: [], remaining: [] }
      continue
    }

    const current = ensureTurn(item.id)
    if (item.type === 'message' && item.role === 'assistant') {
      current.assistant = current.assistant
        ? {
            ...current.assistant,
            text: current.assistant.text + item.text,
            streaming: Boolean(current.assistant.streaming || item.streaming),
          }
        : { ...item }
      continue
    }
    if (item.type === 'message' && item.role === 'status' && /stopped|cancelled|canceled/i.test(item.text)) {
      current.remaining.push(item)
      continue
    }
    if (item.type === 'tool' || (item.type === 'message' && (item.role === 'thinking' || item.role === 'status'))) {
      current.process.push(item)
      continue
    }
    current.remaining.push(item)
  }
  finishTurn()
  return turns
}

function processLabels(language: UiLanguage) {
  const copy: Partial<Record<UiLanguage, { processed: string; processing: string; thoughts: string; commands: string; command: string }>> = {
    'zh-CN': { processed: '已处理', processing: '处理中', thoughts: '思考过程', commands: '运行了多个命令', command: '运行了 1 个命令' },
    'zh-TW': { processed: '已處理', processing: '處理中', thoughts: '思考過程', commands: '執行了多個命令', command: '執行了 1 個命令' },
    ja: { processed: '処理済み', processing: '処理中', thoughts: '思考プロセス', commands: '複数のコマンドを実行', command: '1 件のコマンドを実行' },
    ko: { processed: '처리됨', processing: '처리 중', thoughts: '사고 과정', commands: '여러 명령 실행', command: '명령 1개 실행' },
    fr: { processed: 'Traité', processing: 'Traitement', thoughts: 'Raisonnement', commands: 'Plusieurs commandes exécutées', command: '1 commande exécutée' },
    de: { processed: 'Verarbeitet', processing: 'In Bearbeitung', thoughts: 'Gedankengang', commands: 'Mehrere Befehle ausgeführt', command: '1 Befehl ausgeführt' },
  }
  return copy[language] ?? { processed: 'Processed', processing: 'Processing', thoughts: 'Thought process', commands: 'Ran multiple commands', command: 'Ran 1 command' }
}

function commandCountLabel(language: UiLanguage, count: number): string {
  if (count === 1) return processLabels(language).command
  if (language === 'zh-CN') return `运行了 ${count} 个命令`
  if (language === 'zh-TW') return `執行了 ${count} 個命令`
  if (language === 'ja') return `${count} 件のコマンドを実行`
  if (language === 'ko') return `명령 ${count}개 실행`
  if (language === 'fr') return `${count} commandes exécutées`
  if (language === 'de') return `${count} Befehle ausgeführt`
  return `Ran ${count} commands`
}

function formatProcessDuration(items: TimelineItem[], tools: Record<string, ToolCard>): string | undefined {
  const timings = items
    .filter((item): item is Extract<TimelineItem, { type: 'tool' }> => item.type === 'tool')
    .map(item => tools[item.toolId])
    .filter((tool): tool is ToolCard => Boolean(tool?.startedAt))
  if (!timings.length) return undefined
  const startedAt = Math.min(...timings.map(tool => tool.startedAt!))
  const completedAt = Math.max(...timings.map(tool => tool.completedAt ?? Date.now()))
  const seconds = Math.max(1, Math.round((completedAt - startedAt) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`
}

function App() {
  const [snap, setSnap] = useState<UiSnapshot>(EMPTY)
  const [activeSurface, setActiveSurface] = useState<AppSurface>('task')
  const [marketplaceTab, setMarketplaceTab] = useState<MarketplaceTab>('plugins')
  const [draft, setDraft] = useState('')
  const [composerInvocation, setComposerInvocation] = useState<ComposerInvocation | null>(null)
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([])
  const [toast, setToast] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [taskSearch, setTaskSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sessionLibraryOpen, setSessionLibraryOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [inspectorExpanded, setInspectorExpanded] = useState(false)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [inspectorTab, setInspectorTab] = useState<BottomTab>('changes')
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null)
  const [sidebarWidth, setSidebarWidth] = useState(() => clampPanelWidth(storedPanelWidth('grok.sidebarWidth', 272), 220, 420))
  const [inspectorWidth, setInspectorWidth] = useState(() => clampPanelWidth(storedPanelWidth('grok.inspectorWidth', 560), 380, 920))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [taskMenuOpen, setTaskMenuOpen] = useState(false)
  const [renameDraft, setRenameDraft] = useState<string | null>(null)
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [projectDraft, setProjectDraft] = useState<ProjectDraft | null>(null)
  const [projectSaving, setProjectSaving] = useState(false)
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(() => new Set())
  const [slashOpen, setSlashOpen] = useState(false)
  const [pendingFullAccess, setPendingFullAccess] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [planFeedback, setPlanFeedback] = useState('')
  const [switchingTaskId, setSwitchingTaskId] = useState<string | null>(null)
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null)
  const [hoveredTraceId, setHoveredTraceId] = useState<string | null>(null)
  const [traceScrolling, setTraceScrolling] = useState(false)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingMessageText, setEditingMessageText] = useState('')
  const timelineRef = useRef<HTMLDivElement>(null)
  const composerInputRef = useRef<HTMLElement>(null)
  const scrollPositionsRef = useRef(new Map<string, number>())
  const shouldFollowTailRef = useRef(true)
  const traceFrameRef = useRef<number | null>(null)
  const traceIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const taskActionsRef = useRef<HTMLDivElement>(null)
  const projectActionsRef = useRef<HTMLDivElement>(null)
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const previousBusy = useRef(false)
  const previousPermission = useRef<string | undefined>(undefined)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  useEffect(() => {
    const off = gw.onSnapshot(value => setSnap(value as UiSnapshot))
    void gw.getSnapshot().then(value => {
      if (value) setSnap(value as UiSnapshot)
    })
    return () => {
      off()
      if (toastTimer.current) clearTimeout(toastTimer.current)
      resizeCleanupRef.current?.()
    }
  }, [])

  useEffect(() => {
    if (!taskMenuOpen) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!taskActionsRef.current?.contains(event.target as Node)) setTaskMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [taskMenuOpen])

  useEffect(() => {
    if (!projectMenuOpen) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!projectActionsRef.current?.contains(event.target as Node)) setProjectMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [projectMenuOpen])

  useEffect(() => {
      const onKey = (event: globalThis.KeyboardEvent) => {
        if (event.key === 'Escape') {
          if (pendingDelete && !deleting) setPendingDelete(null)
          else if (aboutOpen) setAboutOpen(false)
          else if (slashOpen) setSlashOpen(false)
          else if (taskMenuOpen) setTaskMenuOpen(false)
          else if (renameDraft !== null) setRenameDraft(null)
          else if (projectMenuOpen) setProjectMenuOpen(false)
          else if (projectDraft && !projectSaving) setProjectDraft(null)
        else if (settingsOpen) setSettingsOpen(false)
        else if (searchOpen) setSearchOpen(false)
        else if (sessionLibraryOpen) setSessionLibraryOpen(false)
        else if (snap.busy) void gw.cancel()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setActiveSurface('task')
        void gw.createTask('New task').then((result: { ok?: boolean; error?: string }) => {
          if (result?.ok === false) showToast(result.error || 'Could not create task')
        })
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        setSidebarOpen(value => !value)
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        setActiveSurface('task')
        setTerminalOpen(value => !value)
      }
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        setActiveSurface('task')
        setInspectorOpen(false)
        setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [aboutOpen, deleting, pendingDelete, projectDraft, projectMenuOpen, projectSaving, renameDraft, searchOpen, sessionLibraryOpen, settingsOpen, showToast, slashOpen, snap.busy, taskMenuOpen])

  const activeTask = useMemo(
    () => snap.tasks.find(task => task.id === snap.activeTaskId),
    [snap.tasks, snap.activeTaskId],
  )
  const settings = snap.settings ?? DEFAULT_GROK_SESSION_SETTINGS
  const t = useMemo(() => copyFor(settings.language), [settings.language])
  const visibleTimeline = useMemo(
    () => snap.timeline.filter(item => settings.showThinking || item.type !== 'message' || item.role !== 'thinking'),
    [settings.showThinking, snap.timeline],
  )
  const conversationTurns = useMemo(() => groupConversationTurns(visibleTimeline), [visibleTimeline])
  const userTraceItems = useMemo(
    () => visibleTimeline.filter((item): item is Extract<TimelineItem, { type: 'message' }> => item.type === 'message' && item.role === 'user'),
    [visibleTimeline],
  )
  const liveStreamingId = useMemo(() => {
    if (!snap.busy) return undefined
    return [...conversationTurns].reverse().find(turn => turn.assistant?.streaming)?.assistant?.id
  }, [conversationTurns, snap.busy])

  const syncHistoryTrace = useCallback(() => {
    const scroller = timelineRef.current
    if (!scroller) return
    if (snap.activeTaskId) scrollPositionsRef.current.set(snap.activeTaskId, scroller.scrollTop)
    shouldFollowTailRef.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 96
    const rows = Array.from(scroller.querySelectorAll<HTMLElement>('[data-user-turn="true"]'))
    if (!rows.length) {
      setActiveTraceId(null)
      return
    }
    const focusLine = scroller.getBoundingClientRect().top + Math.min(scroller.clientHeight * 0.36, 280)
    let nearest = rows[0]
    for (const row of rows) {
      if (row.getBoundingClientRect().top <= focusLine) nearest = row
      else break
    }
    setActiveTraceId(nearest.dataset.timelineId ?? null)
  }, [snap.activeTaskId])

  const onConversationScroll = useCallback(() => {
    setTraceScrolling(true)
    if (traceIdleTimerRef.current) clearTimeout(traceIdleTimerRef.current)
    traceIdleTimerRef.current = setTimeout(() => {
      setTraceScrolling(false)
      traceIdleTimerRef.current = null
    }, 190)
    if (traceFrameRef.current !== null) cancelAnimationFrame(traceFrameRef.current)
    traceFrameRef.current = requestAnimationFrame(() => {
      traceFrameRef.current = null
      syncHistoryTrace()
    })
  }, [syncHistoryTrace])

  useEffect(() => {
    const scroller = timelineRef.current
    if (!scroller || !snap.activeTaskId) return
    const frame = requestAnimationFrame(() => {
      const saved = scrollPositionsRef.current.get(snap.activeTaskId!)
      scroller.scrollTop = saved ?? scroller.scrollHeight
      shouldFollowTailRef.current = true
      syncHistoryTrace()
      setSwitchingTaskId(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [snap.activeTaskId, syncHistoryTrace])

  useEffect(() => {
    const scroller = timelineRef.current
    if (!scroller || !snap.busy || !shouldFollowTailRef.current) return
    const frame = requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight
      syncHistoryTrace()
    })
    return () => cancelAnimationFrame(frame)
  }, [snap.busy, snap.timeline, snap.tools, syncHistoryTrace])

  useEffect(() => () => {
    if (traceFrameRef.current !== null) cancelAnimationFrame(traceFrameRef.current)
    if (traceIdleTimerRef.current) clearTimeout(traceIdleTimerRef.current)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = settings.theme
    root.lang = settings.language
    root.style.setProperty('--ui-font-size', `${settings.uiFontSize}px`)
    root.style.setProperty('--code-font-size', `${settings.codeFontSize}px`)
    root.classList.toggle('reduce-motion', settings.reduceMotion)
  }, [settings.codeFontSize, settings.language, settings.reduceMotion, settings.theme, settings.uiFontSize])

  useEffect(() => window.localStorage.setItem('grok.sidebarWidth', String(sidebarWidth)), [sidebarWidth])
  useEffect(() => window.localStorage.setItem('grok.inspectorWidth', String(inspectorWidth)), [inspectorWidth])

  useEffect(() => {
    const notify = (title: string, body: string) => {
      if (!('Notification' in window) || Notification.permission !== 'granted') return
      new Notification(title, { body })
    }
    if (settings.notifyOnCompletion && previousBusy.current && !snap.busy && !snap.error) {
      notify('Rino finished', activeTask?.title || 'Your task is ready to review.')
    }
    if (settings.notifyOnApproval && snap.permission && previousPermission.current !== snap.permission.requestId) {
      notify('Rino needs approval', snap.permission.title)
    }
    previousBusy.current = snap.busy
    previousPermission.current = snap.permission?.requestId
  }, [activeTask?.title, settings.notifyOnApproval, settings.notifyOnCompletion, snap.busy, snap.error, snap.permission])
  const models = useMemo(
    () => buildModelCatalogChoices(settings.model, snap.runtime, snap.modelProviders),
    [settings.model, snap.modelProviders, snap.runtime.defaultModel, snap.runtime.models],
  )
  const filteredTasks = useMemo(() => {
    const query = taskSearch.trim().toLowerCase()
    return query ? snap.tasks.filter(task => task.title.toLowerCase().includes(query)) : snap.tasks
  }, [snap.tasks, taskSearch])
  const visibleProjects = useMemo(() => {
    const projects = snap.projects ?? []
    const visible = taskSearch.trim() ? projects.filter(project => filteredTasks.some(task => projectContainsWorkspace(project, task.workspace))) : projects
    return [...visible].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt.localeCompare(a.updatedAt))
  }, [filteredTasks, snap.projects, taskSearch])
  const canSend = Boolean(
    (draft.trim() || composerInvocation || attachments.length)
    && snap.runtime.ok
    && !snap.bootstrapping
    && (snap.busy || (!snap.permission && !snap.planApproval && !snap.userQuestion)),
  )
  const slashFilter = draft.startsWith('/') ? draft.slice(1).toLowerCase() : ''
  const slashMatches = useMemo(() => {
    if (!draft.startsWith('/')) return []
    return GROK_SLASH_COMMANDS.filter(command => (
      command.command.slice(1).toLowerCase().includes(slashFilter)
      || command.label.toLowerCase().includes(slashFilter)
    ))
  }, [draft, slashFilter])
  const skillFilter = draft.startsWith('$') ? draft.slice(1).split(/\s/, 1)[0].toLowerCase() : ''
  const skillInvocationComplete = /^\$[^\s]+\s/.test(draft)
  const skillMatches = useMemo(() => {
    if (!draft.startsWith('$') || skillInvocationComplete) return []
    return (snap.skills ?? []).filter(skill => (
      skill.userInvocable !== false
      && (skill.name.toLowerCase().includes(skillFilter) || (skill.description ?? '').toLowerCase().includes(skillFilter))
    )).slice(0, 10)
  }, [draft, skillFilter, skillInvocationComplete, snap.skills])

  const submit = useCallback(async () => {
    const invocation = composerInvocation
    const submittedDraft = draft.trim()
    const text = [invocation?.submit ? invocation.label : '', submittedDraft].filter(Boolean).join(' ')
    if ((!text && !attachments.length) || !canSend) return
    const submittedAttachments = attachments
    setDraft('')
    setComposerInvocation(null)
    setAttachments([])
    setSlashOpen(false)
    const result = await gw.submit(text, submittedAttachments.map(({ previewUrl: _previewUrl, ...attachment }) => attachment)) as { ok: boolean; error?: string; presented?: boolean; queued?: boolean }
    if (!result.ok) {
      if (!result.presented) showToast(result.error ?? 'Could not send this message')
      setDraft(submittedDraft)
      setComposerInvocation(invocation)
      setAttachments(submittedAttachments)
    } else if (result.queued) {
      showToast('Message queued')
    }
  }, [attachments, canSend, composerInvocation, draft, showToast])

  const copyMessage = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      showToast('Message copied')
    } catch {
      showToast('Could not copy this message')
    }
  }, [showToast])

  const beginEditingMessage = useCallback((item: Extract<TimelineItem, { type: 'message' }>) => {
    setEditingMessageId(item.id)
    setEditingMessageText(item.text)
  }, [])

  const resendEditedMessage = useCallback(async (item: Extract<TimelineItem, { type: 'message' }>) => {
    const text = editingMessageText.trim()
    if (!text || !snap.runtime.ok || snap.bootstrapping) return
    const result = await gw.submit(text, item.attachments ?? []) as { ok: boolean; error?: string; presented?: boolean; queued?: boolean }
    if (!result.ok) {
      if (!result.presented) showToast(result.error ?? 'Could not resend this message')
      return
    }
    setEditingMessageId(null)
    setEditingMessageText('')
    if (result.queued) showToast('Edited message queued')
  }, [editingMessageText, showToast, snap.bootstrapping, snap.runtime.ok])

  const removeQueuedPrompt = useCallback(async (queueId: string) => {
    const result = await gw.removeQueuedPrompt(queueId) as { ok: boolean; error?: string }
    if (!result.ok) showToast(result.error ?? 'Could not remove queued message')
  }, [showToast])

  const editQueuedPrompt = useCallback(async (prompt: QueuedPrompt) => {
    const result = await gw.removeQueuedPrompt(prompt.id) as { ok: boolean; error?: string }
    if (!result.ok) {
      showToast(result.error ?? 'Could not edit queued message')
      return
    }
    setComposerInvocation(null)
    setDraft(prompt.text)
    setAttachments(prompt.attachments.map(attachment => ({ ...attachment })))
    requestAnimationFrame(() => composerInputRef.current?.focus())
  }, [showToast])

  const clearQueuedPrompts = useCallback(async () => {
    const queued = snap.queuedPrompts.filter(item => !item.taskId || item.taskId === snap.activeTaskId)
    const results = await Promise.all(queued.map(item => gw.removeQueuedPrompt(item.id) as Promise<{ ok: boolean }>))
    if (results.some(result => !result.ok)) showToast('Some queued messages could not be removed')
  }, [showToast, snap.activeTaskId, snap.queuedPrompts])

  const reauthenticateXai = useCallback(async () => {
    const result = await gw.startXaiLogin() as { ok: boolean; error?: string; pending?: boolean }
    if (!result.ok) {
      showToast(result.error || 'Could not start xAI sign-in')
      return
    }
    showToast(result.pending ? 'xAI sign-in is already open' : 'Complete sign-in in your browser; Rino will reconnect automatically')
  }, [showToast])

  const selectTask = useCallback(async (taskId: string) => {
    if (taskId === snap.activeTaskId || switchingTaskId) return
    const scroller = timelineRef.current
    if (scroller && snap.activeTaskId) scrollPositionsRef.current.set(snap.activeTaskId, scroller.scrollTop)
    setActiveSurface('task')
    setAttachments([])
    setHoveredTraceId(null)
    setSwitchingTaskId(taskId)
    const result = await gw.selectTask(taskId) as { ok?: boolean; error?: string }
    if (result?.ok === false) {
      setSwitchingTaskId(null)
      showToast(result.error || 'Could not switch task')
    }
  }, [showToast, snap.activeTaskId, switchingTaskId])

  const jumpToHistoryItem = useCallback((itemId: string) => {
    const scroller = timelineRef.current
    const row = scroller?.querySelector<HTMLElement>(`[data-timeline-id="${CSS.escape(itemId)}"]`)
    if (!row) return
    row.scrollIntoView({ behavior: settings.reduceMotion ? 'auto' : 'smooth', block: 'center' })
    setActiveTraceId(itemId)
  }, [settings.reduceMotion])

  const onComposerKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Backspace' && composerInvocation && !draft) {
      event.preventDefault()
      setComposerInvocation(null)
      return
    }
    const submitWithEnter = settings.enterToSend && !event.shiftKey
    const submitWithShortcut = !settings.enterToSend && (event.ctrlKey || event.metaKey)
    if (event.key === 'Enter' && (submitWithEnter || submitWithShortcut)) {
      event.preventDefault()
      void submit()
    }
    if (event.key === 'Escape' && slashOpen) setSlashOpen(false)
  }, [composerInvocation, draft, settings.enterToSend, slashOpen, submit])

  const applySettings = useCallback(async (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) => {
    const result = await gw.updateSettings(patch) as { ok: boolean; error?: string; presented?: boolean }
    if (!result.ok && !result.presented) showToast(result.error ?? 'Could not update settings')
  }, [showToast])

  const patchSettings = useCallback(async (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) => {
    if (patch.permissionMode === 'bypassPermissions' && settings.permissionMode !== 'bypassPermissions') {
      setPendingFullAccess(true)
      return
    }
    if ((patch.notifyOnApproval || patch.notifyOnCompletion) && 'Notification' in window && Notification.permission === 'default') {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        showToast('Desktop notifications are disabled by Windows')
        return
      }
    }
    await applySettings(patch)
  }, [applySettings, settings.permissionMode, showToast])

  const openInspector = (tab: BottomTab) => {
    setActiveSurface('task')
    setInspectorTab(tab)
    if (tab !== 'browser') setInspectorExpanded(false)
    if (tab === 'browser' && inspectorWidth < 480) setInspectorWidth(560)
    setInspectorOpen(true)
  }

  const openPreviewTarget = useCallback((target: PreviewTarget) => {
    setPreviewTarget(target)
    setInspectorTab(target.kind === 'url' ? 'browser' : 'preview')
    setInspectorExpanded(false)
    setInspectorOpen(true)
    setActiveSurface('task')
  }, [])

  const openFilePreview = useCallback((path: string, label?: string) => {
    openPreviewTarget({ kind: 'file', value: path, label: label || pathBase(path) })
  }, [openPreviewTarget])

  const beginPanelResize = useCallback((panel: 'sidebar' | 'inspector', event: ReactPointerEvent<HTMLDivElement>) => {
    if (window.innerWidth <= 840) return
    event.preventDefault()
    resizeCleanupRef.current?.()
    const startX = event.clientX
    const startWidth = panel === 'sidebar' ? sidebarWidth : inspectorWidth
    document.body.classList.add('panel-resizing')

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.buttons === 0) {
        finish()
        return
      }
      if (panel === 'sidebar') {
        setSidebarWidth(clampPanelWidth(startWidth + moveEvent.clientX - startX, 220, 420))
        return
      }
      const maxWidth = Math.max(420, Math.min(920, window.innerWidth - (sidebarOpen ? sidebarWidth : 0) - 440))
      setInspectorWidth(clampPanelWidth(startWidth - moveEvent.clientX + startX, 380, maxWidth))
    }
    const finish = () => {
      document.body.classList.remove('panel-resizing')
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', finish)
      if (resizeCleanupRef.current === finish) resizeCleanupRef.current = null
    }
    resizeCleanupRef.current = finish
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('mouseup', finish)
    window.addEventListener('blur', finish)
  }, [inspectorWidth, sidebarOpen, sidebarWidth])

  const addAttachmentPaths = useCallback(async (paths: string[]) => {
    const additions = await Promise.all(paths.map(async path => {
      const name = fileNameFromPath(path)
      const image = isImageFile(name)
      let previewUrl: string | undefined
      let mimeType: string | undefined
      let size: number | undefined
      if (image) {
        const preview = await gw.attachmentPreview(path) as { ok?: boolean; dataUrl?: string; mimeType?: string; size?: number }
        if (preview.ok) {
          previewUrl = preview.dataUrl
          mimeType = preview.mimeType
          size = preview.size
        }
      }
      return {
        id: `attachment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        path,
        mimeType,
        size,
        kind: image ? 'image' as const : 'file' as const,
        previewUrl,
      }
    }))
    setAttachments(current => {
      const existing = new Set(current.map(item => item.path.toLowerCase()))
      return [...current, ...additions.filter(item => !existing.has(item.path.toLowerCase()))].slice(0, 20)
    })
    showToast(`${additions.length} file${additions.length === 1 ? '' : 's'} attached`)
  }, [showToast])

  const addPastedFiles = useCallback(async (files: globalThis.File[]) => {
    const additions: ComposerAttachment[] = []
    for (const file of files.slice(0, 20)) {
      try {
        if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name || 'File'} is larger than 50 MB`)
        const dataUrl = await fileToDataUrl(file)
        const dataBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
        const stored = await gw.storeAttachment({ name: file.name || 'pasted-image.png', mimeType: file.type, dataBase64 }) as { ok?: boolean; path?: string; error?: string; size?: number; mimeType?: string }
        if (!stored.ok || !stored.path) throw new Error(stored.error || 'Could not save the pasted file')
        const name = file.name || fileNameFromPath(stored.path)
        const image = isImageFile(name, file.type)
        additions.push({
          id: `attachment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name,
          path: stored.path,
          mimeType: stored.mimeType || file.type,
          size: stored.size || file.size,
          kind: image ? 'image' : 'file',
          previewUrl: image ? dataUrl : undefined,
        })
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not paste this file')
      }
    }
    if (!additions.length) return
    setAttachments(current => [...current, ...additions].slice(0, 20))
    showToast(`${additions.length} pasted file${additions.length === 1 ? '' : 's'} attached`)
  }, [showToast])

  const onComposerPaste = useCallback((event: ReactClipboardEvent<HTMLElement>) => {
    const files = Array.from(event.clipboardData.files)
    if (!files.length) return
    event.preventDefault()
    void addPastedFiles(files)
  }, [addPastedFiles])

  const onComposerDrop = useCallback((event: ReactDragEvent<HTMLDivElement>) => {
    const files = Array.from(event.dataTransfer.files)
    if (!files.length) return
    event.preventDefault()
    void addPastedFiles(files)
  }, [addPastedFiles])

  const attachFiles = useCallback(async () => {
    if (!isTauriRuntime()) {
      openInspector('files')
      showToast('Choose a project file from the workspace panel')
      return
    }
    const selected = await openDialog({ multiple: true, directory: false, title: 'Attach files to this task' })
    const paths = Array.isArray(selected) ? selected : selected ? [selected] : []
    if (!paths.length) return
    await addAttachmentPaths(paths)
  }, [addAttachmentPaths, showToast])

  const beginCreateProject = useCallback(() => {
    setProjectMenuOpen(false)
    setProjectDraft({ name: '', folders: [] })
  }, [])

  const beginEditProject = useCallback((project?: WorkspaceProject) => {
    if (!project) return
    setProjectMenuOpen(false)
    setProjectDraft({ id: project.id, name: project.name, folders: [...project.folders] })
  }, [])

  const addProjectFolder = useCallback(async () => {
    if (!projectDraft) return
    const result = await gw.chooseProjectFolder() as { ok: boolean; path?: string; error?: string }
    if (!result.ok || !result.path) {
      if (result.error && result.error !== 'cancelled') showToast(result.error)
      return
    }
    setProjectDraft(current => {
      if (!current || current.folders.some(folder => samePath(folder, result.path!))) return current
      return {
        ...current,
        name: current.name || pathBase(result.path!),
        folders: [result.path!],
      }
    })
  }, [projectDraft, showToast])

  const saveProject = useCallback(async () => {
    if (!projectDraft || !projectDraft.name.trim() || !projectDraft.folders.length || projectSaving) return
    setProjectSaving(true)
    const result = await gw.saveProject({ ...projectDraft, name: projectDraft.name.trim() }) as { ok: boolean; error?: string }
    setProjectSaving(false)
    if (!result.ok) {
      showToast(result.error || 'Could not save project')
      return
    }
    setProjectDraft(null)
    showToast(projectDraft.id ? 'Project updated' : 'Project created')
  }, [projectDraft, projectSaving, showToast])

  const selectProject = useCallback(async (project: WorkspaceProject) => {
    setCollapsedProjects(current => {
      const next = new Set(current)
      next.delete(project.id)
      return next
    })
    if (project.id === snap.activeProjectId) return
    const result = await gw.selectProject(project.id) as { ok: boolean; error?: string }
    if (!result.ok) showToast(result.error || 'Could not switch project')
  }, [showToast, snap.activeProjectId])

  const toggleProject = useCallback((project: WorkspaceProject) => {
    setCollapsedProjects(current => {
      const next = new Set(current)
      if (next.has(project.id)) next.delete(project.id)
      else next.add(project.id)
      return next
    })
  }, [])

  const beginRenameActiveTask = useCallback(() => {
    if (!activeTask) return
    setTaskMenuOpen(false)
    setRenameDraft(activeTask.title)
  }, [activeTask])

  const confirmRenameActiveTask = useCallback(async () => {
    const title = renameDraft?.trim()
    if (!activeTask || !title) return
    if (title === activeTask.title) {
      setRenameDraft(null)
      return
    }
    const result = await gw.renameTask(activeTask.id, title) as { ok: boolean; error?: string }
    if (!result.ok) showToast(result.error ?? 'Could not rename task')
    else setRenameDraft(null)
  }, [activeTask, renameDraft, showToast])

  const requestTaskDelete = useCallback((task: Task) => {
    if (snap.busy && task.id === snap.activeTaskId) {
      showToast('Stop the active task before deleting it')
      return
    }
    setPendingDelete({ kind: 'task', id: task.id, title: task.title })
    setTaskMenuOpen(false)
  }, [showToast, snap.activeTaskId, snap.busy])

  const requestProjectDelete = useCallback((project: WorkspaceProject) => {
    const activeTask = snap.tasks.find(task => task.id === snap.activeTaskId)
    if (snap.busy && activeTask && projectContainsWorkspace(project, activeTask.workspace)) {
      showToast('Stop the active task before deleting this project')
      return
    }
    setPendingDelete({ kind: 'project', id: project.id, title: project.name })
    setProjectMenuOpen(false)
  }, [showToast, snap.activeTaskId, snap.busy, snap.tasks])

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    const result = pendingDelete.kind === 'task'
      ? await gw.deleteTask(pendingDelete.id) as { ok: boolean; error?: string }
      : pendingDelete.kind === 'project'
        ? await gw.deleteProject(pendingDelete.id) as { ok: boolean; error?: string }
        : await gw.deleteGrokSession(pendingDelete.id) as { ok: boolean; error?: string }
    setDeleting(false)
    if (!result.ok) {
      showToast(result.error ?? `Could not delete ${pendingDelete.kind}`)
      return
    }
    showToast(pendingDelete.kind === 'task' ? 'Task deleted' : pendingDelete.kind === 'project' ? 'Project removed' : 'Runtime session deleted')
    setPendingDelete(null)
  }, [deleting, pendingDelete, showToast])

  return (
    <div className="desktop-frame">
      <WindowTitlebar
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen(value => !value)}
        onOpenAbout={() => setAboutOpen(true)}
      />
      <div
      className={`app-shell ${sidebarOpen ? '' : 'sidebar-collapsed'} ${activeSurface === 'task' && inspectorOpen ? 'inspector-visible' : ''} ${activeSurface === 'task' && inspectorOpen && inspectorExpanded ? 'inspector-expanded' : ''} ${activeSurface === 'task' && inspectorOpen && inspectorExpanded && inspectorTab === 'preview' ? 'preview-inspector-expanded' : ''}`}
      style={{ '--sidebar-width': `${sidebarWidth}px`, '--inspector-width': `${inspectorWidth}px` } as CSSProperties}
    >
      <aside className="sidebar" aria-label="Task navigation">
        <div className="sidebar-titlebar">
          <button type="button" className="brand-button" title="Rino">
            <RinoLogo size={20} />
            <span>Rino</span>
          </button>
          <button
            type="button"
            className={`icon-button subtle sidebar-search-toggle ${searchOpen ? 'selected' : ''}`}
            onClick={() => setSearchOpen(value => !value)}
            title={t('Search tasks')}
            aria-label={t('Search tasks')}
            aria-expanded={searchOpen}
          >
            <MagnifyingGlass size={18} />
          </button>
        </div>

        <nav className="primary-nav">
          <button type="button" className="nav-button" onClick={() => { setActiveSurface('task'); void gw.createTask('New task').then((result: { ok?: boolean; error?: string }) => { if (result?.ok === false) showToast(result.error || 'Could not create task') }) }}>
            <NotePencil size={17} />
            <span>{t('New task')}</span>
            <kbd>Ctrl N</kbd>
          </button>
          <button type="button" className={`nav-button ${activeSurface === 'task' && sessionLibraryOpen ? 'active' : ''}`} onClick={() => { setActiveSurface('task'); setInspectorOpen(false); setSessionLibraryOpen(true); void gw.listGrokSessions() }}>
            <ClockCounterClockwise size={17} />
            <span>{t('Sessions')}</span>
          </button>
          <button type="button" className={`nav-button ${activeSurface === 'marketplace' ? 'active' : ''}`} onClick={() => { setActiveSurface('marketplace'); setInspectorOpen(false) }}>
            <PuzzlePiece size={17} />
            <span>{t('Marketplace')}</span>
          </button>
        </nav>

        {searchOpen ? (
          <div className="sidebar-search">
            <MagnifyingGlass size={15} />
            <input autoFocus value={taskSearch} onChange={event => setTaskSearch(event.target.value)} placeholder={t('Search tasks')} />
            {taskSearch ? (
              <button type="button" className="clear-button" onClick={() => setTaskSearch('')} title="Clear search"><X size={13} /></button>
            ) : null}
          </div>
        ) : null}

        <div className="project-section-heading">
          <span>{t('Projects')}</span>
          <div className="project-heading-actions" ref={projectActionsRef}>
            <button type="button" onClick={() => setProjectMenuOpen(value => !value)} title="Project actions" aria-expanded={projectMenuOpen}><DotsThree size={17} weight="bold" /></button>
            <button type="button" onClick={beginCreateProject} title="Create project"><Plus size={17} /></button>
            {projectMenuOpen ? (
              <div className="project-menu">
                <button type="button" onClick={() => beginEditProject(snap.projects.find(project => project.id === snap.activeProjectId))} disabled={!snap.activeProjectId}><NotePencil size={14} />Edit current project</button>
                <button type="button" className="danger" onClick={() => { const project = snap.projects.find(item => item.id === snap.activeProjectId); if (project) requestProjectDelete(project) }} disabled={!snap.activeProjectId}><Trash size={14} />Delete current project</button>
              </div>
            ) : null}
          </div>
        </div>
        <div className="task-scroll project-scroll">
          {visibleProjects.map(project => (
            <ProjectGroup
              key={project.id}
              project={project}
              tasks={filteredTasks.filter(task => projectContainsWorkspace(project, task.workspace))}
              active={project.id === snap.activeProjectId}
              collapsed={collapsedProjects.has(project.id)}
              activeTaskId={snap.activeTaskId}
              busyTaskId={snap.busy ? snap.activeTaskId : undefined}
              onActivate={() => void selectProject(project)}
              onToggle={() => toggleProject(project)}
              onSelectTask={id => void selectTask(id)}
              onDeleteTask={requestTaskDelete}
              onDeleteProject={() => requestProjectDelete(project)}
              onEditProject={() => beginEditProject(project)}
              onPinProject={() => void gw.setProjectPinned(project.id, !project.pinned)}
              onOpenProject={() => void gw.openPath(projectWorkspaceRoot(project))}
              onArchiveTasks={async () => {
                const result = await gw.archiveProjectTasks(project.id) as { ok?: boolean; error?: string; archivedTaskIds?: string[] }
                showToast(result.ok ? `Archived ${result.archivedTaskIds?.length ?? 0} tasks` : result.error || 'Could not archive tasks')
              }}
            />
          ))}
          {!visibleProjects.length ? <div className="sidebar-empty">{t('No matching projects')}</div> : null}
        </div>

        <button type="button" className="settings-button" onClick={() => { setActiveSurface('task'); setInspectorOpen(false); setSettingsOpen(true) }}>
          <GearSix size={18} />
          <span>{t('Settings')}</span>
        </button>
        <div className="sidebar-resizer" role="separator" aria-label="Resize sidebar" aria-orientation="vertical" onPointerDown={event => beginPanelResize('sidebar', event)} />
      </aside>

      {activeSurface === 'task' ? <main className="task-surface">
        <header className="task-header">
          <div className="task-header-left" title={snap.workspacePath}>
            <FolderSimple size={17} />
            <h1>{activeTask?.title ?? t('New task')}</h1>
            <div className="task-header-menu" ref={taskActionsRef}>
              <button type="button" className={`icon-button compact ${taskMenuOpen ? 'selected' : ''}`} onClick={() => setTaskMenuOpen(value => !value)} title="Task actions" aria-expanded={taskMenuOpen}>
                <DotsThree size={19} weight="bold" />
              </button>
              {taskMenuOpen ? (
                <div className="task-menu">
                  <button type="button" onClick={beginRenameActiveTask} disabled={!activeTask}><NotePencil size={14} />Rename task</button>
                  <button type="button" className="danger" onClick={() => { if (activeTask) requestTaskDelete(activeTask) }} disabled={!activeTask || (snap.busy && activeTask.id === snap.activeTaskId)}><Trash size={14} />Delete task</button>
                </div>
              ) : null}
            </div>
          </div>
          <div className="task-actions">
            <button type="button" className={`icon-button ${inspectorOpen && inspectorTab === 'browser' ? 'selected' : ''}`} onClick={() => inspectorOpen && inspectorTab === 'browser' ? setInspectorOpen(false) : openInspector('browser')} title="Open browser panel">
              <GlobeSimple size={18} />
            </button>
            <button type="button" className={`icon-button ${inspectorOpen && inspectorTab !== 'browser' ? 'selected' : ''}`} onClick={() => inspectorOpen && inspectorTab !== 'browser' ? setInspectorOpen(false) : openInspector('changes')} title="Toggle project panel">
              <Sidebar size={18} />
            </button>
            <button type="button" className={`icon-button ${terminalOpen ? 'selected' : ''}`} onClick={() => setTerminalOpen(value => !value)} title="Toggle terminal (Ctrl+J)">
              <TerminalWindow size={18} />
            </button>
          </div>
        </header>

        <div className={`conversation ${switchingTaskId ? 'task-switching' : ''}`} ref={timelineRef} onScroll={onConversationScroll}>
          {userTraceItems.length > 1 ? (
            <HistoryTrace
              items={userTraceItems}
              activeId={activeTraceId}
              hoveredId={hoveredTraceId}
              scrolling={traceScrolling}
              onHover={setHoveredTraceId}
              onJump={jumpToHistoryItem}
            />
          ) : null}
          <div className="conversation-inner">
            {!snap.timeline.length ? (
              <EmptyConversation
                project={pathBase(snap.workspacePath)}
                onStarter={text => { setComposerInvocation(null); setDraft(text) }}
              />
            ) : (
              conversationTurns.map((turn, index) => {
                const processKey = `process:${turn.id}`
                const runningTurn = snap.busy && index === conversationTurns.length - 1
                const processOpen = expanded[processKey] ?? runningTurn
                return (
                  <section key={turn.id} className="conversation-turn">
                    {turn.user ? (
                      <div className="timeline-anchor" data-timeline-id={turn.user.id} data-user-turn="true">
                        <TimelineRow
                          item={turn.user}
                          showStreamCursor={false}
                          tools={snap.tools}
                          expanded={expanded}
                          language={settings.language}
                          onToggle={id => setExpanded(value => ({ ...value, [id]: !value[id] }))}
                          onOpenPath={path => openFilePreview(path)}
                          onReauthenticate={reauthenticateXai}
                          editing={editingMessageId === turn.user.id}
                          editText={editingMessageId === turn.user.id ? editingMessageText : undefined}
                          onBeginEdit={beginEditingMessage}
                          onEditText={setEditingMessageText}
                          onCancelEdit={() => { setEditingMessageId(null); setEditingMessageText('') }}
                          onSendEdit={resendEditedMessage}
                          onCopyMessage={copyMessage}
                        />
                      </div>
                    ) : null}
                    {turn.process.length ? (
                      <ProcessGroup
                        items={turn.process}
                        tools={snap.tools}
                        open={processOpen}
                        busy={runningTurn}
                        language={settings.language}
                        expanded={expanded}
                        onToggle={() => setExpanded(value => ({ ...value, [processKey]: !processOpen }))}
                        onToggleTool={id => setExpanded(value => ({ ...value, [id]: !value[id] }))}
                        onOpenPath={path => openFilePreview(path)}
                      />
                    ) : null}
                    {turn.assistant ? (
                      <TimelineRow
                        item={turn.assistant}
                        showStreamCursor={turn.assistant.id === liveStreamingId}
                        tools={snap.tools}
                        expanded={expanded}
                        language={settings.language}
                        onToggle={id => setExpanded(value => ({ ...value, [id]: !value[id] }))}
                        onOpenPath={path => openFilePreview(path)}
                        files={snap.files}
                        workspacePath={snap.workspacePath}
                        onOpenPreview={openPreviewTarget}
                        onReauthenticate={reauthenticateXai}
                      />
                    ) : null}
                    {turn.remaining.map(item => (
                      <TimelineRow
                        key={item.id}
                        item={item}
                        showStreamCursor={false}
                        tools={snap.tools}
                        expanded={expanded}
                        language={settings.language}
                        onToggle={id => setExpanded(value => ({ ...value, [id]: !value[id] }))}
                        onOpenPath={path => openFilePreview(path)}
                        files={snap.files}
                        workspacePath={snap.workspacePath}
                        onOpenPreview={openPreviewTarget}
                        onReauthenticate={reauthenticateXai}
                      />
                    ))}
                  </section>
                )
              })
            )}
            {snap.activity && (snap.timeline.length > 0 || snap.busy) ? (
              <div className="activity-line"><SpinnerGap size={15} className={snap.busy ? 'spin' : ''} />{snap.activity}</div>
            ) : null}
          </div>
        </div>

        <div className="composer-dock">
          <Composer
            inputRef={composerInputRef}
            draft={draft}
            invocation={composerInvocation}
            attachments={attachments}
            setDraft={value => {
              setDraft(value)
               setSlashOpen(value.startsWith('/') || value.startsWith('$'))
            }}
            onKeyDown={onComposerKeyDown}
            onSubmit={() => void submit()}
            onCancel={() => void gw.cancel()}
            onAddContext={() => openInspector('files')}
            onAttach={() => void attachFiles()}
            onPaste={onComposerPaste}
            onDrop={onComposerDrop}
            onRemoveAttachment={id => setAttachments(value => value.filter(item => item.id !== id))}
            onClearInvocation={() => setComposerInvocation(null)}
            queuedPrompts={snap.queuedPrompts.filter(item => !item.taskId || item.taskId === snap.activeTaskId)}
            onEditQueued={prompt => void editQueuedPrompt(prompt)}
            onRemoveQueued={queueId => void removeQueuedPrompt(queueId)}
            onClearQueue={() => void clearQueuedPrompts()}
            canSend={canSend}
            busy={snap.busy}
            disabled={!snap.runtime.ok || snap.bootstrapping}
            models={models}
            settings={settings}
            onSettings={patchSettings}
            slashOpen={slashOpen}
             slashMatches={slashMatches}
             skillMatches={skillMatches}
             onPickSlash={command => {
              setComposerInvocation(null)
              setDraft(command.takesArg ? `${command.command} ` : command.command)
              setSlashOpen(false)
             }}
             onPickSkill={skill => {
               setComposerInvocation({ label: `$${skill.name}`, submit: true })
               setDraft('')
               setSlashOpen(false)
             }}
          />
        </div>
        {terminalOpen ? <TerminalPanel snap={snap} onClose={() => setTerminalOpen(false)} /> : null}
      </main> : (
        <MarketplaceSurface
          snap={snap}
          initialTab={marketplaceTab}
          onRefresh={() => void gw.refreshIntegrations()}
          onOpenPath={path => void gw.openPath(path)}
          onOpenGrokHome={() => void gw.openGrokHome()}
          onNotify={showToast}
          onUseSkill={name => {
            setComposerInvocation({ label: `$${name}`, submit: true })
            setDraft('')
            setSlashOpen(false)
            setActiveSurface('task')
          }}
          onStartCreator={kind => {
            const created = buildCreatorPrompt(kind, snap.skills)
            setActiveSurface('task')
            setInspectorOpen(false)
            setSessionLibraryOpen(false)
            setSettingsOpen(false)
            setComposerInvocation({
              label: `$${created.skillName ?? (kind === 'plugin' ? 'create-plugin' : 'create-skill')}`,
              submit: Boolean(created.skillName),
            })
            setSlashOpen(false)
            setDraft(created.draft)
            showToast(kind === 'plugin' ? 'Continue in chat to create a plugin with Rino' : 'Continue in chat to create a skill with Rino')
            requestAnimationFrame(() => {
              const el = composerInputRef.current
              if (!el) return
              el.focus()
              if (el instanceof HTMLTextAreaElement) {
                const end = el.value.length
                el.setSelectionRange(end, end)
                return
              }
              const selection = window.getSelection()
              const range = document.createRange()
              range.selectNodeContents(el)
              range.collapse(false)
              selection?.removeAllRanges()
              selection?.addRange(range)
            })
          }}
        />
      )}

      {activeSurface === 'task' && inspectorOpen ? (
        <WorkspaceInspector
          snap={snap}
          tab={inspectorTab}
          expanded={inspectorExpanded}
          onTab={tab => {
            setInspectorTab(tab)
            if (tab !== 'browser') setInspectorExpanded(false)
          }}
          onToggleExpanded={() => setInspectorExpanded(value => !value)}
          onClose={() => {
            setInspectorExpanded(false)
            setInspectorOpen(false)
          }}
          onResize={event => beginPanelResize('inspector', event)}
          onOpenPath={path => openFilePreview(path)}
          onOpenFolder={path => void gw.openPath(path)}
          previewTarget={previewTarget}
          onRefresh={() => void gw.refreshWorkspace()}
          onNotify={showToast}
        />
      ) : null}

      {sessionLibraryOpen ? (
        <SessionLibrary snap={snap} onClose={() => setSessionLibraryOpen(false)} onRefresh={() => void gw.listGrokSessions()} onDelete={session => setPendingDelete({ kind: 'session', id: session.sessionId, title: session.title || session.sessionId.slice(0, 8) })} onResume={(id, title) => {
          void gw.resumeGrokSession(id, title)
          setSessionLibraryOpen(false)
        }} />
      ) : null}

      {settingsOpen ? (
        <SettingsModal
          snap={snap}
          settings={settings}
          models={models}
          onPatch={patchSettings}
          onOpenIntegration={tab => {
            setSettingsOpen(false)
            setInspectorOpen(false)
            setMarketplaceTab(tab)
            setActiveSurface('marketplace')
            void gw.refreshIntegrations()
          }}
          onRefreshIntegrations={() => void gw.refreshIntegrations()}
          onOpenGrokHome={() => void gw.openGrokHome()}
          onNotify={showToast}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {aboutOpen ? <AboutDialog onClose={() => setAboutOpen(false)} /> : null}

      {projectDraft ? (
        <ProjectEditor
          draft={projectDraft}
          saving={projectSaving}
          onChange={setProjectDraft}
          onAddFolder={() => void addProjectFolder()}
          onCancel={() => setProjectDraft(null)}
          onSave={() => void saveProject()}
        />
      ) : null}

      {renameDraft !== null ? (
        <RenameTaskEditor
          value={renameDraft}
          saving={false}
          onChange={setRenameDraft}
          onCancel={() => setRenameDraft(null)}
          onSave={() => void confirmRenameActiveTask()}
        />
      ) : null}

      {pendingFullAccess ? (
        <Modal title="Enable full access?" icon={<LockKeyOpen size={19} weight="fill" />}>
          <p className="modal-copy">Rino will be able to edit files and run tools without ordinary approval prompts. Project deny rules and hooks still apply.</p>
          <div className="permission-warning"><WarningCircle size={16} weight="fill" /><span>Use this only for workspaces and instructions you trust.</span></div>
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={() => setPendingFullAccess(false)}>Cancel</button>
            <button type="button" className="primary-button danger-fill" onClick={() => {
              setPendingFullAccess(false)
              void applySettings({ permissionMode: 'bypassPermissions', reconnect: true })
            }}>Enable full access</button>
          </div>
        </Modal>
      ) : null}

      {pendingDelete ? (
        <Modal title={pendingDelete.kind === 'task' ? 'Delete task?' : pendingDelete.kind === 'project' ? 'Delete project?' : 'Delete runtime session?'} icon={<Trash size={19} weight="fill" />}>
          <p className="modal-copy"><strong>{pendingDelete.title}</strong></p>
          <div className="delete-warning"><WarningCircle size={17} weight="fill" /><span>{pendingDelete.kind === 'task'
            ? 'This removes the task from Rino. Its runtime session history remains available in Sessions.'
            : pendingDelete.kind === 'project'
              ? 'This removes the project and its tasks from Rino. Source folders and runtime session history are not deleted.'
              : 'This permanently deletes the local runtime session history. Linked tasks remain, but will be detached and reset.'}</span></div>
          <div className="modal-actions">
            <button type="button" className="secondary-button" disabled={deleting} onClick={() => setPendingDelete(null)}>Cancel</button>
            <button type="button" className="primary-button danger-fill" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? 'Deleting...' : 'Delete'}</button>
          </div>
        </Modal>
      ) : null}

      {snap.permission ? <PermissionReview prompt={snap.permission} onResolve={optionId => void gw.resolvePermission(snap.permission!.requestId, optionId)} /> : null}

      {snap.planApproval ? (
        <Modal title="Review plan" icon={<ListChecks size={19} />} wide>
          <p className="modal-copy">Rino has finished planning. Review the implementation outline before work starts.</p>
          <pre className="plan-preview">{snap.planApproval.planMarkdown || 'No plan content was returned.'}</pre>
          <label className="form-field">Feedback
            <textarea rows={3} value={planFeedback} onChange={event => setPlanFeedback(event.target.value)} placeholder="Optional revision notes" />
          </label>
          <div className="modal-actions">
            <button type="button" className="primary-button" onClick={() => {
              void gw.answerPlanApproval(snap.planApproval!.approvalId, 'approve')
              setPlanFeedback('')
            }}>Approve plan</button>
            <button type="button" className="secondary-button" onClick={() => {
              void gw.answerPlanApproval(snap.planApproval!.approvalId, 'request_changes', planFeedback)
              setPlanFeedback('')
            }}>Request changes</button>
            <button type="button" className="text-button danger" onClick={() => void gw.answerPlanApproval(snap.planApproval!.approvalId, 'abandon')}>Abandon</button>
          </div>
        </Modal>
      ) : null}

      {snap.userQuestion ? (
        <Modal title="Rino has a question" icon={<ChatCircleDots size={19} />}>
          <p>{snap.userQuestion.title}</p>
          <div className="modal-actions vertical">
            {snap.userQuestion.options.map(option => (
              <button key={option.optionId} type="button" className="choice-button" onClick={() => void gw.answerUserQuestion(snap.userQuestion!.questionId, option.optionId)}>{option.name}<CaretRight size={14} /></button>
            ))}
            <button type="button" className="text-button" onClick={() => void gw.answerUserQuestion(snap.userQuestion!.questionId, null)}>Skip</button>
          </div>
        </Modal>
      ) : null}

      {snap.error ? (
        <div className="runtime-banner"><WarningCircle size={16} /><span>{snap.error}</span><button type="button" onClick={() => void gw.reconnect()}>Reconnect</button></div>
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}
      </div>
    </div>
  )
}

function ProjectGroup(props: {
  project: WorkspaceProject
  tasks: Task[]
  active: boolean
  collapsed: boolean
  activeTaskId?: string
  busyTaskId?: string
  onActivate: () => void
  onToggle: () => void
  onSelectTask: (id: string) => void
  onDeleteTask: (task: Task) => void
  onDeleteProject: () => void
  onEditProject: () => void
  onPinProject: () => void
  onOpenProject: () => void
  onArchiveTasks: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const hasLiveTask = props.tasks.some(task => ['running', 'waiting_permission', 'waiting_plan_review'].includes(task.status))
  useEffect(() => {
    if (!menuOpen) return
    const close = (event: MouseEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menuOpen])
  return (
    <section className={`project-group ${props.active ? 'active-project' : ''}`}>
      <div className="project-row">
        <button type="button" className="project-caret" onClick={props.onToggle} title={props.collapsed ? 'Expand project' : 'Collapse project'} aria-expanded={!props.collapsed}><CaretDown size={12} /></button>
        <button type="button" className="project-select" onClick={props.onActivate} title={`Workspace Root: ${projectWorkspaceRoot(props.project)}`}>
          {props.active ? <FolderOpen size={17} /> : <FolderSimple size={17} />}
          <span>{props.project.name}</span>
        </button>
        <div className="project-row-actions">
          {hasLiveTask ? <span className="project-live-dot" title="A task is running" /> : null}
          {props.project.pinned ? <PushPin size={12} weight="fill" className="project-pinned-mark" /> : null}
          <div className="project-item-menu-anchor" ref={menuRef}>
            <button type="button" className="project-item-menu-trigger" onClick={() => setMenuOpen(value => !value)} title={`Manage ${props.project.name}`} aria-expanded={menuOpen}><DotsThree size={16} weight="bold" /></button>
            {menuOpen ? <div className="project-item-menu">
              <button type="button" onClick={() => { props.onPinProject(); setMenuOpen(false) }}><PushPin size={15} />{props.project.pinned ? 'Unpin project' : 'Pin project'}</button>
              <button type="button" onClick={() => { props.onOpenProject(); setMenuOpen(false) }}><FolderOpen size={15} />Open in File Explorer</button>
              <button type="button" onClick={() => { props.onEditProject(); setMenuOpen(false) }}><GearSix size={15} />Edit project</button>
              <button type="button" disabled={!props.tasks.length || hasLiveTask} onClick={() => { props.onArchiveTasks(); setMenuOpen(false) }}><ClockCounterClockwise size={15} />Archive tasks</button>
              <button type="button" className="danger" disabled={hasLiveTask} onClick={() => { props.onDeleteProject(); setMenuOpen(false) }}><X size={15} />Remove</button>
            </div> : null}
          </div>
        </div>
      </div>
      {!props.collapsed ? <div className="project-tasks">
        {props.tasks.map(task => <div className="task-row-shell" key={task.id}>
          <button type="button" className={`task-row ${task.id === props.activeTaskId ? 'active' : ''}`} onClick={() => props.onSelectTask(task.id)}>
            <span className="task-row-title">{task.title}</span>
            <span className="task-row-meta"><TaskState state={task.status} />{relativeTime(task.updatedAt)}</span>
          </button>
          <button type="button" className="task-row-delete" disabled={task.id === props.busyTaskId} onClick={() => props.onDeleteTask(task)} title={task.id === props.busyTaskId ? 'Stop this task before deleting it' : `Delete ${task.title}`} aria-label={`Delete ${task.title}`}><Trash size={13} /></button>
        </div>)}
        {!props.tasks.length ? <div className="project-empty-task">No tasks yet</div> : null}
      </div> : null}
    </section>
  )
}

function ProjectEditor(props: {
  draft: ProjectDraft
  saving: boolean
  onChange: (draft: ProjectDraft) => void
  onAddFolder: () => void
  onCancel: () => void
  onSave: () => void
}) {
  const canSave = Boolean(props.draft.name.trim() && props.draft.folders.length && !props.saving)
  return (
    <div className="surface-overlay project-editor-overlay" onMouseDown={event => { if (event.currentTarget === event.target && !props.saving) props.onCancel() }}>
      <section className="project-editor" role="dialog" aria-modal="true" aria-labelledby="project-editor-title">
        <header>
          <h2 id="project-editor-title">{props.draft.id ? 'Edit project' : 'Create project'}</h2>
          <button type="button" className="icon-button" onClick={props.onCancel} disabled={props.saving} title="Close"><X size={18} /></button>
        </header>
        <label className="project-name-field">
          <FolderSimple size={19} />
          <input autoFocus value={props.draft.name} onChange={event => props.onChange({ ...props.draft, name: event.target.value })} placeholder="Project name" />
        </label>
        <div className="project-source-heading">Workspace Root</div>
        <div className="project-source-list">
          {props.draft.folders.map(folder => (
            <div className="project-source-row" key={folder}>
              <FolderOpen size={18} />
              <span><strong>{pathBase(folder)}</strong><small>{folder}</small></span>
              <button type="button" onClick={() => props.onChange({ ...props.draft, folders: props.draft.folders.filter(item => item !== folder) })} title={`Remove ${folder}`}><X size={15} /></button>
            </div>
          ))}
            <button type="button" className="project-add-source" onClick={props.onAddFolder}>
              <FolderSimple size={24} /><span>{props.draft.folders.length ? 'Change Workspace Root' : 'Choose Workspace Root'}</span>
            </button>
        </div>
        <footer>
          <button type="button" className="secondary-button project-cancel" onClick={props.onCancel} disabled={props.saving}>Cancel</button>
          <button type="button" className="primary-button" onClick={props.onSave} disabled={!canSave}>{props.saving ? 'Saving...' : props.draft.id ? 'Save project' : 'Create project'}</button>
        </footer>
      </section>
    </div>
  )
}

function RenameTaskEditor(props: {
  value: string
  saving: boolean
  onChange: (value: string) => void
  onCancel: () => void
  onSave: () => void
}) {
  return (
    <div className="surface-overlay rename-task-overlay" onMouseDown={event => { if (event.currentTarget === event.target) props.onCancel() }}>
      <section className="rename-task-editor" role="dialog" aria-modal="true" aria-labelledby="rename-task-title">
        <header><h2 id="rename-task-title">Rename task</h2><button type="button" className="icon-button" onClick={props.onCancel} title="Close"><X size={17} /></button></header>
        <input autoFocus value={props.value} onChange={event => props.onChange(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && props.value.trim()) props.onSave() }} aria-label="Task name" />
        <footer><button type="button" className="secondary-button" onClick={props.onCancel}>Cancel</button><button type="button" className="primary-button" disabled={!props.value.trim() || props.saving} onClick={props.onSave}>Rename</button></footer>
      </section>
    </div>
  )
}

function TaskState(props: { state: Task['status']; compact?: boolean }) {
  const config = {
    running: { label: 'Running', icon: <SpinnerGap size={12} className="spin" /> },
    waiting_permission: { label: 'Approval', icon: <WarningCircle size={12} weight="fill" /> },
    waiting_plan_review: { label: 'Plan review', icon: <ListChecks size={12} /> },
    completed: { label: 'Done', icon: <CheckCircle size={12} weight="fill" /> },
    failed: { label: 'Failed', icon: <WarningCircle size={12} weight="fill" /> },
    cancelled: { label: 'Cancelled', icon: <Circle size={12} /> },
    idle: { label: 'Idle', icon: <Circle size={10} weight="fill" /> },
  }[props.state]
  return <span className={`task-state state-${props.state}`} title={config.label}>{config.icon}{props.compact ? config.label : null}</span>
}

function EmptyConversation(props: { project: string; onStarter: (text: string) => void }) {
  return (
    <div className="empty-conversation">
      <div className="empty-mark"><RinoLogo size={28} /></div>
      <h2>What should Rino work on?</h2>
      <p>Start a task in {props.project || 'this workspace'}, or choose a common workflow.</p>
      <div className="starter-grid">
        {STARTERS.map(starter => (
          <button key={starter.label} type="button" onClick={() => props.onStarter(starter.text)}>
            <span>{starter.label}</span><CaretRight size={14} />
          </button>
        ))}
      </div>
    </div>
  )
}

function HistoryTrace(props: {
  items: Array<Extract<TimelineItem, { type: 'message' }>>
  activeId: string | null
  hoveredId: string | null
  scrolling: boolean
  onHover: (id: string | null) => void
  onJump: (id: string) => void
}) {
  const activeIndex = Math.max(0, props.items.findIndex(item => item.id === props.activeId))
  return (
    <nav className={`history-trace ${props.scrolling ? 'is-scrolling' : 'is-idle'}`} aria-label="Your requests in this conversation">
      <div className="history-trace-track">
        {props.items.map((item, index) => {
          const preview = historyPreview(item)
          const active = props.activeId === item.id
          const distance = Math.min(4, Math.abs(index - activeIndex))
          return (
            <div key={item.id} className={`history-trace-stop distance-${distance}${active ? ' is-active' : ''}`}>
              <button
                type="button"
                className={active ? 'active' : ''}
                aria-label={`Jump to ${preview.label}: ${preview.text}`}
                aria-current={active ? 'location' : undefined}
                onMouseEnter={() => props.onHover(item.id)}
                onMouseLeave={() => props.onHover(null)}
                onFocus={() => props.onHover(item.id)}
                onBlur={() => props.onHover(null)}
                onClick={() => props.onJump(item.id)}
              >
                <span className="history-dot" aria-hidden="true" />
              </button>
              {props.hoveredId === item.id ? (
                <div className="history-trace-preview" role="status">
                  <p>{preview.text}</p>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </nav>
  )
}

function historyPreview(item: Extract<TimelineItem, { type: 'message' }>): { label: string; text: string } {
  return { label: 'Your request', text: compactPreview(item.text || item.attachments?.map(attachment => attachment.name).join(', ') || 'Attached files') }
}

function compactPreview(value: string): string {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length > 132 ? `${compact.slice(0, 129)}...` : compact
}

function MessageAttachments(props: { attachments: TaskAttachment[]; onOpenPath: (path: string) => void }) {
  return (
    <div className="message-attachments">
      {props.attachments.map(attachment => (
        <button key={attachment.id} type="button" onClick={() => props.onOpenPath(attachment.path)} title={attachment.path}>
          <span className="message-attachment-icon"><File size={16} /></span>
          <span><strong>{attachment.name}</strong><small>{attachment.kind === 'image' ? 'Image' : extensionFromName(attachment.name).toUpperCase() || 'File'}</small></span>
        </button>
      ))}
    </div>
  )
}

function artifactTarget(rawValue: string, label: string, files: FileEntry[] = [], workspace = ''): PreviewTarget | null {
  const value = rawValue.trim().replace(/^<|>$/g, '')
  if (/^https?:\/\//i.test(value)) return { kind: 'url', value, label }
  const clean = value.replace(/^@/, '').replace(/[),.;:]+$/, '')
  if (!/\.(?:png|jpe?g|webp|gif|bmp|svg|mp4|webm|mov|mp3|wav|ogg|pdf|md|mdx|txt|json|jsonl|ya?ml|toml|csv|log|tsx?|jsx?|css|html?|py|rs|go|java|c|cpp|h|hpp|sql|docx?|xlsx?|pptx?|zip|exe|msi)$/i.test(clean)) return null
  const normalized = clean.replace(/\\/g, '/').replace(/^\.\//, '')
  const exact = files.find(file => !file.isDirectory && file.relativePath.replace(/\\/g, '/') === normalized)
  const basenameMatch = files.find(file => !file.isDirectory && file.relativePath.replace(/\\/g, '/').endsWith(`/${pathBase(normalized)}`))
  const absolute = /^[A-Za-z]:[\\/]/.test(clean) || clean.startsWith('/')
    ? clean
    : exact?.absolutePath || basenameMatch?.absolutePath || `${workspace.replace(/[\\/]+$/, '')}\\${normalized.replace(/\//g, '\\')}`
  return { kind: 'file', value: absolute, label }
}

function ArtifactReference(props: { target: PreviewTarget; onPreview?: (target: PreviewTarget) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('blur', close) }
  }, [menu])
  const openPreview = () => props.onPreview ? props.onPreview(props.target) : void gw.openPath(props.target.value)
  const copy = async (value: string, message: string) => {
    await navigator.clipboard.writeText(value)
    setMenu(null)
    void message
  }
  return (
    <span className="artifact-reference-shell">
      <button
        type="button"
        className="artifact-reference"
        onClick={openPreview}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setMenu({ x: event.clientX, y: event.clientY }) }}
        title={props.target.value}
      >
        {props.target.kind === 'url' ? <GlobeSimple size={14} /> : <File size={14} />}
        <span>{props.target.label || props.target.value}</span>
      </button>
      {menu ? <div className="artifact-context-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={event => event.stopPropagation()}>
        <button type="button" onClick={openPreview}>{props.target.kind === 'url' ? <GlobeSimple size={16} /> : <File size={16} />}{props.target.kind === 'url' ? 'Preview link' : 'Open file'}</button>
        {props.target.kind === 'file' ? <button type="button" onClick={() => { void gw.openInCode(props.target.value); setMenu(null) }}><Code size={16} />Open in VS Code</button> : null}
        <button type="button" onClick={() => { void gw.openPath(props.target.value); setMenu(null) }}><ArrowsOutSimple size={16} />{props.target.kind === 'file' ? 'Open with default app' : 'Open externally'}</button>
        <div className="artifact-context-separator" />
        <button type="button" onClick={() => void copy(props.target.value, 'Copied')}><CopySimple size={16} />{props.target.kind === 'url' ? 'Copy link' : 'Copy path'}</button>
        {props.target.kind === 'file' ? <button type="button" onClick={async () => { const result = await gw.readFileContent(props.target.value) as { ok?: boolean; text?: string }; if (result.ok && result.text !== undefined) await copy(result.text, 'File contents copied') }}><FileText size={16} />Copy file contents</button> : null}
        {props.target.kind === 'file' ? <button type="button" onClick={() => { void gw.revealPath(props.target.value); setMenu(null) }}><FolderOpen size={16} />Show in File Explorer</button> : null}
      </div> : null}
    </span>
  )
}

function ProcessGroup(props: {
  items: TimelineItem[]
  tools: Record<string, ToolCard>
  open: boolean
  busy: boolean
  language: UiLanguage
  expanded: Record<string, boolean>
  onToggle: () => void
  onToggleTool: (id: string) => void
  onOpenPath: (path: string) => void
}) {
  const labels = processLabels(props.language)
  const thinkingText = props.items
    .filter((item): item is TimelineMessage => item.type === 'message' && item.role === 'thinking')
    .map(item => item.text)
    .join('')
  const statusItems = props.items.filter((item): item is TimelineMessage => item.type === 'message' && item.role === 'status')
  const toolItems = props.items.filter((item): item is Extract<TimelineItem, { type: 'tool' }> => item.type === 'tool')
  const duration = formatProcessDuration(props.items, props.tools)

  return (
    <div className={`process-group ${props.busy ? 'running' : ''}`}>
      <button type="button" className="process-group-summary" onClick={props.onToggle} aria-expanded={props.open}>
        {props.busy ? <SpinnerGap size={14} className="spin" /> : null}
        <span>{props.busy ? labels.processing : labels.processed}{duration ? ` ${duration}` : ''}</span>
        <CaretDown size={13} className={props.open ? 'rotated' : ''} />
      </button>
      {props.open ? (
        <div className="process-group-body">
          {thinkingText ? (
            <details className="process-thinking">
              <summary><Brain size={14} />{labels.thoughts}<CaretRight size={12} /></summary>
              <div>{thinkingText}</div>
            </details>
          ) : null}
          {toolItems.length ? (
            <div className="process-tools">
              <div className="process-section-title"><TerminalWindow size={14} />{commandCountLabel(props.language, toolItems.length)}</div>
              {toolItems.map(item => (
                <TimelineRow
                  key={item.id}
                  item={item}
                  showStreamCursor={false}
                  tools={props.tools}
                  expanded={props.expanded}
                  language={props.language}
                  onToggle={props.onToggleTool}
                  onOpenPath={props.onOpenPath}
                />
              ))}
            </div>
          ) : null}
          {statusItems.map(item => <div key={item.id} className="process-status"><Circle size={6} weight="fill" />{item.text}</div>)}
        </div>
      ) : null}
    </div>
  )
}

function TimelineRow(props: {
  item: TimelineItem
  showStreamCursor: boolean
  tools: Record<string, ToolCard>
  expanded: Record<string, boolean>
  language: UiLanguage
  onToggle: (id: string) => void
  onOpenPath: (path: string) => void
  files?: FileEntry[]
  workspacePath?: string
  onOpenPreview?: (target: PreviewTarget) => void
  onReauthenticate?: () => void
  editing?: boolean
  editText?: string
  onBeginEdit?: (item: Extract<TimelineItem, { type: 'message' }>) => void
  onEditText?: (text: string) => void
  onCancelEdit?: () => void
  onSendEdit?: (item: Extract<TimelineItem, { type: 'message' }>) => void
  onCopyMessage?: (text: string) => void
}) {
  const { item } = props
  const artifactMarkdownComponents: any = {
    a: ({ href, children }: { href?: string; children?: ReactNode }) => {
      const value = href || String(children)
      const target = artifactTarget(value, String(children), props.files, props.workspacePath)
      return target ? <ArtifactReference target={target} onPreview={props.onOpenPreview} /> : <a href={href}>{children}</a>
    },
    code: ({ className, children }: { className?: string; children?: ReactNode }) => {
      const value = String(children).replace(/\n$/, '')
      const target = !className ? artifactTarget(value, value, props.files, props.workspacePath) : null
      return target ? <ArtifactReference target={target} onPreview={props.onOpenPreview} /> : <code className={className}>{children}</code>
    },
  }
  if (item.type === 'message') {
    if (item.role === 'thinking') {
      return (
        <details className="thinking-row">
          <summary><Brain size={15} />{processLabels(props.language).thoughts}<CaretRight size={13} className="summary-caret" /></summary>
          <div>{item.text}</div>
        </details>
      )
    }
    if (item.role === 'status') {
      const stopped = item.text.match(/^You stopped after (.+)$/i)
      const text = stopped && props.language === 'zh-CN'
        ? `你在 ${stopped[1]} 后停止了`
        : stopped && props.language === 'zh-TW'
          ? `你在 ${stopped[1]} 後停止了`
          : item.text
      return <div className="status-row"><Circle size={7} weight="fill" />{text}</div>
    }
    if (item.role === 'error') return (
      <article className={`agent-error-card error-${item.errorKind || 'unknown'}`}>
        <div className="agent-error-icon"><WarningCircle size={17} weight="fill" /></div>
        <div className="agent-error-copy">
          <div className="agent-error-heading"><strong>{item.title || 'Rino could not continue'}</strong>{item.recoverable && item.errorKind !== 'authentication' && item.errorKind !== 'storage' ? <span>You can retry</span> : null}</div>
          <p>{item.text}</p>
          {item.detail ? <details><summary>Show details<CaretRight size={12} /></summary><pre>{item.detail}</pre></details> : null}
          {item.errorKind === 'authentication' && props.onReauthenticate ? <button type="button" className="agent-error-action" onClick={props.onReauthenticate}><ArrowClockwise size={13} />Re-authenticate and reconnect</button> : null}
          {item.errorKind === 'storage' && props.onOpenPreview ? <button type="button" className="agent-error-action" onClick={() => props.onOpenPreview?.({ kind: 'url', value: 'https://docs.x.ai/developers/faq/security', label: 'xAI Zero Data Retention' })}><Cloud size={13} />Configure video output storage</button> : null}
        </div>
      </article>
    )
    if (item.role === 'user') {
      const isChinese = props.language === 'zh-CN' || props.language === 'zh-TW'
      const copyLabel = isChinese ? '复制消息' : 'Copy message'
      const editLabel = isChinese ? '编辑消息' : 'Edit message'
      const cancelLabel = isChinese ? '取消' : 'Cancel'
      const sendLabel = isChinese ? '发送' : 'Send'
      const timestamp = item.createdAt
        ? new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(item.createdAt)
        : ''
      return (
        <article className={`message-row user ${props.editing ? 'editing' : ''}`}>
          <div className="message-content">
            {props.editing ? (
              <div className="message-edit-card">
                <textarea
                  autoFocus
                  value={props.editText ?? item.text}
                  onChange={event => props.onEditText?.(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') props.onCancelEdit?.()
                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) props.onSendEdit?.(item)
                  }}
                  aria-label={editLabel}
                />
                <div className="message-edit-actions">
                  <button type="button" className="secondary-button" onClick={props.onCancelEdit}>{cancelLabel}</button>
                  <button type="button" className="primary-button" disabled={!props.editText?.trim()} onClick={() => props.onSendEdit?.(item)}>{sendLabel}</button>
                </div>
              </div>
            ) : (
              <>
                {item.attachments?.length ? <MessageAttachments attachments={item.attachments} onOpenPath={props.onOpenPath} /> : null}
                {item.text ? <div className="message-text">{item.text}</div> : null}
                <div className="message-actions">
                  {timestamp ? <time>{timestamp}</time> : null}
                  <button type="button" onClick={() => props.onCopyMessage?.(item.text)} title={copyLabel} aria-label={copyLabel}><CopySimple size={15} /></button>
                  <button type="button" onClick={() => props.onBeginEdit?.(item)} title={editLabel} aria-label={editLabel}><NotePencil size={15} /></button>
                </div>
              </>
            )}
          </div>
        </article>
      )
    }
    return (
      <article className={`message-row ${item.role}`}>
        {item.role === 'assistant' ? <div className="assistant-mark"><RinoLogo size={16} /></div> : null}
        <div className="message-content">
          {item.attachments?.length ? <MessageAttachments attachments={item.attachments} onOpenPath={props.onOpenPath} /> : null}
          {item.text ? (
            <div className="message-text">
              {item.role === 'assistant'
                ? <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={artifactMarkdownComponents}
                  >{item.text}</ReactMarkdown>
                : item.text}
              {props.showStreamCursor ? <span className="stream-cursor" /> : null}
            </div>
          ) : null}
        </div>
      </article>
    )
  }
  const tool = props.tools[item.toolId]
  if (!tool) return null
  const open = Boolean(props.expanded[tool.id])
  return (
    <div className={`tool-row tool-${tool.status}`}>
      <button type="button" className="tool-summary" onClick={() => props.onToggle(tool.id)}>
        <span className="tool-icon">{tool.status === 'success' ? <Check size={13} /> : tool.status === 'failed' ? <WarningCircle size={14} /> : <Wrench size={14} />}</span>
        <span className="tool-title">{tool.title}</span>
        {tool.kind ? <span className="tool-kind">{tool.kind}</span> : null}
        <CaretRight size={13} className={open ? 'rotated' : ''} />
      </button>
      {tool.paths?.length ? (
        <div className="tool-paths">
          {tool.paths.map(path => <ArtifactReference key={path} target={{ kind: 'file', value: path, label: pathBase(path) }} onPreview={target => props.onOpenPath(target.value)} />)}
        </div>
      ) : null}
      {open ? <pre className="tool-details">{tool.summary ? `${tool.summary}\n\n` : ''}{formatDetails(tool.details)}</pre> : null}
    </div>
  )
}

function Composer(props: {
  inputRef?: React.RefObject<HTMLElement | null>
  draft: string
  invocation: ComposerInvocation | null
  attachments: ComposerAttachment[]
  setDraft: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onSubmit: () => void
  onCancel: () => void
  onAddContext: () => void
  onAttach: () => void
  onPaste: (event: ReactClipboardEvent<HTMLElement>) => void
  onDrop: (event: ReactDragEvent<HTMLDivElement>) => void
  onRemoveAttachment: (id: string) => void
  onClearInvocation: () => void
  queuedPrompts: QueuedPrompt[]
  onEditQueued: (prompt: QueuedPrompt) => void
  onRemoveQueued: (queueId: string) => void
  onClearQueue: () => void
  canSend: boolean
  busy: boolean
  disabled: boolean
  models: ModelCatalogChoice[]
  settings: GrokSessionSettings
  onSettings: (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) => void
  slashOpen: boolean
  slashMatches: typeof GROK_SLASH_COMMANDS
  skillMatches: GrokSkillInfo[]
  onPickSlash: (command: (typeof GROK_SLASH_COMMANDS)[number]) => void
  onPickSkill: (skill: GrokSkillInfo) => void
}) {
  const [openMenu, setOpenMenu] = useState<'approval' | 'model' | null>(null)
  const [queueMenuOpen, setQueueMenuOpen] = useState(false)
  const [modelPanel, setModelPanel] = useState<'model' | 'effort'>('model')
  const toolbarRef = useRef<HTMLDivElement>(null)
  const queueMenuRef = useRef<HTMLDivElement>(null)
  const richEditorRef = useRef<HTMLSpanElement>(null)
  const approval = ACCESS_PROFILES.find(mode => mode.value === accessProfileValue(props.settings.permissionMode)) ?? ACCESS_PROFILES[0]
  const effort = EFFORTS.find(item => item.value === props.settings.reasoningEffort) ?? EFFORTS[0]
  const modelLabel = props.models.find(model => model.id === props.settings.model)?.label || props.settings.model || 'Runtime default'
  const availableModels = props.models

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!toolbarRef.current?.contains(event.target as Node)) setOpenMenu(null)
      if (!queueMenuRef.current?.contains(event.target as Node)) setQueueMenuOpen(false)
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null)
        setQueueMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  useEffect(() => {
    if (props.busy) setOpenMenu(null)
  }, [props.busy])

  useEffect(() => {
    const editor = richEditorRef.current
    if (!editor || !props.invocation || document.activeElement === editor) return
    const current = editor.innerText.replace(/\r/g, '')
    if (current !== props.draft) editor.textContent = props.draft
  }, [props.draft, props.invocation])

  const chooseModel = (model: string) => {
    props.onSettings({ model })
    setOpenMenu(null)
  }

  const chooseEffort = (reasoningEffort: GrokSessionSettings['reasoningEffort']) => {
    props.onSettings({ reasoningEffort })
    setOpenMenu(null)
  }

  const chooseApproval = (permissionMode: GrokPermissionMode) => {
    props.onSettings({ permissionMode, reconnect: true })
    setOpenMenu(null)
  }

  const firstQueued = props.queuedPrompts[0]
  const queueLabels = props.settings.language === 'zh-CN' || props.settings.language === 'zh-TW'
    ? { edit: '编辑消息', close: '关闭排队', remove: '删除排队消息', actions: '排队消息操作', queue: '排队发送' }
    : { edit: 'Edit message', close: 'Close queue', remove: 'Remove queued message', actions: 'Queued message actions', queue: 'Queue message' }

  return (
    <div className={`composer-stack ${props.queuedPrompts.length ? 'has-queue' : ''}`}>
      {firstQueued ? (
        <div className="queued-prompt-panel" aria-label={`${props.queuedPrompts.length} queued messages`}>
          <div className="queued-prompt-copy"><Stack size={15} /><strong>{props.queuedPrompts.length}</strong><span>{compactPreview(firstQueued.text || firstQueued.attachments.map(item => item.name).join(', '))}</span></div>
          <div className="queued-prompt-actions">
            <button type="button" onClick={() => props.onRemoveQueued(firstQueued.id)} title={queueLabels.remove} aria-label={queueLabels.remove}><Trash size={15} /></button>
            <div className="queued-prompt-menu-anchor" ref={queueMenuRef}>
              <button type="button" className={queueMenuOpen ? 'active' : ''} onClick={() => setQueueMenuOpen(value => !value)} title={queueLabels.actions} aria-label={queueLabels.actions} aria-expanded={queueMenuOpen}><DotsThree size={18} weight="bold" /></button>
              {queueMenuOpen ? (
                <div className="queued-prompt-menu" role="menu">
                  <button type="button" onClick={() => { setQueueMenuOpen(false); props.onEditQueued(firstQueued) }}><NotePencil size={16} />{queueLabels.edit}</button>
                  <button type="button" onClick={() => { setQueueMenuOpen(false); props.onClearQueue() }}><Stack size={16} />{queueLabels.close}</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <div className="composer" onDragOver={event => event.preventDefault()} onDrop={props.onDrop}>
      {props.slashOpen ? (
        <div className="slash-menu">
          <div className="slash-heading">{props.draft.startsWith('$') ? 'Skills' : 'Commands'}</div>
          {props.draft.startsWith('$') ? props.skillMatches.map(skill => (
            <button key={`${skill.source}-${skill.name}`} type="button" onClick={() => props.onPickSkill(skill)}>
              <code>${skill.name}</code><span>{skill.description || `Use ${skill.name}`}</span>
            </button>
          )) : props.slashMatches.map(command => (
            <button key={command.command} type="button" onClick={() => props.onPickSlash(command)}>
              <code>{command.command}</code><span>{command.description}</span>
            </button>
          ))}
          {props.draft.startsWith('$') && !/^\$[^\s]+\s/.test(props.draft) && !props.skillMatches.length ? <div className="slash-empty">No matching invocable skills</div> : null}
        </div>
      ) : null}
      {props.attachments.length ? (
        <div className="composer-attachments" aria-label="Attached files">
          {props.attachments.map(attachment => (
            <div key={attachment.id} className={`composer-attachment ${attachment.kind} ${attachment.previewUrl ? 'has-preview' : ''}`} title={attachment.path}>
              {attachment.previewUrl ? (
                <img src={attachment.previewUrl} alt="" />
              ) : (
                <span className="composer-file-icon"><File size={22} /></span>
              )}
              <span className="composer-attachment-copy">
                <strong>{attachment.name}</strong>
                <small>{attachment.kind === 'image' ? 'Image' : extensionFromName(attachment.name).toUpperCase() || 'File'}</small>
              </span>
              <button type="button" onClick={() => props.onRemoveAttachment(attachment.id)} aria-label={`Remove ${attachment.name}`}><X size={13} weight="bold" /></button>
            </div>
          ))}
        </div>
      ) : null}
      {props.invocation ? (
        <div
          className="composer-rich-input"
          onClick={event => {
            if (event.target === event.currentTarget) props.inputRef?.current?.focus()
          }}
        >
          <button type="button" className="composer-invocation" onClick={props.onClearInvocation} title={`Remove ${props.invocation.label}`}>
            <Cube size={15} weight="duotone" />
            <span>{props.invocation.label}</span>
          </button>{' '}
          <span
            ref={node => {
              richEditorRef.current = node
              if (props.inputRef) props.inputRef.current = node
            }}
            className="composer-rich-editor"
            role="textbox"
            aria-multiline="true"
            aria-label="Ask for follow-up changes"
            contentEditable={!props.disabled || props.busy}
            suppressContentEditableWarning
            data-placeholder={props.disabled ? 'Connect Rino to start a task' : 'Ask for follow-up changes'}
            onInput={event => props.setDraft(event.currentTarget.innerText.replace(/\r/g, ''))}
            onKeyDown={props.onKeyDown}
            onPaste={props.onPaste}
          />
        </div>
      ) : (
        <div className="composer-input-shell">
        <textarea
          ref={node => { if (props.inputRef) props.inputRef.current = node }}
          value={props.draft}
          onChange={event => props.setDraft(event.target.value)}
          onKeyDown={props.onKeyDown}
          onPaste={props.onPaste}
          rows={3}
          placeholder={props.disabled ? 'Connect Rino to start a task' : 'Ask for follow-up changes'}
          disabled={props.disabled && !props.busy}
        />
        </div>
      )}
      <div className="composer-toolbar" ref={toolbarRef}>
        <button type="button" className="composer-icon" onClick={props.onAddContext} title="Browse workspace context"><Plus size={18} /></button>
        <button type="button" className="composer-icon" onClick={props.onAttach} title="Attach files"><Paperclip size={17} /></button>
        <div className="composer-menu-anchor approval-menu-anchor">
          <button
            type="button"
            className={`composer-picker approval-trigger ${openMenu === 'approval' ? 'active' : ''} ${approval.value === 'bypassPermissions' ? 'full-access' : ''}`}
            disabled={props.busy}
            aria-expanded={openMenu === 'approval'}
            aria-haspopup="menu"
            aria-label={`Approval mode: ${approval.label}`}
            onClick={() => setOpenMenu(value => value === 'approval' ? null : 'approval')}
          >
            {approval.value === 'default' ? <Hand size={15} /> : approval.value === 'auto' ? <ShieldCheck size={15} /> : <WarningCircle size={15} />}
            <span>{approval.compact}</span>
            <CaretDown size={11} />
          </button>
          {openMenu === 'approval' ? (
            <div className="composer-popover approval-popover" role="menu" aria-label="Approval mode">
              <div className="approval-popover-heading">
                <span>How should Rino approve actions?</span>
                <small>Applies when the agent reconnects</small>
              </div>
              <div className="approval-option-list">
                {ACCESS_PROFILES.map(mode => {
                  const selected = approval.value === mode.value
                  const Icon = mode.value === 'default' ? Hand : mode.value === 'auto' ? ShieldCheck : WarningCircle
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={`approval-option ${selected ? 'selected' : ''} ${mode.value === 'bypassPermissions' ? 'danger-option' : ''}`}
                      onClick={() => chooseApproval(mode.value)}
                    >
                      <Icon size={21} />
                      <span><strong>{mode.label}</strong><small>{mode.description}</small></span>
                      {selected ? <Check size={17} weight="bold" /> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>
        <span className="toolbar-spacer" />
        <div className="composer-menu-anchor model-menu-anchor">
          <button
            type="button"
            className={`composer-picker model-trigger ${openMenu === 'model' ? 'active' : ''}`}
            disabled={props.busy}
            aria-expanded={openMenu === 'model'}
            aria-haspopup="menu"
            aria-label={`Model and reasoning: ${modelLabel}, ${effort.label}`}
            onClick={() => {
              setModelPanel('model')
              setOpenMenu(value => value === 'model' ? null : 'model')
            }}
          >
            <span className="model-trigger-name">{modelLabel}</span>
            <span className="model-trigger-effort">{effort.label}</span>
            <CaretDown size={12} />
          </button>
          {openMenu === 'model' ? (
            <div className="model-menu-stack">
              <div className="composer-popover model-root-menu" role="menu" aria-label="Model preferences">
                <button type="button" className={modelPanel === 'model' ? 'active' : ''} onMouseEnter={() => setModelPanel('model')} onFocus={() => setModelPanel('model')} onClick={() => setModelPanel('model')}>
                  <span>Model</span><small>{modelLabel}</small><CaretRight size={15} />
                </button>
                <button type="button" className={modelPanel === 'effort' ? 'active' : ''} onMouseEnter={() => setModelPanel('effort')} onFocus={() => setModelPanel('effort')} onClick={() => setModelPanel('effort')}>
                  <span>Reasoning</span><small>{effort.label}</small><CaretRight size={15} />
                </button>
                <div className="model-menu-static"><span>Speed</span><small>Standard</small></div>
                <div className="model-menu-divider" />
                <div className="model-menu-footnote">Changes apply to this task</div>
              </div>
              <div className="composer-popover model-submenu" role="menu" aria-label={modelPanel === 'model' ? 'Choose model' : 'Choose reasoning effort'}>
                <div className="model-submenu-heading">{modelPanel === 'model' ? 'Model' : 'Reasoning effort'}</div>
                {modelPanel === 'model' ? (
                  <>
                    <button type="button" className={!props.settings.model ? 'selected' : ''} onClick={() => chooseModel('')}>
                      <span><strong>Runtime default</strong><small>Use the model selected by the underlying runtime</small></span>
                      {!props.settings.model ? <Check size={17} weight="bold" /> : null}
                    </button>
                    {availableModels.map(model => (
                      <button key={model.id} type="button" className={props.settings.model === model.id ? 'selected' : ''} onClick={() => chooseModel(model.id)}>
                        <span><strong>{model.label}</strong><small>{props.settings.model === model.id ? 'Current task model' : model.detail || model.id}</small></span>
                        {props.settings.model === model.id ? <Check size={17} weight="bold" /> : null}
                      </button>
                    ))}
                  </>
                ) : EFFORTS.map(option => (
                  <button key={option.value || 'default'} type="button" className={props.settings.reasoningEffort === option.value ? 'selected' : ''} onClick={() => chooseEffort(option.value)}>
                    <span><strong>{option.label}</strong>{option.value === 'xhigh' ? <small>Higher token use and latency</small> : null}</span>
                    {props.settings.reasoningEffort === option.value ? <Check size={17} weight="bold" /> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
        {props.busy ? (
          <>
            {props.canSend ? <button type="button" className="send-button queue-send-button" onClick={props.onSubmit} title={queueLabels.queue}><ArrowUp size={17} weight="bold" /></button> : null}
            <button type="button" className="send-button stop-button" onClick={props.onCancel} title="Stop"><Stop size={14} weight="fill" /></button>
          </>
        ) : (
          <button type="button" className="send-button" disabled={!props.canSend} onClick={props.onSubmit} title="Send"><ArrowUp size={18} weight="bold" /></button>
        )}
      </div>
    </div>
    </div>
  )
}

function stripTerminalControlCodes(value: string): string {
  return value
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
}

function terminalField(details: unknown, names: string[]): string | undefined {
  if (!details || typeof details !== 'object') return undefined
  const record = details as Record<string, unknown>
  for (const name of names) {
    const value = record[name]
    if (typeof value === 'string' && value.trim()) return stripTerminalControlCodes(value)
  }
  for (const nestedName of ['input', 'result', 'output']) {
    const nested = record[nestedName]
    if (nested && typeof nested === 'object') {
      const value = terminalField(nested, names)
      if (value) return value
    }
  }
  return undefined
}

function terminalEntries(snap: UiSnapshot): Array<{ id: string; command: string; output?: string }> {
  return Object.values(snap.tools)
    .filter(tool => /command|shell|terminal|powershell|bash|exec/i.test(`${tool.type} ${tool.kind ?? ''} ${tool.title}`))
    .map(tool => ({
      id: tool.id,
      command: terminalField(tool.details, ['command', 'cmd', 'script']) || stripTerminalControlCodes(tool.title),
      output: terminalField(tool.details, ['stdout', 'text', 'content', 'message']),
    }))
}

function TerminalTranscript(props: { snap: UiSnapshot; compact?: boolean }) {
  const outputRef = useRef<HTMLDivElement>(null)
  const entries = terminalEntries(props.snap)
  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight
  }, [entries.length])
  return (
    <div className={`terminal-output ${props.compact ? 'compact' : ''}`} ref={outputRef}>
      <div className="terminal-banner"><strong>Windows PowerShell</strong><span>Copyright (C) Microsoft Corporation. All rights reserved.</span></div>
      {entries.map(entry => <div className="terminal-command" key={entry.id}><div className="terminal-prompt command-prompt"><span>PS</span><strong>{props.snap.workspacePath || '.'}</strong><b>&gt;</b><code>{entry.command}</code></div>{entry.output ? <pre>{entry.output}</pre> : null}</div>)}
      <div className="terminal-prompt"><span>PS</span><strong>{props.snap.workspacePath || '.'}</strong><b>&gt;</b><i /></div>
    </div>
  )
}

function TerminalPanel(props: { snap: UiSnapshot; onClose: () => void }) {
  return (
    <section className="terminal-panel" aria-label="Terminal">
      <header className="terminal-header">
        <div className="terminal-tab"><TerminalWindow size={15} /><span>PowerShell</span><code>{props.snap.workspacePath}</code></div>
        <button type="button" className="icon-button" onClick={props.onClose} title="Close terminal"><X size={16} /></button>
      </header>
      <TerminalTranscript snap={props.snap} />
    </section>
  )
}


function resolveCreatorSkillName(skills: GrokSkillInfo[] | undefined, kind: 'plugin' | 'skill'): string | undefined {
  const names = (skills ?? []).map(skill => skill.name)
  const preferred = kind === 'plugin'
    ? ['plugin-creator', 'create-plugin', 'plugin_creator']
    : ['create-skill', 'skill-creator', 'create_skill']
  for (const want of preferred) {
    const hit = names.find(name => name.toLowerCase() === want)
    if (hit) return hit
  }
  // fuzzy contains
  const fuzzy = names.find(name => {
    const lower = name.toLowerCase()
    return kind === 'plugin'
      ? lower.includes('plugin') && lower.includes('creat')
      : lower.includes('skill') && lower.includes('creat')
  })
  return fuzzy
}

function buildCreatorPrompt(kind: 'plugin' | 'skill', skills?: GrokSkillInfo[]): { draft: string; skillName?: string } {
  const skillName = resolveCreatorSkillName(skills, kind)
  if (kind === 'plugin') {
    if (skillName) {
      return {
        skillName,
        draft: 'Help me create a new Grok plugin for this workspace. Ask what it should do, then scaffold a proper plugin package (plugin.json + skills/commands/hooks/MCP as needed), install it with the official Grok plugin flow, and verify it shows up in the marketplace.',
      }
    }
    return {
      draft: 'Help me create a new Grok plugin for this workspace. Ask what it should do, then scaffold a plugin under ~/.grok/plugins with plugin.json and a starter skill, install it with `grok plugin install <path> --trust`, and verify it appears in `grok plugin list`.',
    }
  }

  if (skillName) {
      return {
        skillName,
        draft: 'Help me create a new Grok skill for this workspace. Ask for the skill goal, then write a complete SKILL.md (YAML name/description + instructions), save it where Grok will discover it, and verify it appears in the skills list.',
    }
  }
  return {
    draft: 'Help me create a new Grok skill for this workspace. Ask for the skill goal, then write a complete SKILL.md with YAML frontmatter (name/description) and clear instructions, save it under ~/.grok/skills/<name>/SKILL.md, and verify it is discoverable.',
  }
}


type MarketplaceBrand = 'atlassian' | 'box' | 'chrome' | 'cloudflare' | 'figma' | 'github' | 'gmail' | 'google-calendar' | 'google-drive' | 'notion' | 'openai' | 'sentry' | 'slack' | 'vercel'

type MarketplaceIconSpec = {
  tone: string
  mark: 'docs' | 'pdf' | 'sheet' | 'slides' | 'sites' | 'chrome' | 'template' | 'image' | 'github' | 'browser' | 'data' | 'code' | 'mcp' | 'skill' | 'plugin' | 'terminal' | 'design' | 'chat' | 'files' | 'cube' | 'computer' | 'outlook' | 'teams' | 'check' | 'search' | 'database' | 'cloud' | 'shield'
  brand?: MarketplaceBrand
}

const MARKETPLACE_BRANDS: Record<MarketplaceBrand, { icon: SimpleIconType; color: string }> = {
  atlassian: { icon: SiAtlassian, color: SiAtlassianHex },
  box: { icon: SiBox, color: SiBoxHex },
  chrome: { icon: SiGooglechrome, color: SiGooglechromeHex },
  cloudflare: { icon: SiCloudflare, color: SiCloudflareHex },
  figma: { icon: SiFigma, color: SiFigmaHex },
  github: { icon: SiGithub, color: '#181717' },
  gmail: { icon: SiGmail, color: SiGmailHex },
  'google-calendar': { icon: SiGooglecalendar, color: SiGooglecalendarHex },
  'google-drive': { icon: SiGoogledrive, color: SiGoogledriveHex },
  notion: { icon: SiNotion, color: '#111111' },
  openai: { icon: SiOpenai, color: SiOpenaiHex },
  sentry: { icon: SiSentry, color: SiSentryHex },
  slack: { icon: SiSlack, color: SiSlackHex },
  vercel: { icon: SiVercel, color: '#000000' },
}

function marketplaceIconSpec(kind: MarketplaceTab, name: string, detail?: string): MarketplaceIconSpec {
  const key = `${name} ${detail ?? ''}`.toLowerCase()
  const nameKey = name.toLowerCase()

  if (/(create[-_\s]?skill|skill[-_\s]?creator)/.test(nameKey)) return { tone: 'template', mark: 'template' }
  if (/(code[-_\s]?review)/.test(nameKey)) return { tone: 'code', mark: 'code' }
  if (/(check[-_\s]?work)/.test(nameKey)) return { tone: 'code', mark: 'check' }

  if (/(atlassian|rovo|jira)/.test(key)) return { tone: 'brand', mark: 'plugin', brand: 'atlassian' }
  if (/(^|\s)box($|\s)/.test(key)) return { tone: 'brand', mark: 'files', brand: 'box' }
  if (/(cloudflare)/.test(key)) return { tone: 'brand', mark: 'sites', brand: 'cloudflare' }
  if (/(figma)/.test(key)) return { tone: 'brand', mark: 'design', brand: 'figma' }
  if (/(github)/.test(key)) return { tone: 'brand', mark: 'github', brand: 'github' }
  if (/(gmail)/.test(key)) return { tone: 'brand', mark: 'chat', brand: 'gmail' }
  if (/(google calendar)/.test(key)) return { tone: 'brand', mark: 'plugin', brand: 'google-calendar' }
  if (/(google drive)/.test(key)) return { tone: 'brand', mark: 'files', brand: 'google-drive' }
  if (/(notion)/.test(key)) return { tone: 'brand', mark: 'docs', brand: 'notion' }
  if (/(imagegen|image generation)/.test(key)) return { tone: 'brand', mark: 'image', brand: 'openai' }
  if (/(openai|chatgpt)/.test(key)) return { tone: 'brand', mark: 'skill', brand: 'openai' }
  if (/(sentry)/.test(key)) return { tone: 'brand', mark: 'plugin', brand: 'sentry' }
  if (/(slack)/.test(key)) return { tone: 'brand', mark: 'chat', brand: 'slack' }
  if (/(vercel)/.test(key)) return { tone: 'brand', mark: 'sites', brand: 'vercel' }
  if (/(chrome)/.test(key)) return { tone: 'brand', mark: 'chrome', brand: 'chrome' }

  if (/(pdf)/.test(key)) return { tone: 'pdf', mark: 'pdf' }
  if (/(sheet|excel|spreadsheet|csv|表格)/.test(key)) return { tone: 'sheet', mark: 'sheet' }
  if (/(ppt|slide|presentation|deck|演示)/.test(key)) return { tone: 'slides', mark: 'slides' }
  if (/(doc|word|document|docs|文档)/.test(key)) return { tone: 'docs', mark: 'docs' }
  if (/(outlook)/.test(key)) return { tone: 'docs', mark: 'outlook' }
  if (/(microsoft teams|teams)/.test(key)) return { tone: 'chat', mark: 'teams' }
  if (/(search|research|exa|crawl)/.test(key)) return { tone: 'browser', mark: 'search' }
  if (/(database|postgres|mysql|sqlite|mongodb|redis)/.test(key)) return { tone: 'data', mark: 'database' }
  if (/(cloud|storage|serverless)/.test(key)) return { tone: 'sites', mark: 'cloud' }
  if (/(security|secure|auth|permission|guard)/.test(key)) return { tone: 'mcp', mark: 'shield' }
  if (/(check|validate|audit|quality|qa)/.test(key)) return { tone: 'code', mark: 'check' }
  if (/(site|web|deploy)/.test(key)) return { tone: 'sites', mark: 'sites' }
  if (/(template|creator)/.test(key)) return { tone: 'template', mark: 'template' }
  if (/(image|img|vision|draw|sprite)/.test(key)) return { tone: 'image', mark: 'image' }
  if (/(git)/.test(key)) return { tone: 'github', mark: 'github' }
  if (/(playwright|browser|web)/.test(key)) return { tone: 'browser', mark: 'browser' }
  if (/(data|analytics|chart|metric|sql|db)/.test(key)) return { tone: 'data', mark: 'data' }
  if (/(design)/.test(key)) return { tone: 'design', mark: 'design' }
  if (/(chat|message|lark|feishu)/.test(key)) return { tone: 'chat', mark: 'chat' }
  if (/(terminal|shell)/.test(key)) return { tone: 'terminal', mark: 'terminal' }
  if (/(file|fs|filesystem|drive)/.test(key)) return { tone: 'files', mark: 'files' }
  if (/(computer|desktop|window|cua)/.test(key)) return { tone: 'computer', mark: 'computer' }
  if (/(code|implement|review)/.test(key)) return { tone: 'code', mark: 'code' }
  if (/(pet|hatch|cube|thesis)/.test(key)) return { tone: 'cube', mark: 'cube' }

  if (kind === 'skills') return { tone: 'skill', mark: 'skill' }
  if (kind === 'mcp') return { tone: 'mcp', mark: 'mcp' }
  return { tone: 'plugin', mark: 'plugin' }
}

function MarketplaceGlyph(props: { kind: MarketplaceTab; name: string; detail?: string; size?: 'sm' | 'md' }) {
  const spec = marketplaceIconSpec(props.kind, props.name, props.detail)
  const brand = spec.brand ? MARKETPLACE_BRANDS[spec.brand] : undefined
  return (
    <div
      className={`marketplace-glyph tone-${spec.tone} size-${props.size ?? 'md'}${spec.brand ? ` is-brand brand-${spec.brand}` : ''}`}
      style={brand ? ({ '--glyph-brand': brand.color } as CSSProperties) : undefined}
      aria-hidden
    >
      {spec.brand ? <MarketplaceBrandMark brand={spec.brand} /> : <MarketplaceLibraryMark mark={spec.mark} />}
    </div>
  )
}

function MarketplaceBrandMark(props: { brand: MarketplaceBrand }) {
  const Icon = MARKETPLACE_BRANDS[props.brand].icon
  return <Icon size={27} color="currentColor" aria-hidden />
}

function MarketplaceLibraryMark(props: { mark: MarketplaceIconSpec['mark'] }) {
  const iconProps = { size: 28, weight: 'duotone' as const }
  switch (props.mark) {
    case 'docs': return <FileText {...iconProps} />
    case 'pdf': return <FilePdf {...iconProps} />
    case 'sheet': return <MicrosoftExcelLogo {...iconProps} weight="fill" />
    case 'slides': return <MicrosoftPowerpointLogo {...iconProps} weight="fill" />
    case 'sites': return <Stack {...iconProps} />
    case 'chrome': return <GoogleChromeLogo {...iconProps} weight="fill" />
    case 'template': return <MagicWand {...iconProps} />
    case 'image': return <Image {...iconProps} />
    case 'github': return <GithubLogo {...iconProps} weight="fill" />
    case 'browser': return <Browser {...iconProps} />
    case 'data': return <ChartBar {...iconProps} />
    case 'code': return <Code {...iconProps} />
    case 'mcp': return <PlugsConnected {...iconProps} />
    case 'skill': return <Brain {...iconProps} />
    case 'plugin': return <PuzzlePiece {...iconProps} />
    case 'terminal': return <TerminalWindow {...iconProps} />
    case 'design': return <Palette {...iconProps} />
    case 'chat': return <ChatCircleDots {...iconProps} />
    case 'files': return <FolderOpen {...iconProps} />
    case 'cube': return <Cube {...iconProps} />
    case 'computer': return <Monitor {...iconProps} />
    case 'outlook': return <MicrosoftOutlookLogo {...iconProps} weight="fill" />
    case 'teams': return <MicrosoftTeamsLogo {...iconProps} weight="fill" />
    case 'check': return <CheckCircle {...iconProps} />
    case 'search': return <MagnifyingGlass {...iconProps} />
    case 'database': return <Database {...iconProps} />
    case 'cloud': return <Cloud {...iconProps} />
    case 'shield': return <ShieldCheck {...iconProps} />
  }

}

function MarketplaceSurface(props: {
  snap: UiSnapshot
  initialTab?: MarketplaceTab
  onRefresh: () => void
  onOpenPath: (path: string) => void
  onOpenGrokHome: () => void
  onUseSkill: (name: string) => void
  onStartCreator: (kind: 'plugin' | 'skill') => void
  onNotify: (message: string) => void
}) {
  const [tab, setTab] = useState<MarketplaceTab>(props.initialTab ?? 'plugins')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'all' | 'public' | 'personal' | 'system'>('all')
  const [installedExpanded, setInstalledExpanded] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)

  useEffect(() => {
    if (props.initialTab) setTab(props.initialTab)
  }, [props.initialTab])

  useEffect(() => {
    setQuery('')
    setScope('all')
    setInstalledExpanded(false)
    if (tab !== 'skills') setUploadOpen(false)
  }, [tab])

  const tabs: Array<{ id: MarketplaceTab; label: string }> = [
    { id: 'plugins', label: 'Plugins' },
    { id: 'skills', label: 'Skills' },
    { id: 'mcp', label: 'MCP' },
  ]

  const copy = tab === 'plugins'
    ? {
        title: 'Plugins',
        subtitle: 'Work with Grok inside the tools you already use.',
        search: 'Search plugins',
        empty: 'No plugins discovered',
        featured: 'Featured',
      }
    : tab === 'skills'
      ? {
          title: 'Skills',
          subtitle: 'Extend Grok with task-specific skills for this workspace.',
          search: 'Search skills',
          empty: 'No skills discovered',
          featured: 'Installed',
        }
      : {
          title: 'MCP',
          subtitle: 'Servers that give Grok tools and context through MCP.',
          search: 'Search MCP servers',
          empty: 'No MCP servers discovered',
          featured: 'Connected',
        }

  const normalizedQuery = query.trim().toLowerCase()

  const allPlugins = props.snap.plugins ?? []
  const installedPlugins = useMemo(
    () => allPlugins.filter(item => (item.status ?? 'installed') !== 'available'),
    [allPlugins],
  )
  const availablePlugins = useMemo(
    () => allPlugins.filter(item => item.status === 'available'),
    [allPlugins],
  )

  const plugins = useMemo(() => {
    const source = scope === 'personal' ? installedPlugins : scope === 'public' ? availablePlugins : allPlugins
    return source.filter(item => (
      !normalizedQuery
      || `${item.name} ${item.detail ?? ''} ${item.description ?? ''} ${item.marketplace ?? ''}`.toLowerCase().includes(normalizedQuery)
    ))
  }, [allPlugins, availablePlugins, installedPlugins, normalizedQuery, scope])

  const skills = useMemo(() => (props.snap.skills ?? []).filter(skill => {
    const source = skill.source || 'unknown'
    const matchesScope = scope === 'all'
      || (scope === 'personal' && (source === 'user' || source === 'project' || source === 'plugin'))
      || (scope === 'system' && (source === 'bundled' || source === 'system'))
      || (scope === 'public' && source !== 'user')
    return matchesScope && (!normalizedQuery || `${skill.name} ${skill.description ?? ''} ${source}`.toLowerCase().includes(normalizedQuery))
  }), [normalizedQuery, props.snap.skills, scope])

  const mcpServers = useMemo(() => (props.snap.mcpServers ?? []).filter(item => (
    !normalizedQuery || `${item.name} ${item.detail ?? ''}`.toLowerCase().includes(normalizedQuery)
  )), [normalizedQuery, props.snap.mcpServers])

  const catalog = tab === 'plugins'
    ? (scope === 'all' && !normalizedQuery ? availablePlugins.filter(item => !normalizedQuery || true) : plugins)
    : tab === 'skills' ? skills : mcpServers
  const installedStrip = tab === 'plugins'
    ? installedPlugins
    : tab === 'skills'
      ? (props.snap.skills ?? [])
      : (props.snap.mcpServers ?? [])
  const visibleInstalled = installedExpanded ? installedStrip : installedStrip.slice(0, 12)
  const hiddenInstalled = Math.max(0, installedStrip.length - visibleInstalled.length)

  const scopeOptions = tab === 'mcp'
    ? [{ id: 'all' as const, label: 'All' }]
    : tab === 'skills' ? [
        { id: 'all' as const, label: 'All' },
        { id: 'personal' as const, label: 'Personal' },
        { id: 'system' as const, label: 'System' },
      ]
    : [
        { id: 'all' as const, label: 'All' },
        { id: 'public' as const, label: 'Public' },
        { id: 'personal' as const, label: 'Personal' },
      ]

  const [pluginBusy, setPluginBusy] = useState<string | null>(null)

  const installPluginByName = async (name: string) => {
    setPluginBusy(name)
    try {
      const result = await gw.installPlugin({ source: name, trust: true }) as { ok?: boolean; error?: string }
      if (!result?.ok) {
        props.onNotify(result?.error || `Could not install ${name}`)
        return
      }
      props.onNotify(`Installed plugin: ${name}`)
      props.onRefresh()
    } catch (error) {
      props.onNotify(error instanceof Error ? error.message : String(error))
    } finally {
      setPluginBusy(null)
    }
  }

  const renderCatalogItem = (
    kind: MarketplaceTab,
    item: {
      name: string
      detail?: string
      description?: string
      path?: string
      source?: string
      userInvocable?: boolean
      status?: string
      marketplace?: string
    },
    key: string,
  ) => {
    const description = item.description || item.detail || (
      kind === 'plugins'
        ? (item.status === 'available' ? 'Available from the plugin marketplace.' : 'Installed through the runtime.')
        : kind === 'skills'
          ? 'Available to Grok in this workspace.'
          : 'Available through the local runtime.'
    )
    const pluginAvailable = kind === 'plugins' && item.status === 'available'
    return (
      <article className="marketplace-item" key={key}>
        <MarketplaceGlyph kind={kind} name={item.name} detail={description} />
        <div className="marketplace-item-copy">
          <strong>{item.name}</strong>
          <p>{description}</p>
          {kind === 'plugins' && item.marketplace ? <small className="marketplace-item-meta">{item.marketplace}</small> : null}
        </div>
        <div className="marketplace-item-actions">
          {kind === 'skills' && item.path ? (
            <button type="button" className="card-more" onClick={() => props.onOpenPath(item.path!)} title="Open skill">
              <DotsThree size={18} weight="bold" />
            </button>
          ) : null}
          {pluginAvailable ? (
            <button
              type="button"
              className="marketplace-install"
              disabled={pluginBusy === item.name}
              onClick={() => void installPluginByName(item.name)}
            >
              {pluginBusy === item.name ? 'Installing...' : 'Install'}
            </button>
          ) : kind === 'skills' && item.userInvocable !== false ? (
            <button type="button" className="marketplace-install" onClick={() => props.onUseSkill(item.name)}>Use</button>
          ) : (
            <span className="marketplace-check" title={kind === 'skills' ? 'Automatic' : kind === 'plugins' ? 'Installed' : 'Connected'}>
              <Check size={15} weight="bold" />
            </span>
          )}
        </div>
      </article>
    )
  }

  return (
    <main className="feature-surface marketplace-surface">
      {manageOpen ? (
        <>
          <header className="marketplace-chrome manage-chrome">
            <div className="marketplace-chrome-left" />
            <div className="marketplace-chrome-right">
              <button type="button" className="icon-button" onClick={props.onRefresh} title="Refresh">
                <ArrowClockwise size={17} />
              </button>
              <button type="button" className="icon-button" onClick={props.onOpenGrokHome} title="Open Grok home">
                <GearSix size={17} />
              </button>
            </div>
          </header>
          <div className="feature-scroll marketplace-scroll">
            <div className="marketplace-page manage-page-wrap">
              <MarketplaceManagePage
                initialTab={tab}
                snap={props.snap}
                onBack={() => setManageOpen(false)}
                onRefresh={props.onRefresh}
                onOpenPath={props.onOpenPath}
                onOpenGrokHome={props.onOpenGrokHome}
                onUploadSkill={() => {
                  setTab('skills')
                  setUploadOpen(true)
                }}
                onUseSkill={name => {
                  setManageOpen(false)
                  props.onUseSkill(name)
                }}
                onCreatePlugin={() => props.onStartCreator('plugin')}
                onCreateSkill={() => props.onStartCreator('skill')}
                onNotify={props.onNotify}
              />
            </div>
          </div>
        </>
      ) : (
        <>

      <header className="marketplace-chrome">
        <div className="marketplace-chrome-left">
          <div className="marketplace-segmented" role="tablist" aria-label="Marketplace">
            {tabs.map(item => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={tab === item.id ? 'active' : ''}
                onClick={() => {
                  setTab(item.id)
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="marketplace-chrome-right">
          <button type="button" className="icon-button" onClick={props.onRefresh} title="Refresh">
            <ArrowClockwise size={17} />
          </button>
          <button type="button" className="icon-button" onClick={() => setManageOpen(true)} title="Manage marketplace">
            <GearSix size={17} />
          </button>
          {tab === 'skills' ? (
            <>
              <button type="button" className="secondary-button compact" onClick={() => setUploadOpen(true)} title="Upload an existing skill package">
                <UploadSimple size={14} />
                Upload
              </button>
              <button type="button" className="marketplace-create" onClick={() => props.onStartCreator('skill')} title="Create a skill with Grok in chat">
                <Plus size={14} weight="bold" />
                Create
              </button>
            </>
          ) : tab === 'plugins' ? (
            <button type="button" className="marketplace-create" onClick={() => props.onStartCreator('plugin')} title="Create a plugin with Grok in chat">
              <Plus size={14} weight="bold" />
              Create
            </button>
          ) : (
            <button type="button" className="marketplace-create" onClick={() => setManageOpen(true)} title="Manage installed items">
              <Plus size={14} weight="bold" />
              Manage
            </button>
          )}
        </div>
      </header>

      <div className="feature-scroll marketplace-scroll">
        <div className="marketplace-page">
          <section className="marketplace-heading">
            <label className="marketplace-searchbar">
              <MagnifyingGlass size={16} />
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder={copy.search} />
              {query ? <button type="button" onClick={() => setQuery('')} title="Clear search"><X size={14} /></button> : null}
            </label>
          </section>

          <section className="marketplace-installed-block">
            <div className="marketplace-section-head">
              <h2>{tab === 'mcp' ? 'Connected' : 'Installed'}</h2>
              <button type="button" className="icon-button subtle" onClick={() => setManageOpen(true)} title="Manage installed items">
                <GearSix size={15} />
              </button>
            </div>

            {installedStrip.length ? (
              <div className="marketplace-installed-row">
                {visibleInstalled.map((item, index) => (
                  <div className="marketplace-installed-chip" key={`${tab}-installed-${item.name}-${index}`} title={item.name}>
                    <MarketplaceGlyph
                      kind={tab}
                      name={item.name}
                      detail={'description' in item
                        ? item.description
                        : 'detail' in item
                          ? item.detail
                          : undefined}
                      size="sm"
                    />
                  </div>
                ))}
                {hiddenInstalled > 0 && !installedExpanded ? (
                  <button type="button" className="marketplace-more-chip" onClick={() => setInstalledExpanded(true)}>
                    +{hiddenInstalled}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="marketplace-empty-inline">Nothing discovered for this workspace yet</div>
            )}
          </section>

          <section className="marketplace-scope-row" aria-label="Catalog filters">
            <div className="marketplace-scope-pills">
              {scopeOptions.map(option => (
                <button
                  key={option.id}
                  type="button"
                  className={scope === option.id ? 'active' : ''}
                  onClick={() => setScope(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`marketplace-filter-button ${scope !== 'all' || query ? 'active' : ''}`}
              title="Reset catalog filters"
              aria-label="Reset catalog filters"
              onClick={() => {
                setScope('all')
                setQuery('')
              }}
            >
              <SlidersHorizontal size={17} />
            </button>
          </section>

          <section className="marketplace-catalog-block">
            <div className="marketplace-section-head">
              <h2>{normalizedQuery ? 'Search results' : copy.featured}</h2>
            </div>
            <div className="marketplace-grid">
              {catalog.map((item, index) => renderCatalogItem(tab, item, `${tab}-${item.name}-${index}`))}
            </div>

            {!catalog.length ? (
              <PanelEmpty
                icon={tab === 'skills' ? <Brain size={24} /> : tab === 'plugins' ? <PuzzlePiece size={24} /> : <PlugsConnected size={24} />}
                text={normalizedQuery ? 'No matching results' : copy.empty}
              />
            ) : null}
          </section>
        </div>
      </div>

      {uploadOpen ? (
        <SkillUploadModal
          onClose={() => setUploadOpen(false)}
          onNotify={props.onNotify}
          onInstalled={() => {
            setUploadOpen(false)
            props.onRefresh()
          }}
        />
      ) : null}

        </>
      )}
    </main>
  )
}



function MarketplaceManagePage(props: {
  initialTab: MarketplaceTab
  snap: UiSnapshot
  onBack: () => void
  onRefresh: () => void
  onOpenPath: (path: string) => void
  onOpenGrokHome: () => void
  onUploadSkill: () => void
  onUseSkill: (name: string) => void
  onCreatePlugin: () => void
  onCreateSkill?: () => void
  onNotify: (message: string) => void
}) {
  const [tab, setTab] = useState<'plugins' | 'skills' | 'mcp' | 'apps'>(
    props.initialTab === 'mcp' ? 'mcp' : props.initialTab === 'skills' ? 'skills' : 'plugins',
  )
  const [filter, setFilter] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const query = filter.trim().toLowerCase()

  useEffect(() => {
    setTab(props.initialTab === 'mcp' ? 'mcp' : props.initialTab === 'skills' ? 'skills' : 'plugins')
  }, [props.initialTab])

  const allPlugins = props.snap.plugins ?? []
  const installedPlugins = useMemo(
    () => allPlugins.filter(item => (item.status ?? 'installed') !== 'available'),
    [allPlugins],
  )
  const availablePlugins = useMemo(
    () => allPlugins.filter(item => item.status === 'available'),
    [allPlugins],
  )
  const skills = props.snap.skills ?? []
  const mcpServers = props.snap.mcpServers ?? []

  // Codex-like category chips: Plugins / Apps(available) / MCP / Skills
  const tabs: Array<{ id: 'plugins' | 'apps' | 'mcp' | 'skills'; label: string; count: number }> = [
    { id: 'plugins', label: 'Plugins', count: installedPlugins.length || allPlugins.length },
    { id: 'apps', label: 'Apps', count: availablePlugins.length },
    { id: 'mcp', label: 'MCP', count: mcpServers.length },
    { id: 'skills', label: 'Skills', count: skills.length },
  ]

  const title = tab === 'plugins' ? 'Plugins' : tab === 'apps' ? 'Apps' : tab === 'mcp' ? 'MCP' : 'Skills'
  const subtitle = 'Manage plugins, skills, and MCP'
  const searchPlaceholder = tab === 'plugins' || tab === 'apps'
    ? 'Search plugins'
    : tab === 'skills'
      ? 'Search skills'
      : 'Search MCP servers'

  const items = useMemo(() => {
    if (tab === 'plugins' || tab === 'apps') {
      const source = tab === 'apps' ? availablePlugins : (installedPlugins.length ? installedPlugins : allPlugins)
      return source
        .filter(item => !query || `${item.name} ${item.detail ?? ''} ${item.description ?? ''}`.toLowerCase().includes(query))
        .map(item => ({
          key: `${tab}-${item.name}`,
          kind: 'plugins' as const,
          name: item.name,
          description: item.description || item.detail || (tab === 'apps' ? 'Available from marketplace' : 'Installed plugin'),
          enabled: item.status !== 'disabled' && item.status !== 'available',
          canToggle: item.status !== 'available',
          path: item.path,
          available: item.status === 'available',
        }))
    }
    if (tab === 'skills') {
      return skills
        .filter(item => !query || `${item.name} ${item.description ?? ''} ${item.source}`.toLowerCase().includes(query))
        .map(item => ({
          key: `skill-${item.source}-${item.name}`,
          kind: 'skills' as const,
          name: item.name,
          description: item.description || 'Available to Grok in this workspace.',
          enabled: true,
          canToggle: false,
          path: item.path,
          userInvocable: item.userInvocable,
        }))
    }
    return mcpServers
      .filter(item => !query || `${item.name} ${item.detail ?? ''}`.toLowerCase().includes(query))
      .map(item => ({
        key: `mcp-${item.name}`,
        kind: 'mcp' as const,
        name: item.name,
        description: item.detail || 'Connected MCP server',
        enabled: true,
        canToggle: false,
      }))
  }, [allPlugins, availablePlugins, installedPlugins, mcpServers, query, skills, tab])

  const togglePlugin = async (name: string, enabled: boolean) => {
    setBusyKey(`plugin-${name}`)
    try {
      const result = enabled
        ? await gw.enablePlugin(name) as { ok?: boolean; error?: string }
        : await gw.disablePlugin(name) as { ok?: boolean; error?: string }
      if (!result?.ok) {
        props.onNotify(result?.error || `Could not ${enabled ? 'enable' : 'disable'} ${name}`)
        return
      }
      props.onNotify(`${enabled ? 'Enabled' : 'Disabled'} plugin: ${name}`)
      props.onRefresh()
    } catch (error) {
      props.onNotify(error instanceof Error ? error.message : String(error))
    } finally {
      setBusyKey(null)
    }
  }

  const installPlugin = async (name: string) => {
    setBusyKey(`install-${name}`)
    try {
      const result = await gw.installPlugin({ source: name, trust: true }) as { ok?: boolean; error?: string }
      if (!result?.ok) {
        props.onNotify(result?.error || `Could not install ${name}`)
        return
      }
      props.onNotify(`Installed plugin: ${name}`)
      props.onRefresh()
      setTab('plugins')
    } catch (error) {
      props.onNotify(error instanceof Error ? error.message : String(error))
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="marketplace-manage-page codex-manage">
      <button type="button" className="marketplace-back" onClick={props.onBack}>
        <ArrowLeft size={15} />
        Back
      </button>

      <header className="marketplace-manage-hero">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </header>

      <div className="marketplace-manage-bar">
        <div className="marketplace-manage-tabs codex-chips" role="tablist" aria-label="Manage categories">
          {tabs.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'active' : ''}
              onClick={() => setTab(item.id)}
            >
              <span>{item.label}</span>
              <em>{item.count}</em>
            </button>
          ))}
        </div>
        <label className="marketplace-searchbar manage-search codex-search">
          <MagnifyingGlass size={15} />
          <input value={filter} onChange={event => setFilter(event.target.value)} placeholder={searchPlaceholder} />
          {filter ? <button type="button" onClick={() => setFilter('')} title="Clear search"><X size={13} /></button> : null}
        </label>
      </div>

      <section className="marketplace-manage-list-clean">
        {items.length ? items.map(item => (
          <article className="marketplace-manage-row-clean" key={item.key}>
            <MarketplaceGlyph kind={item.kind} name={item.name} detail={item.description} />
            <div className="marketplace-manage-item-copy">
              <strong>{item.name}</strong>
              <p>{item.description}</p>
            </div>
            <div className="marketplace-manage-item-actions">
              {'available' in item && item.available ? (
                <button
                  type="button"
                  className="marketplace-install"
                  disabled={busyKey === `install-${item.name}`}
                  onClick={() => void installPlugin(item.name)}
                >
                  {busyKey === `install-${item.name}` ? 'Installing...' : 'Install'}
                </button>
              ) : (
                <button
                  type="button"
                  className={`manage-switch ${item.enabled ? 'on' : ''}${item.canToggle ? '' : ' is-static'}`}
                  role="switch"
                  aria-checked={item.enabled}
                  disabled={!item.canToggle || busyKey === `plugin-${item.name}`}
                  title={item.canToggle ? (item.enabled ? 'Disable' : 'Enable') : 'Active'}
                  onClick={() => {
                    if (!item.canToggle) return
                    void togglePlugin(item.name, !item.enabled)
                  }}
                >
                  <span />
                </button>
              )}
            </div>
          </article>
        )) : (
          <div className="marketplace-manage-empty-page">
            {query ? 'No matching items' : `No ${title.toLowerCase()} yet`}
          </div>
        )}
      </section>
    </div>
  )
}

function SkillUploadModal(props: {
  onClose: () => void
  onNotify: (message: string) => void
  onInstalled: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<globalThis.File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>()

  const acceptFile = (next?: globalThis.File | null) => {
    if (!next) return
    const name = next.name.toLowerCase()
    if (!(name.endsWith('.zip') || name.endsWith('.skill'))) {
      setError('Only .zip or .skill packages are supported')
      setFile(null)
      return
    }
    if (next.size > 40 * 1024 * 1024) {
      setError('Skill package exceeds the 40 MB limit')
      setFile(null)
      return
    }
    setError(undefined)
    setFile(next)
  }

  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    acceptFile(event.dataTransfer.files?.[0])
  }

  const confirm = async () => {
    if (!file || busy) return
    setBusy(true)
    setError(undefined)
    try {
      const dataUrl = await fileToDataUrl(file)
      const comma = dataUrl.indexOf(',')
      const dataBase64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
      const result = await gw.installSkill({
        name: file.name,
        dataBase64,
        overwrite: true,
      }) as { ok?: boolean; error?: string; skill?: GrokSkillInfo }
      if (!result?.ok) {
        setError(result?.error || 'Could not install skill')
        return
      }
      props.onNotify(`Installed skill: ${result.skill?.name || file.name}`)
      props.onInstalled()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="surface-overlay blocking" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) props.onClose() }}>
      <div className="modal-panel skill-upload-modal" role="dialog" aria-modal="true" aria-label="Upload skill">
        <header>
          <div>
            <h2>Upload skill</h2>
          </div>
          <button type="button" className="icon-button" onClick={props.onClose} disabled={busy} title="Close"><X size={16} /></button>
        </header>

        <div className="skill-upload-body">
          <div
            className={`skill-upload-dropzone ${dragOver ? 'dragover' : ''} ${file ? 'has-file' : ''}`}
            onDragEnter={event => { event.preventDefault(); setDragOver(true) }}
            onDragOver={event => { event.preventDefault(); setDragOver(true) }}
            onDragLeave={event => { event.preventDefault(); setDragOver(false) }}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                inputRef.current?.click()
              }
            }}
          >
            <UploadSimple size={28} />
            {file ? (
              <>
                <strong>{file.name}</strong>
                <span>{formatBytes(file.size)} · ready to install</span>
              </>
            ) : (
              <>
                <strong>Drag and drop or click to upload</strong>
                <span>.zip or .skill package</span>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept=".zip,.skill,application/zip"
              hidden
              onChange={event => acceptFile(event.target.files?.[0])}
            />
          </div>

          <ul className="skill-upload-hints">
            <li>Include a root-level <code>SKILL.md</code> inside a .zip or .skill package</li>
            <li><code>SKILL.md</code> should declare the skill name and description in YAML frontmatter</li>
          </ul>

          {error ? <div className="skill-upload-error"><WarningCircle size={15} />{error}</div> : null}
        </div>

        <footer className="modal-actions skill-upload-actions">
          <button type="button" className="secondary-button" onClick={props.onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-button" onClick={() => void confirm()} disabled={!file || busy}>
            {busy ? 'Installing...' : 'Confirm'}
          </button>
        </footer>
      </div>
    </div>
  )
}

function normalizeBrowserUrl(value: string): string | null {
  const candidate = value.trim()
  if (!candidate) return null
  const looksLikeSearch = candidate.includes(' ') || (!candidate.includes('.') && !candidate.includes('://'))
  const normalized = looksLikeSearch ? `https://www.google.com/search?q=${encodeURIComponent(candidate)}` : candidate.includes('://') ? candidate : `https://${candidate}`
  try {
    const parsed = new URL(normalized)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

type BrowserPreferences = {
  defaultZoom: number
  rememberZoom: boolean
  zoomHotkeysEnabled: boolean
}

const browserPreferencesKey = 'rino.browser.preferences'
const defaultBrowserPreferences: BrowserPreferences = {
  defaultZoom: 100,
  rememberZoom: true,
  zoomHotkeysEnabled: true,
}

function clampBrowserZoom(value: number): number {
  return Math.max(25, Math.min(200, Math.round(value / 10) * 10))
}

function loadBrowserPreferences(): BrowserPreferences {
  try {
    const saved = JSON.parse(window.localStorage.getItem(browserPreferencesKey) || '{}') as Partial<BrowserPreferences>
    return {
      defaultZoom: clampBrowserZoom(Number(saved.defaultZoom) || defaultBrowserPreferences.defaultZoom),
      rememberZoom: saved.rememberZoom ?? defaultBrowserPreferences.rememberZoom,
      zoomHotkeysEnabled: saved.zoomHotkeysEnabled ?? defaultBrowserPreferences.zoomHotkeysEnabled,
    }
  } catch {
    return defaultBrowserPreferences
  }
}

function EmbeddedBrowserPanel(props: { expanded: boolean; initialUrl?: string; onToggleExpanded: () => void; onClose: () => void; onNotify: (message: string) => void }) {
  const homeUrl = 'about:blank'
  const nativeBrowser = isTauriRuntime()
  const [preferences, setPreferences] = useState<BrowserPreferences>(loadBrowserPreferences)
  const [zoom, setZoom] = useState(() => loadBrowserPreferences().defaultZoom)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [history, setHistory] = useState([props.initialUrl || homeUrl])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [address, setAddress] = useState('')
  const [revision, setRevision] = useState(0)
  const [nativeReady, setNativeReady] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const childRef = useRef<import('@tauri-apps/api/webview').Webview | null>(null)
  const zoomRef = useRef(zoom)
  const currentUrl = history[historyIndex]
  const tabTitle = useMemo(() => {
    if (currentUrl === homeUrl) return 'New tab'
    try { return new URL(currentUrl).hostname.replace(/^www\./, '') || 'Browser' } catch { return 'Browser' }
  }, [currentUrl])

  useEffect(() => setAddress(currentUrl === homeUrl ? '' : currentUrl), [currentUrl])

  useEffect(() => {
    window.localStorage.setItem(browserPreferencesKey, JSON.stringify(preferences))
  }, [preferences])

  useEffect(() => {
    zoomRef.current = zoom
    if (childRef.current && nativeReady) {
      void childRef.current.setZoom(zoom / 100).catch(error => props.onNotify(`Browser zoom could not be changed: ${String(error)}`))
    }
  }, [nativeReady, props.onNotify, zoom])

  const changeZoom = useCallback((value: number) => {
    const next = clampBrowserZoom(value)
    setZoom(next)
    setPreferences(current => current.rememberZoom ? { ...current, defaultZoom: next } : current)
  }, [])

  const changeDefaultZoom = useCallback((value: number) => {
    const next = clampBrowserZoom(value)
    setPreferences(current => ({ ...current, defaultZoom: next }))
    setZoom(next)
  }, [])

  useEffect(() => {
    if (!preferences.zoomHotkeysEnabled) return
    const handleZoomShortcut = (event: globalThis.KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        changeZoom(zoomRef.current + 10)
      } else if (event.key === '-') {
        event.preventDefault()
        changeZoom(zoomRef.current - 10)
      } else if (event.key === '0') {
        event.preventDefault()
        changeZoom(100)
      }
    }
    window.addEventListener('keydown', handleZoomShortcut)
    return () => window.removeEventListener('keydown', handleZoomShortcut)
  }, [changeZoom, preferences.zoomHotkeysEnabled])

  const navigate = useCallback((value: string) => {
    const url = normalizeBrowserUrl(value)
    if (!url) {
      props.onNotify('Enter a valid http or https address')
      return
    }
    setHistory(items => [...items.slice(0, historyIndex + 1), url])
    setHistoryIndex(index => index + 1)
  }, [historyIndex, props.onNotify])

  const newTab = useCallback(() => {
    setHistory([homeUrl])
    setHistoryIndex(0)
    setAddress('')
    setOptionsOpen(false)
    setSettingsOpen(false)
    setZoom(preferences.defaultZoom)
    setRevision(value => value + 1)
  }, [preferences.defaultZoom])

  const clearBrowsingData = useCallback(async () => {
    if (!window.confirm('Clear cookies, cache, local storage, and other data saved by the embedded browser?')) return
    if (!childRef.current) {
      props.onNotify(nativeBrowser ? 'Open a page before clearing browser data' : 'Browser data can be cleared in the desktop app')
      return
    }
    try {
      await invoke('clear_browser_data', { label: childRef.current.label })
      props.onNotify('Browser data cleared')
      setOptionsOpen(false)
      setSettingsOpen(false)
      setRevision(value => value + 1)
    } catch (error) {
      props.onNotify(`Browser data could not be cleared: ${String(error)}`)
    }
  }, [nativeBrowser, props.onNotify])

  useEffect(() => {
    if (!isTauriRuntime() || currentUrl === homeUrl) return
    let disposed = false
    let child: import('@tauri-apps/api/webview').Webview | null = null
    let observer: ResizeObserver | null = null
    let syncing = false
    let syncRequested = false
    setNativeReady(false)

    const create = async () => {
      const [{ Webview }, { getCurrentWindow }, { PhysicalPosition, PhysicalSize }] = await Promise.all([
        import('@tauri-apps/api/webview'),
        import('@tauri-apps/api/window'),
        import('@tauri-apps/api/dpi'),
      ])
      if (disposed || !viewportRef.current) return
      const appWindow = getCurrentWindow()
      const label = `embedded-browser-${Date.now()}-${revision}`
      // Child WebView2 creation and the CSS grid transition happen independently. Create a
      // harmless 1px surface outside the window first so an early/stale bounds calculation can
      // never paint over the conversation while the native controller is coming online.
      const view = new Webview(appWindow, label, {
        url: currentUrl,
        x: window.innerWidth + 1000,
        y: 0,
        width: 1,
        height: 1,
        focus: false,
        zoomHotkeysEnabled: preferences.zoomHotkeysEnabled,
      })
      child = view
      childRef.current = view

      const waitForNativeView = async () => {
        for (let attempt = 0; attempt < 80 && !disposed; attempt += 1) {
          if (await Webview.getByLabel(label)) return
          await new Promise(resolve => window.setTimeout(resolve, 25))
        }
        throw new Error('Timed out while creating the native browser surface')
      }

      const applyBounds = async () => {
        if (disposed || !viewportRef.current || child !== view) return
        const rect = viewportRef.current.getBoundingClientRect()
        const hostSize = await appWindow.innerSize()
        if (disposed || !viewportRef.current || child !== view) return

        // CSS pixels are not guaranteed to equal either Windows logical or physical pixels when
        // WebView2 zoom and monitor DPI differ. Mapping the live renderer viewport to the native
        // client size gives an exact shared coordinate space and keeps every edge clamped.
        const scaleX = hostSize.width / Math.max(1, window.innerWidth)
        const scaleY = hostSize.height / Math.max(1, window.innerHeight)
        const left = Math.max(0, Math.min(hostSize.width - 1, Math.round(rect.left * scaleX)))
        const top = Math.max(0, Math.min(hostSize.height - 1, Math.round(rect.top * scaleY)))
        const right = Math.max(left + 1, Math.min(hostSize.width, Math.round(rect.right * scaleX)))
        const bottom = Math.max(top + 1, Math.min(hostSize.height, Math.round(rect.bottom * scaleY)))

        await view.setPosition(new PhysicalPosition(left, top))
        await view.setSize(new PhysicalSize(right - left, bottom - top))
      }

      const syncBounds = () => {
        syncRequested = true
        if (syncing) return
        syncing = true
        void (async () => {
          try {
            while (syncRequested && !disposed) {
              syncRequested = false
              await applyBounds()
            }
          } catch (error) {
            if (!disposed) props.onNotify(`Browser layout could not be synchronized: ${String(error)}`)
          } finally {
            syncing = false
            if (syncRequested && !disposed) syncBounds()
          }
        })()
      }

      observer = new ResizeObserver(syncBounds)
      observer.observe(viewportRef.current)
      window.addEventListener('resize', syncBounds)
      window.visualViewport?.addEventListener('resize', syncBounds)
      await view.once('tauri://error', event => {
        if (!disposed) props.onNotify(`Browser could not open: ${String(event.payload)}`)
      })

      await waitForNativeView()
      if (disposed) return
      await view.hide().catch(() => undefined)
      await view.setZoom(zoomRef.current / 100)
      await applyBounds()
      if (disposed) return
      await view.show()
      setNativeReady(true)
      requestAnimationFrame(syncBounds)
      window.setTimeout(syncBounds, 190)

      return () => {
        window.removeEventListener('resize', syncBounds)
        window.visualViewport?.removeEventListener('resize', syncBounds)
      }
    }

    let removeResize: (() => void) | undefined
    void create().then(cleanup => { removeResize = cleanup }).catch(error => props.onNotify(`Browser could not start: ${String(error)}`))
    return () => {
      disposed = true
      observer?.disconnect()
      removeResize?.()
      if (child) {
        if (childRef.current === child) childRef.current = null
        void child.close().catch(() => undefined)
      }
    }
  }, [currentUrl, preferences.zoomHotkeysEnabled, props.onNotify, revision])

  return (
    <section className={`browser-panel ${nativeBrowser ? 'native-browser' : ''}`} aria-label="Browser">
      <header className="browser-tabsbar">
        <div className="browser-tab active">
          <GlobeSimple size={14} />
          <span>{tabTitle}</span>
          <button type="button" className="browser-tab-close" onClick={props.onClose} title="Close browser" aria-label="Close browser"><X size={13} /></button>
        </div>
        <button type="button" className="icon-button browser-new-tab" onClick={newTab} title="New tab"><Plus size={16} /></button>
        <div className="browser-panel-actions">
          <button type="button" className="icon-button" onClick={props.onToggleExpanded} title={props.expanded ? 'Restore browser panel' : 'Expand browser panel'} aria-pressed={props.expanded}>
            {props.expanded ? <ArrowsInSimple size={16} /> : <ArrowsOutSimple size={16} />}
          </button>
        </div>
      </header>
      <div className="browser-toolbar">
        <button type="button" className="icon-button" disabled={historyIndex === 0} onClick={() => setHistoryIndex(index => Math.max(0, index - 1))} title="Back"><ArrowLeft size={16} /></button>
        <button type="button" className="icon-button" disabled={historyIndex >= history.length - 1} onClick={() => setHistoryIndex(index => Math.min(history.length - 1, index + 1))} title="Forward"><ArrowRight size={16} /></button>
        <button type="button" className="icon-button" onClick={() => setRevision(value => value + 1)} title="Reload"><ArrowClockwise size={16} /></button>
        <form className="browser-address" onSubmit={event => { event.preventDefault(); navigate(address) }}>
          {currentUrl !== homeUrl ? <ShieldCheck size={14} weight="fill" /> : null}
          <input aria-label="Browser address" value={address} onChange={event => setAddress(event.target.value)} placeholder="Enter URL" spellCheck={false} />
          <button type="submit" title="Open address"><ArrowUp size={14} /></button>
        </form>
        <button type="button" className={`icon-button browser-options-trigger ${optionsOpen ? 'selected' : ''}`} onClick={() => { setOptionsOpen(open => !open); if (optionsOpen) setSettingsOpen(false) }} title="Browser options" aria-expanded={optionsOpen} aria-haspopup="menu"><DotsThreeVertical size={17} weight="bold" /></button>
      </div>
      <div className={`browser-content ${optionsOpen ? 'options-open' : ''}`}>
        <div className="embedded-browser-frame">
          <div ref={viewportRef} className="embedded-browser-viewport">
            {currentUrl === homeUrl ? <div className="browser-preview-home"><GlobeSimple size={30} /><h2>Start browsing</h2><p>Enter a URL to open a page</p></div> : nativeBrowser ? <div className="browser-loading"><SpinnerGap size={20} className={nativeReady ? '' : 'spin'} /><span>{nativeReady ? '' : 'Opening page...'}</span></div> : <iframe title="Embedded browser preview" src={currentUrl} style={{ zoom: zoom / 100, width: `${10000 / zoom}%`, height: `${10000 / zoom}%` }} sandbox="allow-forms allow-modals allow-popups allow-same-origin allow-scripts" />}
          </div>
        </div>
        {optionsOpen ? <aside className={`browser-options-panel ${settingsOpen ? 'show-settings' : ''}`} role="menu" aria-label={settingsOpen ? 'Browser settings' : 'Browser options'}>
          {settingsOpen ? <>
            <header className="browser-options-heading">
              <button type="button" className="icon-button" onClick={() => setSettingsOpen(false)} title="Back to browser options"><ArrowLeft size={15} /></button>
              <strong>Browser settings</strong>
              <button type="button" className="icon-button" onClick={() => { setOptionsOpen(false); setSettingsOpen(false) }} title="Close settings"><X size={14} /></button>
            </header>
            <div className="browser-setting-row browser-setting-stack">
              <div><strong>Default zoom</strong><span>Applied when a new tab opens</span></div>
              <div className="browser-zoom-control compact" aria-label="Default browser zoom">
                <button type="button" onClick={() => changeDefaultZoom(preferences.defaultZoom - 10)} disabled={preferences.defaultZoom <= 25} title="Zoom out"><Minus size={14} /></button>
                <button type="button" className="browser-zoom-value" onClick={() => changeDefaultZoom(100)} title="Reset zoom">{preferences.defaultZoom}%</button>
                <button type="button" onClick={() => changeDefaultZoom(preferences.defaultZoom + 10)} disabled={preferences.defaultZoom >= 200} title="Zoom in"><Plus size={14} /></button>
              </div>
            </div>
            <button type="button" className="browser-setting-row" role="switch" aria-checked={preferences.rememberZoom} onClick={() => setPreferences(current => ({ ...current, rememberZoom: !current.rememberZoom, defaultZoom: !current.rememberZoom ? zoom : current.defaultZoom }))}>
              <span><strong>Remember zoom</strong><small>Keep the last zoom level</small></span><i className={preferences.rememberZoom ? 'on' : ''}><b /></i>
            </button>
            <button type="button" className="browser-setting-row" role="switch" aria-checked={preferences.zoomHotkeysEnabled} onClick={() => { setPreferences(current => ({ ...current, zoomHotkeysEnabled: !current.zoomHotkeysEnabled })); if (currentUrl !== homeUrl) setRevision(value => value + 1) }}>
              <span><strong>Keyboard zoom</strong><small>Use Ctrl +, Ctrl - and Ctrl 0</small></span><i className={preferences.zoomHotkeysEnabled ? 'on' : ''}><b /></i>
            </button>
            <div className="browser-options-separator" />
            <button type="button" className="browser-option danger" onClick={() => void clearBrowsingData()}><Trash size={15} /><span>Clear browsing data</span></button>
          </> : <>
            <button type="button" className="browser-option" disabled><MagnifyingGlass size={15} /><span>Find in page</span><kbd>Ctrl F</kbd></button>
            <div className="browser-options-separator" />
            <div className="browser-option browser-zoom-row" role="group" aria-label="Page zoom">
              <span>Zoom</span>
              <div className="browser-zoom-control">
                <button type="button" onClick={() => changeZoom(zoom - 10)} disabled={zoom <= 25} title="Zoom out"><Minus size={14} /></button>
                <button type="button" className="browser-zoom-value" onClick={() => changeZoom(100)} title="Reset zoom">{zoom}%</button>
                <button type="button" onClick={() => changeZoom(zoom + 10)} disabled={zoom >= 200} title="Zoom in"><Plus size={14} /></button>
              </div>
              <button type="button" className="browser-zoom-reset" onClick={() => changeZoom(100)} disabled={zoom === 100} title="Reset zoom"><ArrowClockwise size={14} /></button>
            </div>
            <button type="button" className="browser-option" onClick={() => { setRevision(value => value + 1); setOptionsOpen(false) }}><ArrowClockwise size={15} /><span>Reload page</span></button>
            <div className="browser-options-separator" />
            <button type="button" className="browser-option" onClick={() => void clearBrowsingData()}><Trash size={15} /><span>Clear browsing data</span></button>
            <button type="button" className="browser-option" onClick={() => setSettingsOpen(true)}><GearSix size={15} /><span>Browser settings</span><CaretRight size={14} /></button>
          </>}
        </aside> : null}
      </div>
    </section>
  )
}

function WorkspaceInspector(props: {
  snap: UiSnapshot
  tab: BottomTab
  expanded: boolean
  onTab: (tab: BottomTab) => void
  onToggleExpanded: () => void
  onClose: () => void
  onResize: (event: ReactPointerEvent<HTMLDivElement>) => void
  onOpenPath: (path: string) => void
  onOpenFolder: (path: string) => void
  previewTarget: PreviewTarget | null
  onRefresh: () => void
  onNotify: (message: string) => void
}) {
  const tabs: Array<{ id: BottomTab; label: string; icon: ReactNode; count?: number }> = [
    { id: 'files', label: 'Files', icon: <FolderSimple size={15} />, count: props.snap.files.length },
    { id: 'changes', label: 'Changes', icon: <GitDiff size={15} />, count: props.snap.changes.length },
    { id: 'plan', label: 'Plan', icon: <ListChecks size={15} />, count: props.snap.plan.length },
    { id: 'logs', label: 'Terminal', icon: <TerminalWindow size={15} /> },
    { id: 'browser', label: 'Browser', icon: <GlobeSimple size={15} /> },
    ...(props.previewTarget?.kind === 'file' ? [{ id: 'preview' as const, label: 'Preview', icon: <File size={15} /> }] : []),
  ]
  return (
    <aside className={`inspector ${props.tab === 'preview' ? 'preview-mode' : ''}`} aria-label="Workspace inspector">
      <div className="inspector-resizer" role="separator" aria-label="Resize side panel" aria-orientation="vertical" onPointerDown={props.onResize} />
      {props.tab !== 'browser' ? <header className="inspector-toolbar">
        <div className="inspector-tabs" role="tablist" aria-label="Side panel tools">
          {tabs.map(tab => (
            <button key={tab.id} type="button" role="tab" aria-selected={props.tab === tab.id} className={props.tab === tab.id ? 'active' : ''} onClick={() => props.onTab(tab.id)} title={tab.label}>
              {tab.icon}{tab.count ? <b>{tab.count}</b> : null}
            </button>
          ))}
        </div>
        <div className="inspector-actions">
          {props.tab !== 'preview' ? <button type="button" className="icon-button" onClick={props.onRefresh} title="Refresh"><ArrowClockwise size={16} /></button> : null}
          <button type="button" className="icon-button" onClick={props.onClose} title="Close panel"><X size={17} /></button>
        </div>
      </header> : null}
      <div className={`inspector-body ${props.tab === 'browser' ? 'browser-active' : ''}`}>
        {props.tab === 'files' ? <FilesPanel files={props.snap.files} onOpen={props.onOpenPath} onOpenFolder={props.onOpenFolder} /> : null}
        {props.tab === 'changes' ? <ChangesPanel changes={props.snap.changes} onOpen={props.onOpenPath} /> : null}
        {props.tab === 'plan' ? <PlanPanel plan={props.snap.plan} /> : null}
        {props.tab === 'logs' ? <TerminalTranscript snap={props.snap} compact /> : null}
        {props.tab === 'browser' ? <EmbeddedBrowserPanel initialUrl={props.previewTarget?.kind === 'url' ? props.previewTarget.value : undefined} expanded={props.expanded} onToggleExpanded={props.onToggleExpanded} onClose={props.onClose} onNotify={props.onNotify} /> : null}
        {props.tab === 'preview' && props.previewTarget ? <PreviewPanel target={props.previewTarget} expanded={props.expanded} onToggleExpanded={props.onToggleExpanded} onNotify={props.onNotify} /> : null}
      </div>
    </aside>
  )
}

function SkillsPanel(props: { skills: GrokSkillInfo[]; onOpen: (path: string) => void; onInvoke: (name: string) => void; onRefresh: () => void }) {
  const grouped = props.skills.reduce<Record<string, GrokSkillInfo[]>>((groups, skill) => {
    const source = skill.source || 'unknown'
    groups[source] = [...(groups[source] ?? []), skill]
    return groups
  }, {})
  const sourceOrder = ['project', 'user', 'bundled', 'plugin', 'unknown']
  const sources = Object.keys(grouped).sort((a, b) => {
    const ai = sourceOrder.indexOf(a)
    const bi = sourceOrder.indexOf(b)
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b)
  })
  return (
    <div className="skills-panel">
      <div className="named-panel-heading">
        <div><strong>Skills</strong><span>Discovered by Grok for this workspace.</span></div>
        <button type="button" className="icon-button" onClick={props.onRefresh} title="Refresh skills"><ArrowClockwise size={15} /></button>
      </div>
      {props.skills.length ? sources.map(source => (
        <section className="skill-group" key={source}>
          <div className="panel-section-title"><span>{sourceLabel(source)}</span><b>{grouped[source].length}</b></div>
          {grouped[source].map(skill => (
            <button
              key={`${source}-${skill.name}`}
              type="button"
              className="skill-row"
              onClick={() => skill.userInvocable === false ? skill.path && props.onOpen(skill.path) : props.onInvoke(skill.name)}
              disabled={skill.userInvocable === false && !skill.path}
              title={skill.userInvocable === false ? (skill.path || skill.description || skill.name) : `Use /${skill.name}`}
            >
              <span className="skill-icon"><Brain size={15} /></span>
              <span className="skill-copy"><strong>{skill.name}</strong><span>{skill.description || 'Available to Grok in this workspace.'}</span></span>
              <span className="skill-meta">{skill.userInvocable === false ? 'automatic' : `/${skill.name}`}</span>
            </button>
          ))}
        </section>
      )) : <PanelEmpty icon={<Brain size={22} />} text="No skills discovered for this workspace" />}
    </div>
  )
}

function sourceLabel(source: string): string {
  return ({ user: 'Your skills', project: 'Project skills', bundled: 'Built-in skills', plugin: 'Plugin skills' } as Record<string, string>)[source] || source
}

function PreviewPanel(props: { target: PreviewTarget; expanded: boolean; onToggleExpanded: () => void; onNotify: (message: string) => void }) {
  const [result, setResult] = useState<FilePreviewResult | null>(null)
  const [reloading, setReloading] = useState(false)
  const modifiedAtRef = useRef<number | undefined>(undefined)
  const loadSequenceRef = useRef(0)
  const load = useCallback(async (quiet = false) => {
    if (props.target.kind !== 'file') return
    const sequence = ++loadSequenceRef.current
    const targetPath = props.target.value
    if (!quiet) setResult(null)
    setReloading(true)
    const value = await gw.filePreview(targetPath)
    if (sequence !== loadSequenceRef.current) return
    setResult(value)
    if (value.ok) modifiedAtRef.current = value.modifiedAt
    setReloading(false)
  }, [props.target.kind, props.target.value])

  useEffect(() => {
    let active = true
    const sequence = ++loadSequenceRef.current
    modifiedAtRef.current = undefined
    if (props.target.kind === 'url') return () => { active = false }
    setResult(null)
    setReloading(true)
    void gw.filePreview(props.target.value).then(value => {
      if (!active || sequence !== loadSequenceRef.current) return
      setResult(value)
      if (value.ok) modifiedAtRef.current = value.modifiedAt
      setReloading(false)
    })
    return () => { active = false }
  }, [props.target.kind, props.target.value])

  useEffect(() => {
    if (props.target.kind !== 'file') return
    const timer = window.setInterval(() => {
      void gw.filePreviewMeta(props.target.value).then(meta => {
        if (!meta.ok || modifiedAtRef.current === undefined || meta.modifiedAt === undefined) return
        if (meta.modifiedAt !== modifiedAtRef.current) void load(true)
      })
    }, 3_000)
    return () => window.clearInterval(timer)
  }, [load, props.target.kind, props.target.value])

  if (props.target.kind === 'url') return <iframe key={props.target.value} className="standalone-preview-frame" src={props.target.value} title={props.target.label || props.target.value} />
  return <FilePreview
    targetPath={props.target.value}
    label={props.target.label}
    result={result}
    reloading={reloading}
    expanded={props.expanded}
    onRefresh={() => void load()}
    onToggleExpanded={props.onToggleExpanded}
    onOpenExternal={path => void gw.openPath(path)}
    onReveal={path => {
      void gw.revealPath(path).then(response => {
        if (!response?.ok) props.onNotify(response?.error || 'Could not open the containing folder')
      }).catch(error => props.onNotify(error instanceof Error ? error.message : String(error)))
    }}
    onSendFeedback={async prompt => {
      const response = await gw.submit(prompt) as { ok?: boolean; error?: string }
      if (!response.ok) {
        props.onNotify(response.error || 'Could not send annotations to Agent')
        return false
      }
      props.onNotify('Annotations sent to Agent')
      return true
    }}
  />
}

function FilesPanel(props: { files: FileEntry[]; onOpen: (path: string) => void; onOpenFolder: (path: string) => void }) {
  return (
    <div className="inspector-list">
      <div className="panel-section-title">Project files</div>
      {props.files.length ? props.files.map(file => (
        <button key={file.relativePath} type="button" className="inspector-row" onClick={() => file.isDirectory ? props.onOpenFolder(file.absolutePath) : props.onOpen(file.absolutePath)}>
          {file.isDirectory ? <FolderSimple size={16} weight="fill" /> : <File size={16} />}
          <span>{file.relativePath}</span>
          {file.size !== undefined && !file.isDirectory ? <small>{formatBytes(file.size)}</small> : null}
        </button>
      )) : <PanelEmpty icon={<FolderSimple size={22} />} text="No files found" />}
    </div>
  )
}

function ChangesPanel(props: { changes: FileChange[]; onOpen: (path: string) => void }) {
  return (
    <div className="inspector-list">
      <div className="panel-section-title">Changed files <span>{props.changes.length}</span></div>
      {props.changes.length ? props.changes.map(change => (
        <button key={change.path} type="button" className="inspector-row change-file" onClick={() => change.absolutePath && props.onOpen(change.absolutePath)}>
          <span className={`change-status change-${change.status}`}>{change.status}</span>
          <span>{change.path}</span>
          <CaretRight size={13} />
        </button>
      )) : <PanelEmpty icon={<GitDiff size={22} />} text="No changes in this workspace" />}
    </div>
  )
}

function PlanPanel(props: { plan: UiSnapshot['plan'] }) {
  const complete = props.plan.filter(entry => entry.status === 'completed').length
  return (
    <div className="plan-panel">
      <div className="panel-section-title">Task plan <span>{complete}/{props.plan.length}</span></div>
      {props.plan.length ? props.plan.map((entry, index) => (
        <div key={`${entry.content}-${index}`} className={`plan-row plan-${entry.status ?? 'pending'}`}>
          <span>{entry.status === 'completed' ? <CheckCircle size={16} weight="fill" /> : entry.status === 'in_progress' || entry.status === 'running' ? <SpinnerGap size={16} className="spin" /> : <Circle size={16} />}</span>
          <p>{entry.content}</p>
        </div>
      )) : <PanelEmpty icon={<ListChecks size={22} />} text="No plan yet. Start with /plan." />}
    </div>
  )
}

function NamedPanel(props: { title: string; description: string; items: Array<{ name: string; detail?: string }>; onRefresh: () => void }) {
  return (
    <div className="named-panel">
      <div className="named-panel-heading"><div><strong>{props.title}</strong><span>{props.description}</span></div><button type="button" className="icon-button" onClick={props.onRefresh}><ArrowClockwise size={15} /></button></div>
      {props.items.length ? props.items.map(item => (
        <div key={item.name} className="integration-row"><div className="integration-icon"><PlugsConnected size={16} /></div><div><strong>{item.name}</strong><span>{item.detail || 'Available'}</span></div><CheckCircle size={15} weight="fill" /></div>
      )) : <PanelEmpty icon={<PlugsConnected size={22} />} text={`No ${props.title.toLowerCase()} listed`} />}
    </div>
  )
}

function PanelEmpty(props: { icon: ReactNode; text: string }) {
  return <div className="panel-empty">{props.icon}<span>{props.text}</span></div>
}

function SessionLibrary(props: { snap: UiSnapshot; onClose: () => void; onResume: (id: string, title?: string) => void; onDelete: (session: GrokSessionSummary) => void; onRefresh: () => void }) {
  return (
    <div className="surface-overlay" onMouseDown={event => { if (event.currentTarget === event.target) props.onClose() }}>
      <section className="surface-panel session-library">
        <header><div><ClockCounterClockwise size={19} /><h2>Runtime sessions</h2><span className="surface-count">{props.snap.grokSessions?.length ?? 0}</span></div><div className="surface-header-actions"><button type="button" className="icon-button" onClick={props.onRefresh} title="Refresh sessions"><ArrowClockwise size={16} /></button><button type="button" className="icon-button" onClick={props.onClose} title="Close sessions"><X size={17} /></button></div></header>
        <p>Resume sessions saved for this workspace.</p>
        <div className="session-list">
          {(props.snap.grokSessions ?? []).map(session => <div className="session-row" key={session.sessionId}>
            <button className="session-resume" type="button" onClick={() => props.onResume(session.sessionId, session.title)}>
              <div><strong>{session.title || session.sessionId.slice(0, 8)}</strong><span>{session.cwd || 'Unknown workspace'}</span></div>
              <div><small>{relativeTime(session.updatedAt)}</small><CaretRight size={14} /></div>
            </button>
            <button type="button" className="session-delete" onClick={() => props.onDelete(session)} title={`Delete ${session.title || session.sessionId}`} aria-label={`Delete ${session.title || session.sessionId}`}><Trash size={15} /></button>
          </div>)}
          {!props.snap.grokSessions?.length ? <PanelEmpty icon={<ClockCounterClockwise size={22} />} text="No saved runtime sessions found" /> : null}
        </div>
      </section>
    </div>
  )
}

function SettingsModal(props: {
  snap: UiSnapshot
  settings: GrokSessionSettings
  models: ModelCatalogChoice[]
  onPatch: (patch: Partial<GrokSessionSettings> & { reconnect?: boolean }) => void
  onOpenIntegration: (tab: 'skills' | 'mcp' | 'plugins') => void
  onRefreshIntegrations: () => void
  onOpenGrokHome: () => void
  onNotify: (message: string) => void
  onClose: () => void
}) {
  type Section = 'general' | 'appearance' | 'agent' | 'permissions' | 'models' | 'integrations' | 'application' | 'shortcuts'
  const [section, setSection] = useState<Section>('general')
  const [providerDraft, setProviderDraft] = useState<GrokModelProviderInput | null>(null)
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null)
  const [providerSaving, setProviderSaving] = useState(false)
  const [providerTesting, setProviderTesting] = useState(false)
  const [providerTestResult, setProviderTestResult] = useState<GrokModelProviderTestResult | null>(null)
  const coreUpdateBusy = props.snap.coreUpdate.status === 'checking' || props.snap.coreUpdate.status === 'updating' || props.snap.coreUpdate.status === 'restarting'
  const t = copyFor(props.settings.language)
  const accountConnected = Boolean(props.snap.runtime.authVerified)
  const credentialPresent = Boolean(props.snap.runtime.authPresent)
  const headings: Record<Section, [string, string]> = {
    general: [t('General'), 'Control how tasks, prompts, and desktop notifications behave.'],
    appearance: [t('Appearance'), props.settings.language === 'zh-CN' ? '调整界面语言、主题和阅读密度。' : 'Choose the interface language, theme, and reading density.'],
    agent: [t('Agent'), 'Defaults passed directly to the underlying runtime.'],
    permissions: [t('Permissions'), 'Choose how Rino handles tool approvals for new sessions.'],
    models: [t('Models & accounts'), props.settings.language === 'zh-CN' ? '连接账户，或添加兼容的国内外模型服务。' : 'Connect an account or add compatible model providers.'],
    integrations: [t('Integrations'), 'Review skills, MCP servers, and plugins for this workspace.'],
    application: [t('Application'), 'Runtime status and local configuration.'],
    shortcuts: [t('Shortcuts'), 'The core shortcuts available throughout the workbench.'],
  }
  const heading = headings[section]
  const nav: Array<{ id: Section; label: string; icon: ReactNode }> = [
    { id: 'general', label: t('General'), icon: <SlidersHorizontal size={16} /> },
    { id: 'appearance', label: t('Appearance'), icon: <Palette size={16} /> },
    { id: 'agent', label: t('Agent'), icon: <Robot size={16} /> },
    { id: 'permissions', label: t('Permissions'), icon: <ShieldCheck size={16} /> },
    { id: 'models', label: t('Models & accounts'), icon: <Brain size={16} /> },
    { id: 'integrations', label: t('Integrations'), icon: <PlugsConnected size={16} /> },
    { id: 'application', label: t('Application'), icon: <GearSix size={16} /> },
    { id: 'shortcuts', label: t('Shortcuts'), icon: <Keyboard size={16} /> },
  ]

  const nextProviderId = (kind: GrokProviderKind) => {
    const ids = new Set((props.snap.modelProviders ?? []).map(provider => provider.id))
    if (!ids.has(kind)) return kind
    let suffix = 2
    while (ids.has(`${kind}-${suffix}`)) suffix += 1
    return `${kind}-${suffix}`
  }

  const beginProvider = (provider?: GrokModelProvider, kind: GrokProviderKind = 'openai') => {
    setProviderTestResult(null)
    if (provider) {
      setEditingProviderId(provider.id)
      setProviderDraft({ ...provider, envKey: undefined, models: provider.models.map(model => ({ ...model })) })
      return
    }
    const preset = PROVIDER_PRESETS[kind]
    setEditingProviderId(null)
    setProviderDraft({
      id: nextProviderId(kind), name: preset.name, kind, baseUrl: preset.baseUrl,
      apiBackend: preset.backend, models: (preset.models ?? []).map(model => ({ ...model })), enabled: true,
    })
  }

  const changeProviderKind = (kind: GrokProviderKind) => {
    if (!providerDraft) return
    setProviderTestResult(null)
    const preset = PROVIDER_PRESETS[kind]
    setProviderDraft({
      ...providerDraft,
      id: editingProviderId ? providerDraft.id : nextProviderId(kind),
      kind,
      name: preset.name,
      baseUrl: preset.baseUrl,
      apiBackend: preset.backend,
      envKey: undefined,
      models: preset.models ? preset.models.map(model => ({ ...model })) : providerDraft.models,
    })
  }

  const saveProvider = async () => {
    if (!providerDraft) return
    setProviderSaving(true)
    const result = await gw.saveModelProvider(providerDraft) as { ok: boolean; error?: string }
    setProviderSaving(false)
    if (!result.ok) {
      props.onNotify(result.error ?? 'Could not save model provider')
      return
    }
    setProviderDraft(null)
    setEditingProviderId(null)
    props.onNotify(`${providerDraft.name} models added to Rino`)
  }

  const testProvider = async () => {
    if (!providerDraft || providerTesting) return
    setProviderTesting(true)
    setProviderTestResult(null)
    try {
      setProviderTestResult(await gw.testModelProvider(providerDraft))
    } catch (error) {
      setProviderTestResult({
        ok: false,
        message: 'Could not run the connection test.',
        detail: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setProviderTesting(false)
    }
  }

  const removeProvider = async (provider: GrokModelProvider) => {
    if (!window.confirm(`Remove ${provider.name} and its managed model entries?`)) return
    const result = await gw.deleteModelProvider(provider.id) as { ok: boolean; error?: string }
    if (!result.ok) props.onNotify(result.error ?? 'Could not remove provider')
  }

  const beginXaiSignIn = async () => {
    const result = await gw.startXaiLogin() as { ok: boolean; error?: string; pending?: boolean }
    props.onNotify(result.ok
      ? result.pending ? 'xAI sign-in is already open' : 'Complete sign-in in your browser; Rino will reconnect automatically'
      : result.error || 'Could not start OAuth')
  }

  const checkCoreUpdate = async () => {
    try {
      const result = await gw.checkGrokCoreUpdate() as { ok: boolean; error?: string; state?: UiSnapshot['coreUpdate'] }
      props.onNotify(result.ok ? result.state?.message || 'Grok Build update check completed' : result.error || 'Could not check for updates')
    } catch (error) {
      props.onNotify(error instanceof Error ? error.message : String(error))
    }
  }

  const updateCore = async () => {
    try {
      const result = await gw.updateGrokCore() as { ok: boolean; error?: string; state?: UiSnapshot['coreUpdate'] }
      props.onNotify(result.ok ? result.state?.message || 'Grok Build kernel updated' : result.error || 'Could not update Grok Build')
    } catch (error) {
      props.onNotify(error instanceof Error ? error.message : String(error))
    }
  }

  const configureCoreUpdate = async (input: { autoUpdate?: boolean; channel?: GrokCoreUpdateChannel }) => {
    try {
      const result = await gw.configureGrokCoreUpdate(input) as { ok: boolean; error?: string }
      if (!result.ok) props.onNotify(result.error || 'Could not save Grok Build update settings')
    } catch (error) {
      props.onNotify(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <div className="surface-overlay" onMouseDown={event => { if (event.currentTarget === event.target) props.onClose() }}>
      <section className="settings-panel">
        <aside className="settings-nav">
          <div className="settings-brand"><RinoLogo size={20} />Rino</div>
          {nav.map(item => <button key={item.id} type="button" className={section === item.id ? 'active' : ''} onClick={() => setSection(item.id)}>{item.icon}{item.label}</button>)}
        </aside>
        <div className="settings-content">
          <header><div><h2>{heading[0]}</h2><p>{heading[1]}</p></div><button type="button" className="icon-button" onClick={props.onClose} title="Close settings"><X size={17} /></button></header>
          {section === 'general' ? <>
            <SettingsGroup title="Prompting">
              <Toggle label="Enter sends prompt" description="Turn this off to use Ctrl+Enter and keep Enter for new lines." checked={props.settings.enterToSend} onChange={checked => props.onPatch({ enterToSend: checked })} />
              <Toggle label="Show reasoning" description="Display Grok reasoning blocks in the task transcript." checked={props.settings.showThinking} onChange={checked => props.onPatch({ showThinking: checked })} />
            </SettingsGroup>
            <SettingsGroup title="Notifications">
              <Toggle label="Turn completed" description="Notify when a running task is ready to review." checked={props.settings.notifyOnCompletion} onChange={checked => props.onPatch({ notifyOnCompletion: checked })} />
              <Toggle label="Approval needed" description="Notify when Grok pauses for a permission decision." checked={props.settings.notifyOnApproval} onChange={checked => props.onPatch({ notifyOnApproval: checked })} />
            </SettingsGroup>
          </> : null}
          {section === 'appearance' ? <>
            <SettingsGroup title={t('Language')}>
              <div className="settings-choice-row"><div><strong>{t('Display language')}</strong><small>{props.settings.language === 'zh-CN' ? '切换后立即应用，并在下次启动时保留。' : 'Applied instantly and remembered for the next launch.'}</small></div><select className="language-select" value={props.settings.language} onChange={event => props.onPatch({ language: event.target.value as UiLanguage })}>{LANGUAGE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
            </SettingsGroup>
            <SettingsGroup title={t('Theme')}>
              <div className="settings-choice-row"><div><strong>{t('Color scheme')}</strong><small>Use light, dark, eye-care green, or match Windows.</small></div><div className="theme-segment">
                <button type="button" className={props.settings.theme === 'light' ? 'active' : ''} onClick={() => props.onPatch({ theme: 'light' })}><Sun size={14} />{t('Light')}</button>
                <button type="button" className={props.settings.theme === 'dark' ? 'active' : ''} onClick={() => props.onPatch({ theme: 'dark' })}><Moon size={14} />{t('Dark')}</button>
                <button type="button" className={props.settings.theme === 'eyecare' ? 'active' : ''} onClick={() => props.onPatch({ theme: 'eyecare' })}><Palette size={14} />{t('Eye care')}</button>
                <button type="button" className={props.settings.theme === 'system' ? 'active' : ''} onClick={() => props.onPatch({ theme: 'system' })}><Monitor size={14} />{t('System')}</button>
              </div></div>
            </SettingsGroup>
            <SettingsGroup title={t('Typography')}>
              <NumberSetting label={t('UI font size')} description="Adjust the base size used across the workbench." value={props.settings.uiFontSize} onChange={value => props.onPatch({ uiFontSize: value })} />
              <NumberSetting label={t('Code font size')} description="Adjust code, logs, and diagnostics independently." value={props.settings.codeFontSize} onChange={value => props.onPatch({ codeFontSize: value })} />
              <Toggle label={t('Reduce motion')} description="Limit transitions and non-essential animation." checked={props.settings.reduceMotion} onChange={checked => props.onPatch({ reduceMotion: checked })} />
            </SettingsGroup>
          </> : null}
          {section === 'agent' ? <>
            <SettingsGroup title="Model defaults">
              <label className="form-field">{t('Default model')}<select value={props.settings.model} onChange={event => props.onPatch({ model: event.target.value })}><option value="">Runtime default ({props.snap.runtime.defaultModel || 'catalog'})</option>{props.models.map(model => <option key={model.id} value={model.id}>{model.label}{model.detail ? ` · ${model.detail}` : ''}</option>)}</select></label>
              <label className="form-field">Reasoning effort<select value={props.settings.reasoningEffort} onChange={event => props.onPatch({ reasoningEffort: event.target.value as GrokSessionSettings['reasoningEffort'] })}>{EFFORTS.map(effort => <option key={effort.value || 'default'} value={effort.value}>{effort.label}</option>)}</select></label>
            </SettingsGroup>
            <SettingsGroup title="Capabilities">
              <Toggle label="Subagents" description="Allow Grok to delegate independent work." checked={!props.settings.noSubagents} onChange={checked => props.onPatch({ noSubagents: !checked, reconnect: true })} />
              <Toggle label="Web search" description="Allow Grok to search the web when useful." checked={!props.settings.disableWebSearch} onChange={checked => props.onPatch({ disableWebSearch: !checked, reconnect: true })} />
              <Toggle label="Memory" description="Use Grok memory for ongoing context." checked={!props.settings.noMemory} onChange={checked => props.onPatch({ noMemory: !checked, reconnect: true })} />
              <Toggle label="Plan mode" description="Let Grok create reviewable implementation plans." checked={!props.settings.noPlan} onChange={checked => props.onPatch({ noPlan: !checked, reconnect: true })} />
            </SettingsGroup>
          </> : null}
          {section === 'permissions' ? <SettingsGroup title="Approval mode">
            <div className="access-profile-list">{ACCESS_PROFILES.map(profile => {
              const active = accessProfileValue(props.settings.permissionMode) === profile.value
              return <button key={profile.value} type="button" className={`access-profile ${active ? 'active' : ''}`} onClick={() => props.onPatch({ permissionMode: profile.value, reconnect: true })}>
                <span className="access-radio">{active ? <Check size={12} weight="bold" /> : null}</span><span><strong>{profile.label}</strong><small>{profile.description}</small></span>{profile.value === 'bypassPermissions' ? <WarningCircle size={16} /> : null}
              </button>
            })}</div>
            <div className="settings-note"><ShieldCheck size={16} /><span>Grok permission rules remain authoritative. Changing this setting starts the next agent process with the matching native mode.</span></div>
          </SettingsGroup> : null}
          {section === 'models' ? <>
            <SettingsGroup title="xAI account">
              <div className="account-card"><div className="account-mark"><RinoLogo size={20} /></div><div><strong>Rino account</strong><small>{accountConnected ? `Verified through ${props.snap.runtime.authMethod || 'auth.x.ai'}` : credentialPresent ? props.snap.runtime.authError || 'Credential saved; ACP verification is required' : 'Sign in with xAI or continue with Google'}</small></div><span className={`connection-pill ${accountConnected ? 'connected' : ''}`}>{accountConnected ? 'Connected' : credentialPresent ? 'Not verified' : 'Not connected'}</span></div>
              <div className="inline-actions">
                {!accountConnected ? <button type="button" className="primary-button" onClick={() => void beginXaiSignIn()}>{credentialPresent ? 'Re-authenticate and reconnect' : 'Sign in with xAI'}</button> : null}
                {credentialPresent ? <button type="button" className="secondary-button" onClick={async () => { if (!window.confirm('Sign out of the local runtime account?')) return; const result = await gw.logoutXai() as { ok: boolean; error?: string }; if (!result.ok) props.onNotify(result.error || 'Could not sign out') }}>Sign out</button> : null}
                <button type="button" className="text-button" onClick={() => void gw.refreshRuntime()}>Refresh status</button>
              </div>
            </SettingsGroup>
            <SettingsGroup title={t('Popular providers')}>
              <div className="provider-quick-grid">{(['mimo', 'kimi', 'glm', 'qwen'] as GrokProviderKind[]).map(kind => <button key={kind} type="button" onClick={() => beginProvider(undefined, kind)}><span className={`provider-monogram provider-${kind}`}>{kind === 'mimo' ? 'M' : kind === 'kimi' ? 'K' : kind === 'glm' ? 'G' : 'Q'}</span><span><strong>{PROVIDER_PRESETS[kind].name}</strong><small>{kind === 'mimo' ? 'Xiaomi' : kind === 'kimi' ? 'Moonshot AI' : kind === 'glm' ? 'Zhipu AI' : 'Alibaba Cloud'}</small></span><Plus size={14} /></button>)}</div>
            </SettingsGroup>
            <SettingsGroup title={t('Custom providers')} action={<button type="button" className="secondary-button compact" onClick={() => beginProvider()}><Plus size={13} />{t('Add provider')}</button>}>
              {(props.snap.modelProviders ?? []).length ? <div className="provider-list">{(props.snap.modelProviders ?? []).map(provider => <div key={provider.id} className="provider-card"><div className="provider-icon"><Cloud size={17} /></div><div><strong>{provider.name}</strong><small>{provider.credentialIssue || `${provider.models.length} model${provider.models.length === 1 ? '' : 's'} · ${provider.hasApiKey ? 'API key saved' : 'No API key'} · ${provider.apiBackend}`}</small></div><span className={`connection-pill ${provider.enabled && !provider.credentialIssue ? 'connected' : ''}`}>{provider.credentialIssue ? 'Needs key' : provider.enabled ? 'Enabled' : 'Disabled'}</span><button type="button" className="icon-button" onClick={() => beginProvider(provider)} title={`Edit ${provider.name}`}><CaretRight size={15} /></button></div>)}</div> : <div className="settings-empty"><Brain size={22} /><strong>No custom providers</strong><span>Add OpenAI, Anthropic, Gemini, MiMo, Kimi, GLM, Qwen, or another compatible endpoint.</span></div>}
              <div className="settings-note"><Key size={16} /><span>API keys are stored only in the local runtime configuration. Saved keys remain masked and are never returned to the interface in plaintext.</span></div>
            </SettingsGroup>
          </> : null}
          {section === 'integrations' ? <div className="settings-section settings-cards">
            <button type="button" className="settings-card" onClick={() => props.onOpenIntegration('skills')}><Brain size={18} /><span><strong>Skills</strong><small>{props.snap.skills?.length ?? 0} discovered</small></span><CaretRight size={14} /></button>
            <button type="button" className="settings-card" onClick={() => props.onOpenIntegration('mcp')}><PlugsConnected size={18} /><span><strong>MCP servers</strong><small>{props.snap.mcpServers?.length ?? 0} configured</small></span><CaretRight size={14} /></button>
            <button type="button" className="settings-card" onClick={() => props.onOpenIntegration('plugins')}><PuzzlePiece size={18} /><span><strong>Plugins</strong><small>{props.snap.plugins?.length ?? 0} installed</small></span><CaretRight size={14} /></button>
            <button type="button" className="secondary-button settings-refresh" onClick={props.onRefreshIntegrations}><ArrowClockwise size={14} />Refresh discovered integrations</button>
          </div> : null}
          {section === 'application' ? <div className="settings-section settings-cards">
            <div className="runtime-card"><span className={`runtime-dot ${props.snap.runtime.ok ? 'ok' : ''}`} /><div><strong>{props.snap.runtime.ok ? 'Rino is connected' : 'Rino is unavailable'}</strong><small>{props.snap.runtime.version || props.snap.runtime.detail}</small></div></div>
            <div className="runtime-card"><WarningCircle size={17} /><div><strong>{accountConnected ? 'Authentication verified' : credentialPresent ? 'Authentication not verified' : 'Authentication required'}</strong><small>{accountConnected ? `The live ACP session accepted ${props.snap.runtime.authMethod || 'the saved credential'}.` : credentialPresent ? props.snap.runtime.authError || 'Reconnect to verify the saved credential.' : 'Sign in with xAI to continue.'}</small></div></div>
            <div className="core-update-card">
              <div className="core-update-heading"><div><strong>Grok Build kernel</strong><small>{props.snap.coreUpdate.message || 'Rino follows the official Grok Build release channel.'}</small></div><span className={`connection-pill ${props.snap.coreUpdate.updateAvailable ? '' : 'connected'}`}>{coreUpdateBusy ? props.snap.coreUpdate.status : props.snap.coreUpdate.updateAvailable ? 'Update available' : 'Up to date'}</span></div>
              <div className="core-version-row"><span><small>Current</small><strong>{props.snap.coreUpdate.currentVersion || extractVersionLabel(props.snap.runtime.version) || 'Unknown'}</strong></span><CaretRight size={14} /><span><small>Latest</small><strong>{props.snap.coreUpdate.latestVersion || 'Check required'}</strong></span></div>
              <div className="core-update-options">
                <label><span>Release channel</span><select value={props.snap.coreUpdate.channel} disabled={coreUpdateBusy} onChange={event => void configureCoreUpdate({ channel: event.target.value as GrokCoreUpdateChannel })}><option value="stable">Stable</option><option value="alpha">Alpha</option></select></label>
                <Toggle label="Automatic kernel updates" description="When Rino is idle, install verified official releases and reconnect ACP automatically." checked={props.snap.coreUpdate.autoUpdate} onChange={checked => void configureCoreUpdate({ autoUpdate: checked })} />
              </div>
              {props.snap.coreUpdate.error ? <div className="core-update-error"><WarningCircle size={14} />{props.snap.coreUpdate.error}</div> : null}
              <div className="inline-actions core-update-actions"><button type="button" className="secondary-button" disabled={coreUpdateBusy} onClick={() => void checkCoreUpdate()}>{props.snap.coreUpdate.status === 'checking' ? <SpinnerGap size={14} className="spin" /> : <ArrowClockwise size={14} />}Check for updates</button><button type="button" className="primary-button" disabled={coreUpdateBusy || !props.snap.coreUpdate.updateAvailable || props.snap.busy} onClick={() => void updateCore()}>{props.snap.coreUpdate.status === 'updating' || props.snap.coreUpdate.status === 'restarting' ? <SpinnerGap size={14} className="spin" /> : <DownloadSimple size={14} />}Update now</button></div>
            </div>
            <button type="button" className="secondary-button settings-refresh" onClick={props.onOpenGrokHome}><FolderOpen size={14} />Open Grok configuration folder</button>
          </div> : null}
          {section === 'shortcuts' ? <SettingsGroup title="Workbench">
            <ShortcutRow label="New task" keys="Ctrl N" />
            <ShortcutRow label="Show or hide sidebar" keys="Ctrl B" />
            <ShortcutRow label="Show or hide workspace" keys="Ctrl J" />
            <ShortcutRow label="Open settings" keys="Ctrl ," />
            <ShortcutRow label="Cancel or close" keys="Esc" />
            <ShortcutRow label="Send multiline prompt" keys={props.settings.enterToSend ? 'Enter' : 'Ctrl Enter'} />
          </SettingsGroup> : null}
        </div>
        {providerDraft ? <ProviderEditor language={props.settings.language} provider={providerDraft} saving={providerSaving} testing={providerTesting} testResult={providerTestResult} onChange={provider => { setProviderDraft(provider); setProviderTestResult(null) }} onKind={changeProviderKind} onCancel={() => { setProviderDraft(null); setEditingProviderId(null); setProviderTestResult(null) }} onSave={() => void saveProvider()} onTest={() => void testProvider()} onDelete={editingProviderId ? () => { const provider = props.snap.modelProviders!.find(item => item.id === editingProviderId); if (!provider) return; void removeProvider(provider).then(() => { setProviderDraft(null); setEditingProviderId(null); setProviderTestResult(null) }) } : undefined} /> : null}
      </section>
    </div>
  )
}

function SettingsGroup(props: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="settings-section settings-group"><div className="settings-group-heading"><h3>{props.title}</h3>{props.action}</div>{props.children}</section>
}

function NumberSetting(props: { label: string; description: string; value: number; onChange: (value: number) => void }) {
  return <div className="settings-choice-row"><div><strong>{props.label}</strong><small>{props.description}</small></div><label className="number-input"><input type="number" min={11} max={18} value={props.value} onChange={event => props.onChange(Number(event.target.value))} /><span>px</span></label></div>
}

function ShortcutRow(props: { label: string; keys: string }) {
  return <div className="shortcut-row"><span>{props.label}</span><kbd>{props.keys}</kbd></div>
}

function ProviderEditor(props: {
  language: UiLanguage
  provider: GrokModelProviderInput
  saving: boolean
  testing: boolean
  testResult: GrokModelProviderTestResult | null
  onChange: (provider: GrokModelProviderInput) => void
  onKind: (kind: GrokProviderKind) => void
  onCancel: () => void
  onSave: () => void
  onTest: () => void
  onDelete?: () => void
}) {
  const label = (english: string, simplifiedChinese: string) => props.language === 'zh-CN' ? simplifiedChinese : english
  const showingSavedKey = Boolean(props.provider.hasApiKey && props.provider.apiKey === undefined)
  const updateModel = (index: number, patch: Partial<GrokProviderModel>) => props.onChange({
    ...props.provider,
    models: props.provider.models.map((model, modelIndex) => modelIndex === index ? { ...model, ...patch } : model),
  })
  const removeModel = (index: number) => props.onChange({ ...props.provider, models: props.provider.models.filter((_, modelIndex) => modelIndex !== index) })
  const addModel = () => props.onChange({ ...props.provider, models: [...props.provider.models, { id: '', name: '', inputWindow: 184000, outputWindow: 16000 }] })
  return <div className="provider-editor-overlay"><div className="provider-editor">
    <header><div><h3>{props.onDelete ? `${label('Edit', '编辑')} ${props.provider.name}` : label('Add model provider', '添加模型提供商')}</h3><p>{label('Rino uses these values to create native custom model entries.', 'Rino 会使用这些设置创建本地模型条目。')}</p></div><button type="button" className="icon-button" onClick={props.onCancel}><X size={16} /></button></header>
    <div className="provider-form-grid">
      <label className="form-field">{label('Provider', '提供商')}<select value={props.provider.kind} onChange={event => props.onKind(event.target.value as GrokProviderKind)}>{Object.entries(PROVIDER_PRESETS).map(([id, preset]) => <option key={id} value={id}>{preset.name}</option>)}</select></label>
      <label className="form-field">{label('Configuration ID', '配置 ID')}<input value={props.provider.id} disabled={Boolean(props.onDelete)} onChange={event => props.onChange({ ...props.provider, id: event.target.value })} placeholder="openai" /></label>
      <label className="form-field span-2">{label('Display name', '显示名称')}<input value={props.provider.name} onChange={event => props.onChange({ ...props.provider, name: event.target.value })} /></label>
      <label className="form-field span-2">Base URL<input value={props.provider.baseUrl} onChange={event => props.onChange({ ...props.provider, baseUrl: event.target.value })} placeholder="https://api.example.com/v1" /></label>
      <label className="form-field">{label('API protocol', 'API 协议')}<select value={props.provider.apiBackend} onChange={event => props.onChange({ ...props.provider, apiBackend: event.target.value as GrokApiBackend })}><option value="chat_completions">Chat Completions</option><option value="responses">Responses API</option><option value="messages">Anthropic Messages</option></select></label>
      <label className="form-field">API key<div className="api-key-input-row"><input type="password" value={showingSavedKey ? STORED_API_KEY_MASK : props.provider.apiKey || ''} readOnly={showingSavedKey} onChange={event => props.onChange({ ...props.provider, apiKey: event.target.value })} placeholder="sk-..." autoComplete="new-password" />{showingSavedKey ? <button type="button" className="secondary-button compact" onClick={() => props.onChange({ ...props.provider, apiKey: '' })}>{label('Replace', '更换')}</button> : null}</div></label>
      <div className="form-field span-2 provider-models-field">
        <div className="provider-models-heading"><span>{label('Models', '模型')} <small>{label('Configure each model and its context budget.', '分别设置模型及其上下文预算。')}</small></span><button type="button" className="secondary-button compact" onClick={addModel}><Plus size={13} />{label('Add model', '添加模型')}</button></div>
        <div className="provider-models-list">{props.provider.models.map((model, index) => {
          const legacyTotal = model.contextWindow || 0
          const inputWindow = model.inputWindow ?? (legacyTotal ? Math.max(1024, legacyTotal - (model.outputWindow || 0)) : undefined)
          const outputWindow = model.outputWindow
          return <div className="provider-model-row" key={`${model.id}-${index}`}>
            <label>{label('Model ID', '模型 ID')}<input value={model.id} onChange={event => updateModel(index, { id: event.target.value })} placeholder="model-id" /></label>
            <label>{label('Display name', '显示名称')}<input value={model.name || ''} onChange={event => updateModel(index, { name: event.target.value })} placeholder={label('Model name', '模型名称')} /></label>
            <fieldset className="context-window-fields"><legend>{label('Context window', '上下文窗口')}</legend><label><span>{label('Input', '输入')}</span><input type="number" min={1024} step={1024} value={inputWindow || ''} onChange={event => updateModel(index, { inputWindow: Number(event.target.value) || undefined, contextWindow: undefined })} placeholder="184000" /></label><label><span>{label('Output', '输出')}</span><input type="number" min={1024} step={1024} value={outputWindow || ''} onChange={event => updateModel(index, { outputWindow: Number(event.target.value) || undefined, contextWindow: undefined })} placeholder="16000" /></label></fieldset>
            <button type="button" className="icon-button danger provider-model-remove" onClick={() => removeModel(index)} title="Remove model"><Trash size={15} /></button>
          </div>
        })}{!props.provider.models.length ? <div className="provider-model-empty">No models yet. Add one to continue.</div> : null}</div>
      </div>
      <Toggle label={label('Enabled', '启用')} description={label("Include these models in Rino's catalog.", '将这些模型加入 Rino 的模型列表。')} checked={props.provider.enabled} onChange={checked => props.onChange({ ...props.provider, enabled: checked })} />
      {props.testResult ? <div className={`provider-test-result span-2 ${props.testResult.ok ? 'success' : 'error'}`}>
        {props.testResult.ok ? <CheckCircle size={18} weight="fill" /> : <WarningCircle size={18} weight="fill" />}
        <span><strong>{props.testResult.ok ? label('Connection successful', '联通成功') : label('Connection failed', '联通失败')}</strong><small>{props.testResult.message}{props.testResult.detail ? ` · ${props.testResult.detail}` : ''}</small></span>
        {typeof props.testResult.latencyMs === 'number' ? <em>{props.testResult.latencyMs} ms</em> : null}
      </div> : null}
    </div>
    <div className="modal-actions"><div className="provider-editor-actions-left">{props.onDelete ? <button type="button" className="text-button danger" onClick={props.onDelete} disabled={props.saving || props.testing}>{label('Remove provider', '移除提供商')}</button> : null}<button type="button" className="secondary-button provider-test-button" onClick={props.onTest} disabled={props.saving || props.testing || !props.provider.baseUrl.trim() || !props.provider.models.some(model => model.id.trim())}>{props.testing ? <SpinnerGap size={14} className="spin" /> : <PlugsConnected size={14} />}{props.testing ? label('Testing...', '测试中…') : label('Test connection', '联通测试')}</button></div><button type="button" className="secondary-button" onClick={props.onCancel} disabled={props.testing}>{label('Cancel', '取消')}</button><button type="button" className="primary-button" onClick={props.onSave} disabled={props.saving || props.testing}>{props.saving ? label('Saving...', '保存中…') : label('Save provider', '保存提供商')}</button></div>
  </div></div>
}

function Toggle(props: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="toggle-row"><span><strong>{props.label}</strong><small>{props.description}</small></span><input type="checkbox" checked={props.checked} onChange={event => props.onChange(event.target.checked)} /><span className="toggle-track"><span /></span></label>
  )
}

function PermissionReview(props: { prompt: PermissionPrompt; onResolve: (optionId: string | null) => void }) {
  const normalized = (value?: string) => (value || '').toLowerCase().replace(/[\s-]+/g, '_')
  const isReject = (option: PermissionPrompt['options'][number]) => /reject|deny|cancel/.test(`${normalized(option.kind)} ${normalized(option.optionId)} ${normalized(option.name)}`)
  const isPersistent = (option: PermissionPrompt['options'][number]) => /always|session|command_always|all_edits/.test(`${normalized(option.kind)} ${normalized(option.optionId)} ${normalized(option.name)}`)
  const approvals = props.prompt.options.filter(option => !isReject(option))
  const allowOnce = approvals.find(option => /once|allow_once|yes$/.test(`${normalized(option.kind)} ${normalized(option.optionId)} ${normalized(option.name)}`)) ?? approvals.find(option => !isPersistent(option))
  const persistent = approvals.filter(isPersistent)
  const preferredPersistent = persistent.find(option => /command|edit/.test(`${normalized(option.optionId)} ${normalized(option.name)}`)) ?? persistent[0]
  const reject = props.prompt.options.find(isReject)
  return <Modal title="Approval required" icon={<ShieldCheck size={19} weight="fill" />} wide>
    <div className="permission-request-copy"><span className="permission-tool">{props.prompt.toolName || 'Rino'}</span><h3>{props.prompt.title}</h3>{props.prompt.detail ? <pre>{props.prompt.detail}</pre> : null}</div>
    <div className="approval-grid">
      <button type="button" disabled={!allowOnce} onClick={() => props.onResolve(allowOnce?.optionId ?? null)}><span className="approval-number">1</span><span><strong>{allowOnce?.name || 'Allow once'}</strong><small>Approve only this action. Grok will ask again next time.</small></span><CaretRight size={15} /></button>
      <button type="button" disabled={!preferredPersistent} onClick={() => props.onResolve(preferredPersistent?.optionId ?? null)}><span className="approval-number">2</span><span><strong>{preferredPersistent?.name || 'Always allow'}</strong><small>Remember a broader permission offered by Grok for this project or session.</small></span><CaretRight size={15} /></button>
      <button type="button" className="reject" onClick={() => props.onResolve(reject?.optionId ?? null)}><span className="approval-number">3</span><span><strong>{reject?.name || 'Deny'}</strong><small>Do not run this action. Grok can choose a safer approach.</small></span><CaretRight size={15} /></button>
    </div>
    {persistent.length > 1 ? <details className="approval-more"><summary>Other approval scopes</summary><div>{persistent.filter(option => option.optionId !== preferredPersistent?.optionId).map(option => <button key={option.optionId} type="button" className="secondary-button" onClick={() => props.onResolve(option.optionId)}>{option.name}</button>)}</div></details> : null}
  </Modal>
}

function Modal(props: { title: string; icon: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="surface-overlay blocking"><section className={`modal-panel ${props.wide ? 'wide' : ''}`}><header><div className="modal-icon">{props.icon}</div><h2>{props.title}</h2></header>{props.children}</section></div>
  )
}

function extractVersionLabel(value?: string): string | undefined {
  return value?.match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/)?.[1]
}

function AboutDialog(props: { onClose: () => void }) {
  return (
    <div className="about-overlay" role="presentation" onMouseDown={event => { if (event.currentTarget === event.target) props.onClose() }}>
      <section className="about-dialog" role="dialog" aria-modal="true" aria-labelledby="about-title">
        <header>
          <div><RinoLogo size={18} /><span>About Rino</span></div>
          <button type="button" className="about-close" onClick={props.onClose} title="Close About"><X size={18} /></button>
        </header>
        <div className="about-content">
          <div className="about-mark" aria-hidden="true"><RinoLogo size={96} /></div>
          <h2 id="about-title">Rino</h2>
          <p>Powered by Jerry Lee</p>
          <p>Version 0.1.0</p>
          <p className="about-release">Released July 29, 2026</p>
          <p>© Jerry Lee</p>
        </div>
        <footer>
          <button type="button" className="about-confirm" onClick={props.onClose} autoFocus>OK</button>
        </footer>
      </section>
    </div>
  )
}

function relativeTime(value?: string): string {
  if (!value) return ''
  const diff = Math.max(0, Date.now() - new Date(value).getTime())
  if (diff < 60_000) return 'now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
  return `${Math.floor(diff / 86_400_000)}d`
}

function samePath(left: string, right: string): boolean {
  const normalize = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return normalize(left) === normalize(right)
}

function projectContainsWorkspace(project: WorkspaceProject, workspace: string): boolean {
  return samePath(projectWorkspaceRoot(project), workspace)
}

function projectWorkspaceRoot(project: WorkspaceProject): string {
  return project.workspaceRoot || project.folders[0] || ''
}

function pathBase(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.at(-1) ?? path
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatDetails(details: unknown): string {
  if (details == null) return ''
  if (typeof details === 'string') return details
  try { return JSON.stringify(details, null, 2) } catch { return String(details) }
}

function accessProfileValue(mode: GrokPermissionMode): GrokPermissionMode {
  if (mode === 'bypassPermissions') return 'bypassPermissions'
  if (mode === 'auto') return 'auto'
  return 'default'
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<App />)
