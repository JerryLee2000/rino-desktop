# Grok Build 专用 Codex 风格 GUI 开发方案

> 版本：V1.0  
> 产品方向：基于官方 Grok Build Runtime 开发独立桌面 GUI  
> 核心原则：**只重做界面，不重写 Grok Build 的 Agent 内核**  
> UI 方向：**Codex App 风格的任务型 AI 开发工作台**

---

## 1. 项目目标

开发一款独立桌面 Agent 应用，以 **Grok Build** 作为唯一 Agent Runtime。

产品不重新实现：

- Agent Loop
- System Prompt
- Context Engine
- Tool System
- Skills
- Plugins
- Hooks
- MCP
- Subagents
- Sandbox
- Permissions
- Session Runtime

而是直接复用官方 Grok Build，并在其上构建一套现代化桌面 GUI。

最终结构：

```text
┌─────────────────────────────────────────────┐
│             Grok Workbench GUI              │
│          Codex App 风格桌面工作台            │
├─────────────────────────────────────────────┤
│ Tasks / Sessions / Files / Artifacts        │
│ Plan / Changes / Terminal / Agents          │
│ Skills / Plugins / MCP / Hooks / Worktree   │
├─────────────────────────────────────────────┤
│          Grok Build Integration Layer       │
│                                             │
│       ACP + CLI + Config + Filesystem        │
├─────────────────────────────────────────────┤
│            Official Grok Build              │
│                                             │
│ Agent Runtime / Tools / Skills / MCP        │
│ Plugins / Hooks / Subagents / Sandbox       │
└─────────────────────────────────────────────┘
```

产品的目标不是“调用 Grok 模型”。

而是：

> **完整保留 Grok Build Agent 的能力，只把官方 TUI 升级成 Codex 风格 GUI。**

---

# 2. 核心设计原则

## 2.1 Grok Build 是唯一真相源

GUI 不重新实现 Agent 能力。

必须保持：

```text
模型推理              → Grok Build
上下文管理            → Grok Build
工具选择              → Grok Build
文件修改              → Grok Build
Shell                 → Grok Build
Web Search            → Grok Build
Skills                → Grok Build
MCP                   → Grok Build
Plugins               → Grok Build
Hooks                 → Grok Build
Subagents             → Grok Build
Permission            → Grok Build
Sandbox               → Grok Build
Session               → Grok Build
```

GUI 负责：

```text
展示
交互
任务管理
文件预览
Diff UI
Terminal UI
Plan UI
配置管理
扩展管理
Agent 状态可视化
```

---

## 2.2 不重新实现 Agent Loop

禁止采用：

```text
Grok API
   +
自建 Agent Loop
   +
自建 Tools
```

这会使产品变成：

```text
Grok 模型 + 自研 Agent
```

而不再是 Grok Build。

正确结构：

```text
GUI
 ↓
官方 grok Agent Runtime
 ↓
模型 / Tools / Context / Skills / MCP
```

---

# 3. 集成架构

采用三通道设计：

```text
                   Grok Workbench
                         │
        ┌────────────────┼────────────────┐
        │                │                │
       ACP              CLI          Config/FS
        │                │                │
实时 Agent 会话       管理类功能       状态/配置发现
```

---

# 4. ACP 通道

官方入口：

```bash
grok agent stdio
```

ACP 主要负责实时 Agent 生命周期。

## ACP 负责

- 创建 Session
- 恢复 Session
- 用户 Prompt
- Streaming 输出
- Thinking 状态
- Tool Call
- Tool Result
- File Change
- Diff
- Permission Request
- Agent 状态
- 中断任务
- Session 完成
- Error

结构：

```text
React GUI
   ↓
Tauri Backend
   ↓
Grok ACP Client
   ↓ stdin/stdout
grok agent stdio
```

---

# 5. CLI 通道

ACP 不一定暴露 Grok Build 所有管理能力，因此增加官方 CLI 管理通道。

需要封装以下能力：

```bash
grok inspect --json

grok models

grok mcp list
grok mcp add
grok mcp remove
grok mcp doctor

grok plugin list
grok plugin install
grok plugin uninstall
grok plugin update
grok plugin enable
grok plugin disable
grok plugin details
grok plugin validate

grok plugin marketplace list
grok plugin marketplace add
grok plugin marketplace remove
grok plugin marketplace update

grok sessions list
grok sessions search
grok sessions delete

grok export
grok import

grok memory clear

grok worktree list
grok worktree show
grok worktree rm
grok worktree gc

grok dashboard

grok update
grok version
```

GUI 将这些命令封装为可视化页面。

---

# 6. Config / Filesystem 通道

用于读取 Grok Build 已发现的：

- Skills
- Plugins
- Hooks
- MCP
- Rules
- User Config
- Project Config

优先使用：

```bash
grok inspect --json
```

不要自行猜测 Grok Build 实际加载了哪些配置。

GUI 可读取：

```text
~/.grok/

项目/.grok/
```

但必须：

> 官方 CLI / Runtime 的发现结果优先于 GUI 自己扫描结果。

---

# 7. Codex 风格整体 GUI

主界面不是传统 IDE。

采用：

> **任务驱动 + Agent 会话 + Workspace + Changes**

布局：

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Grok Workbench            Project: my-project              Settings ⚙ │
├──────────────────┬──────────────────────────────────┬───────────────────┤
│                  │                                  │                   │
│  + New Task      │                                  │      Context      │
│                  │          Agent Workspace         │                   │
│  Tasks           │                                  │ Model             │
│                  │  Build login page                │ grok-build        │
│  ● Login bug     │                                  │                   │
│    API refactor  │  Grok                           │ Reasoning          │
│    Data analysis │  I'll inspect the repository... │ High              │
│                  │                                  │                   │
│  Sessions        │  ▼ Read src/auth.rs             │ Plan              │
│                  │  ✓ Completed                    │ ✓ Inspect         │
│  Skills          │                                  │ ● Modify          │
│  Extensions      │  ▼ Edit src/auth.rs             │ ○ Test            │
│                  │                                  │                   │
│                  │  ▼ Run cargo test               │ Changes           │
│                  │                                  │ M auth.rs         │
│                  │                                  │ M token.rs        │
├──────────────────┴──────────────────────────────────┴───────────────────┤
│       Ask Grok to build, analyze, research, modify or create...    ↑   │
├─────────────────────────────────────────────────────────────────────────┤
│ Terminal │ Changes │ Problems │ Agents │ Logs                           │
└─────────────────────────────────────────────────────────────────────────┘
```

---

# 8. 首页设计

参考 Codex 的任务型首页。

```text
┌────────────────────────────────────────────────────────────┐
│                                                            │
│                        Grok Build                           │
│                                                            │
│             What do you want to build today?               │
│                                                            │
│       ┌────────────────────────────────────────┐           │
│       │ Ask Grok to do anything...             │           │
│       │                                        │           │
│       │ + Attach                 Model     ↑    │           │
│       └────────────────────────────────────────┘           │
│                                                            │
│       Analyze project     Build feature                    │
│       Fix bug             Analyze data                     │
│       Create skill        Research                         │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

支持：

- 文件拖入
- 文件夹拖入
- 图片
- Prompt
- @文件
- Slash Command
- 模型选择
- Reasoning Effort
- Permission Mode

---

# 9. 左侧栏

采用 Codex 风格轻量任务导航。

```text
+ New Task

Tasks
---------
● 登录问题
  Excel分析
  API开发
  Skill开发

Sessions
Skills
Extensions
Worktrees

---------
Settings
```

不默认展示完整 IDE 文件树。

文件树在任务内按需展开。

---

# 10. Task 模型

GUI 自己维护 Product Task。

但 Grok Build Session 仍为真正 Agent Session。

```ts
interface Task {
  id: string
  title: string

  workspace: string

  grokSessionId?: string

  status:
    | "idle"
    | "running"
    | "waiting_permission"
    | "completed"
    | "failed"

  createdAt: string
  updatedAt: string
}
```

映射：

```text
GUI Task
   ↓
Grok Session
```

不要把对话复制到自己实现的 Agent Runtime。

GUI 数据库保存：

- Session ID
- Task 名称
- Workspace
- UI 状态
- Artifact 索引

真实 Agent 历史仍优先由 Grok Session 管理。

---

# 11. 中央 Agent Workspace

Agent 消息不是传统聊天气泡堆叠。

采用 Codex 风格“任务时间线”。

```text
You
实现登录 Token 自动刷新。

Grok
I'll inspect the authentication flow.

▼ Read
  src/auth.rs
  src/token.rs

Finding
Token expiration is detected, but refresh isn't called.

▼ Edit
  src/auth.rs

▼ Terminal
  cargo test auth

✓ Tests passed

Summary
Implemented token refresh and added regression tests.
```

工具调用默认折叠。

点击展开查看完整细节。

---

# 12. Tool Card 统一设计

所有工具统一转成 UI Card。

```ts
interface ToolCard {
  id: string
  type: string

  title: string
  status:
    | "pending"
    | "running"
    | "success"
    | "failed"
    | "waiting"

  summary?: string
  details?: unknown

  startedAt?: number
  completedAt?: number
}
```

例如：

```text
✓ Read
  src/main.rs
  284 lines
```

```text
● Terminal
  cargo test

  Running 14 tests...
```

```text
✓ Search
  "refresh_token"

  7 matches in 4 files
```

---

# 13. Diff / Changes

右侧或底部提供：

```text
Changes
```

页面：

```text
3 files changed

M src/auth.rs
M src/token.rs
A tests/auth_refresh.rs
```

点击：

```diff
- return Err(AuthError::Expired)
+ token = refresh_token(token).await?
```

支持：

- 文件级 Diff
- Hunk Diff
- Side-by-side
- Unified
- Open file
- Revert（若 Grok/版本控制能力允许）
- Approval

不自行篡改 Agent 的审批机制。

---

# 14. Plan Mode

必须适配 Grok Build 原生 Plan Mode。

不是给 Prompt 加：

```text
请先做计划
```

而是让 Grok Runtime 真正进入原生 Plan 模式。

GUI：

```text
Plan

1. Inspect authentication flow
2. Add token refresh
3. Add tests
4. Run test suite

[Approve]
[Request Changes]
[Cancel]
```

Plan 状态：

```text
Drafting
Ready for Review
Approved
Executing
Completed
```

必须保留 Grok Build 原有 Edit Gate 行为。

---

# 15. Permission UI

权限请求必须是高优先级 UI。

例如：

```text
┌──────────────────────────────────────────┐
│ Permission required                      │
│                                          │
│ Grok wants to run:                       │
│                                          │
│ npm install                              │
│                                          │
│ Working directory:                       │
│ D:\project                               │
│                                          │
│ [Deny] [Allow Once] [Always Allow]       │
└──────────────────────────────────────────┘
```

模式支持：

```text
Ask
Auto
Always Approve
```

但最终状态必须与 Grok Build 原生 permission mode 同步。

---

# 16. Terminal

内置 Terminal：

```text
Terminal
```

建议：

```text
xterm.js
```

支持：

- Grok 执行命令输出
- 用户自己的交互 Terminal
- 多 Terminal Tab
- Shell 选择

区分：

```text
Agent Command
```

与：

```text
User Terminal
```

不要混淆。

---

# 17. Files

任务内文件区域：

```text
Files
├─ src
├─ tests
├─ .grok
├─ Cargo.toml
└─ README.md
```

功能：

- 浏览
- 搜索
- 预览
- 打开
- @引用
- 查看修改
- Diff

代码编辑器建议：

```text
Monaco Editor
```

第一版不必做完整 VS Code。

---

# 18. Artifacts

Grok Build 不只用于编码。

产品需要支持：

```text
Excel
CSV
Word
PDF
HTML
图片
数据集
Markdown
代码
```

右侧：

```text
Artifacts

📊 report.xlsx
📄 analysis.docx
📈 chart.png
```

预览：

```text
Excel → 表格预览
CSV   → Data Grid
Word  → HTML/Office Preview
PDF   → PDF Viewer
Image → Image Viewer
HTML  → WebView
```

这能让 Grok Build 也承担办公和数据分析 Agent 的角色。

---

# 19. Skills 页面

必须直接对应 Grok Build 原生 Skills。

```text
Skills

Installed

✓ Data Analysis
✓ DOCX
✓ XLSX
✓ Research
✓ Web Development

Project Skills

+ Create Skill
```

Skill 页面：

```text
名称
来源
路径
说明
Scripts
Resources
是否用户可调用
对应 Slash Command
```

创建 Skill 时仍遵循 Grok Build 原生目录和格式。

不要另外创造一套与 Grok 不兼容的 Skill 格式。

---

# 20. Extensions 页面

统一页面：

```text
Extensions

Skills
Plugins
Hooks
MCP
Marketplace
```

内部调用 Grok 官方能力。

---

# 21. Plugins

GUI 包装：

```bash
grok plugin list
grok plugin install
grok plugin uninstall
grok plugin update
grok plugin enable
grok plugin disable
grok plugin details
grok plugin validate
```

UI：

```text
Plugins

Installed
--------
✓ Office Tools      1.2.0
✓ Python Data       2.0.1

[Marketplace]

Search plugins...
```

---

# 22. Marketplace

对应：

```bash
grok plugin marketplace ...
```

界面：

```text
Marketplace

Featured
Data
Office
Development
Research

[Install]
```

所有插件安装行为仍交给 Grok CLI。

---

# 23. Hooks

页面：

```text
Hooks

Before Tool Call
After Tool Call
Session Start
Session End

✓ audit-log
✓ format-after-edit
```

GUI 只负责读取/管理配置。

Hooks 实际执行必须仍在 Grok Build。

---

# 24. MCP

调用：

```bash
grok mcp list
grok mcp add
grok mcp remove
grok mcp doctor
```

UI：

```text
MCP Servers

✓ filesystem
✓ postgres
! browser-mcp

[Add Server]

[Doctor]
```

---

# 25. Subagents

底部：

```text
Agents
```

例如：

```text
Main Agent
│
├─ ✓ Search Agent
├─ ● Test Agent
└─ ● Backend Agent
```

状态：

- Started
- Running
- Waiting
- Finished
- Failed

点击查看子 Agent 事件。

不要用 GUI 自己创建一个不同的多 Agent 框架。

---

# 26. Worktree

包装：

```bash
grok worktree list
grok worktree show
grok worktree rm
grok worktree gc
```

UI：

```text
Worktrees

main
feature/auth-refresh
agent/session-123
```

支持：

- Open
- Show
- Remove
- Cleanup

Agent 创建 Worktree 的行为仍由 Grok Build 控制。

---

# 27. Sessions

包装：

```bash
grok sessions list
grok sessions search
grok sessions delete
grok export
grok import
```

GUI：

```text
Sessions

Today
● Authentication bug
● Excel anomaly analysis

Yesterday
● API migration

[Search sessions]
```

支持：

- Resume
- Search
- Rename（若支持）
- Export
- Delete
- Import

---

# 28. Agent Dashboard

可以：

```bash
grok dashboard
```

第一版可直接调用官方 Dashboard。

后续如果数据接口允许，可重新实现 Dashboard 页面：

```text
Agents

Running    3
Waiting    1
Finished  12

CPU / Time / Status
```

不要为了 GUI 而重写后台任务机制。

---

# 29. Model / Reasoning

顶部任务栏：

```text
Model: grok-build ▾
Reasoning: High ▾
Mode: Auto ▾
```

模型列表：

```bash
grok models
```

默认不要擅自：

```text
降 reasoning
换模型
减少上下文
禁用工具
禁用 subagent
```

GUI 设置必须明确显示最终传给 Grok Runtime 的选项。

---

# 30. Slash Commands

提供：

```text
/
```

命令面板。

显示 Grok 原生可用命令，例如：

```text
/plan
/context
/compact
/rewind
/resume
/sessions
/fork
/share
/settings
/skills
/plugins
/hooks
/mcps
```

实际命令列表应通过运行时/官方能力动态获得或同步维护。

用户 Skills 的 Slash Command 也必须显示。

---

# 31. Context

右侧显示：

```text
Context
████████████░░░░░ 68%

Model
grok-build

Current workspace
my-project
```

并提供：

```text
Compact
```

调用 Grok Build 原生上下文压缩逻辑。

不要 GUI 自己裁剪对话历史。

---

# 32. Settings

设置分为：

```text
General
Appearance
Grok Build
Models
Permissions
Sandbox
Skills
Plugins
Hooks
MCP
Notifications
Advanced
```

必须区分：

```text
GUI 设置
```

与：

```text
Grok Build 设置
```

Grok Build 设置最终写入/调用官方支持配置方式。

---

# 33. 自动更新

两套版本：

```text
GUI Version
Grok Build Version
```

分别管理。

检测：

```bash
grok version
grok update --check
```

GUI 不应该私自替换 Grok Build 二进制。

---

# 34. 技术选型

推荐：

```text
Tauri 2
React
TypeScript
Vite
Tailwind CSS
shadcn/ui / Radix UI
Zustand
TanStack Query
SQLite
Monaco Editor
xterm.js
```

架构：

```text
apps/
└─ desktop/

src/
├─ app/
├─ components/
├─ screens/
├─ features/
├─ state/
├─ services/
└─ types/

src-tauri/
├─ src/
│  ├─ grok/
│  │  ├─ acp/
│  │  ├─ cli/
│  │  ├─ config/
│  │  └─ process/
│  │
│  ├─ tasks/
│  ├─ workspace/
│  ├─ artifacts/
│  └─ db/
```

---

# 35. Grok Integration Layer

定义：

```rust
pub struct GrokRuntime {
    acp: AcpClient,
    cli: GrokCli,
    process: ProcessManager,
    config: GrokConfig,
}
```

职责：

```text
AcpClient
→ 实时 Session

GrokCli
→ 管理功能

ProcessManager
→ grok 子进程

GrokConfig
→ 配置/能力发现
```

---

# 36. 前端统一事件

ACP 转为：

```ts
type GrokEvent =
  | TextDelta
  | Thinking
  | PlanUpdate

  | ToolStarted
  | ToolUpdated
  | ToolCompleted

  | TerminalOutput

  | FileRead
  | FileChanged

  | PermissionRequested

  | SubagentStarted
  | SubagentUpdated
  | SubagentCompleted

  | ArtifactCreated

  | SessionCompleted

  | RuntimeError
```

前端不直接依赖原始 JSON-RPC 格式。

这样上游 ACP 改动时只修改 Adapter。

---

# 37. 能力发现

启动时：

```text
1. grok version
2. grok inspect --json
3. grok models
4. 初始化 ACP
5. 获取 ACP capability
```

生成：

```ts
interface GrokCapabilities {
  plan: boolean
  tools: boolean
  permissions: boolean
  diff: boolean

  skills: boolean
  plugins: boolean
  hooks: boolean
  mcp: boolean

  subagents: boolean
  worktrees: boolean
  dashboard: boolean
}
```

GUI 根据能力动态显示页面。

避免未来 Grok Build 改动导致 UI 强依赖旧版本。

---

# 38. 兼容策略

Grok Build 是持续更新的项目。

必须建立：

```text
Runtime Compatibility Layer
```

维护：

```text
Grok Build Version
        ↓
Capability Detection
        ↓
Adapter
        ↓
GUI
```

而不是：

```text
固定假设 Grok 0.x.x 的行为
```

---

# 39. 安全原则

## 默认不改变 Grok 安全模型

GUI 不绕过：

- Permission
- Sandbox
- Deny Rules
- Hooks
- Project Rules

GUI 只提供更友好的审批界面。

---

# 40. 第一版 MVP

V0.1 只实现：

```text
桌面壳
Grok检测
Grok登录状态
ACP启动
New Task
Session
Prompt
Streaming
Tool Card
Permission
Files
Diff
Terminal
Task History
```

目标：

> 替代官方 TUI 完成基本日常使用。

---

# 41. V0.2

加入：

```text
Codex风格首页
Artifacts
文件预览
Model
Reasoning
Context
Plan Mode
Session Resume
```

---

# 42. V0.3

加入：

```text
Skills
Plugins
Hooks
MCP
Marketplace
```

此版本开始覆盖 Grok Build 的完整扩展体系。

---

# 43. V0.4

加入：

```text
Subagents
Agent Dashboard
Worktree
Git
复杂 Diff
Session Search
Export / Import
```

---

# 44. V1.0

目标：

> **Grok Build Desktop GUI**

完整覆盖：

```text
Agent
Session
Plan
Permissions
Files
Terminal
Diff
Git
Worktree
Subagents
Skills
Plugins
Hooks
MCP
Marketplace
Memory
Context
Artifacts
Dashboard
Models
Settings
```

---

# 45. UI 体验目标

最终不是：

```text
VS Code + Chat Panel
```

也不是：

```text
ChatGPT + Terminal
```

而是：

> **Codex App 风格的 Agent 工作台。**

核心体验：

```text
任务
↓
Agent 自主执行
↓
用户只在关键节点介入
↓
Changes / Artifacts
↓
完成
```

---

# 46. 首页最终效果

```text
┌─────────────────────────────────────────────────────────────┐
│ ☰ Grok Workbench                            ⚙              │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│                         Grok Build                          │
│                                                             │
│                 What do you want to build?                  │
│                                                             │
│        ┌─────────────────────────────────────────┐          │
│        │ Ask Grok to do anything...              │          │
│        │                                         │          │
│        │ + Attach     grok-build / High     ↑    │          │
│        └─────────────────────────────────────────┘          │
│                                                             │
│   Analyze Data     Fix Bug        Build Feature             │
│   Research         Create Skill   Analyze Project           │
│                                                             │
│                                                             │
│ Recent Tasks                                                │
│ ● Authentication refresh                                   │
│ ● Sales anomaly analysis                                   │
│ ● Build Excel reporting skill                              │
└─────────────────────────────────────────────────────────────┘
```

---

# 47. 任务页最终效果

```text
┌─────────────────────────────────────────────────────────────────────┐
│ Authentication refresh                         grok-build | High   │
├───────────────┬───────────────────────────────────┬─────────────────┤
│ TASKS         │                                   │ CONTEXT         │
│               │ You                               │                 │
│ ● Auth        │ Fix token refresh                 │ Plan            │
│   Data        │                                   │ ✓ Inspect       │
│   Skill       │ Grok                              │ ● Implement     │
│               │ I'll inspect the auth flow.       │ ○ Test          │
│               │                                   │                 │
│ SKILLS        │ ▼ Read auth.rs                   │ CHANGES         │
│ EXTENSIONS    │                                   │ M auth.rs       │
│ WORKTREES     │ ▼ Edit token.rs                  │ M token.rs      │
│               │                                   │                 │
│               │ ▼ Run tests                      │ AGENTS          │
│               │ ✓ 14 passed                      │ ● Test Agent    │
├───────────────┴───────────────────────────────────┴─────────────────┤
│ Ask Grok...                                                   ↑    │
├─────────────────────────────────────────────────────────────────────┤
│ Terminal │ Changes │ Files │ Problems │ Agents │ Logs              │
└─────────────────────────────────────────────────────────────────────┘
```

---

# 48. 项目开发底线

开发过程中必须遵循：

### 不降低 Grok Build 默认能力

禁止默认：

```text
--no-subagents
--no-memory
--no-plan
低 reasoning
禁用 tools
```

除非用户主动设置。

### 不覆盖 System Prompt

除非确实需要产品级附加指令，并且必须尽量采用非侵入方式。

### 不自行压缩上下文

使用 Grok 原生：

```text
/context
/compact
```

逻辑。

### 不自行执行 Tool

Tool 应由 Grok Build Runtime 调用和控制。

### 不绕过 Permission

GUI 只是新的 Permission Renderer。

### 不重新实现 Skills / Plugins

沿用 Grok Build 标准。

---

# 49. 项目一句话定义

> **Grok Workbench 是 Grok Build 的 Codex 风格开源桌面 GUI，在不改变 Grok Build Agent Runtime 的前提下，将官方 TUI 的会话、工具、计划、权限、Skills、Plugins、MCP、Subagents、Worktree 等能力重新组织成现代化任务型桌面工作台。**

---

# 50. 最终架构结论

```text
              Codex Style GUI
                    │
              Product Layer
                    │
        ┌───────────┴───────────┐
        │                       │
       ACP                     CLI
        │                       │
  实时 Agent Runtime        管理与扩展功能
        │                       │
        └───────────┬───────────┘
                    │
              Official Grok Build
                    │
       ┌────────────┼────────────┐
       │            │            │
     Tools        Skills       Plugins
       │            │            │
      MCP         Hooks       Subagents
       │            │            │
    Sandbox     Worktree      Memory
```

核心原则始终只有一句：

> **GUI 可以彻底重做，但 Grok Build 的大脑、工具、上下文和扩展体系不要重写。**

---

## 51. 官方能力参考

本方案基于当前 Grok Build 官方公开能力设计：

- Grok Build Overview  
  https://docs.x.ai/build/overview

- CLI Reference  
  https://docs.x.ai/build/cli/reference

- Plan Mode  
  https://docs.x.ai/build/features/plan-mode

- Skills, Plugins & Marketplaces  
  https://docs.x.ai/build/features/skills-plugins-marketplaces

- Modes and Commands  
  https://docs.x.ai/build/modes-and-commands

- Settings  
  https://docs.x.ai/build/settings

- Grok Build Open Source Repository  
  https://github.com/xai-org/grok-build

---

## 52. 建议的第一条开发指令

将本方案交给编码 Agent 后，第一阶段不要让它一次写完整项目。

建议第一条任务：

```text
阅读《Grok Build 专用 Codex 风格 GUI 开发方案》。

先不要实现完整产品。

第一阶段仅创建一个 Tauri 2 + React + TypeScript 项目，
实现：

1. Codex 风格首页；
2. 左侧 Task 列表；
3. New Task；
4. 检测本机 grok；
5. 显示 grok version；
6. 启动 grok agent stdio；
7. 建立 ACP Client；
8. 创建 Session；
9. 发送 Prompt；
10. 显示 Streaming Text；
11. 将 Tool Call 渲染为折叠卡片；
12. Permission Request 使用 GUI 弹窗处理；
13. 实现 Cancel；
14. 将 Session ID 与 Task 写入 SQLite。

不要重写 Grok Agent Loop、Tools、Skills、MCP 或 Session Runtime。

完成后运行测试和实际 grok agent stdio 联调，
确认真实 Grok Build 可以通过 GUI 完成一次读取文件和执行终端命令的任务。
```

第一阶段成功以后，再继续：

```text
Plan → Diff → Terminal → Artifacts → Skills → Plugins → MCP → Worktree → Subagents
```

这样最稳。
