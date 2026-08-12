# Grok Workbench — Codex 型功能设计（完善版）

> 版本：V1.1  
> 产品名：**Grok Workbench**  
> 运行时：**仅官方 Grok Build**（`grok agent stdio` + CLI）  
> UI 范式：**OpenAI Codex App 类「任务型 Agent 工作台」**  
> 原则：**只做界面与任务编排，不重写 Agent 内核**

本文在《Grok_Build_Codex_GUI_开发方案.md》之上，按 **Codex Desktop App** 的信息架构与交互范式，补全：

1. 产品定位与体验目标  
2. 信息架构与导航  
3. 核心对象与状态机  
4. 逐屏功能规格  
5. 关键用户流程  
6. 与 Grok Build 的能力映射  
7. 权限 / 安全 / 设置  
8. 非功能需求  
9. 分期与验收标准  

---

## 1. 产品定位（Codex 对齐）

### 1.1 Codex 类产品在解决什么

| Codex 特征 | 含义 | Grok Workbench 对应 |
|---|---|---|
| **Command center for agents** | 不是聊天窗，是 Agent 指挥台 | 全窗工作台，非 IDE 插件 |
| **Task / Thread 优先** | 工作按任务组织，可并行切换 | Product Task ↔ Grok Session |
| **Project 作用域** | 任务挂在项目/工作区上 | Workspace = 本地目录 |
| **长任务可观察** | 工具、计划、变更可审视 | Timeline + Plan + Changes |
| **关键节点人工介入** | 权限/审批，而非全程旁观 | Permission Modal + Plan Approve |
| **并行 Agent** | 多线程/多 worktree | V0.4+ Subagents / Worktree UI |

### 1.2 我们不是什么

| 形态 | 是否采用 |
|---|---|
| VS Code + Chat 侧栏 | ❌ |
| ChatGPT 纯对话 | ❌ |
| 自研 Agent Loop + Grok API | ❌ 严格禁止 |
| 官方 TUI 的皮肤替换 | ❌ 要重做信息架构 |

### 1.3 一句话

> **Grok Workbench = Codex 型桌面工作台 × 官方 Grok Build Runtime。**  
> 用户用「任务」驱动工作；Grok 自主执行；用户在权限、计划、Diff 等关键节点介入；产物与变更可回看。

### 1.4 核心体验闭环（Codex 同构）

```text
选择/创建 Task
    → 描述目标（Prompt / 附件 / @文件）
    → Grok 自主执行（流式 + 工具时间线）
    → 用户仅在 Permission / Plan / Diff 介入
    → Changes + Artifacts 沉淀
    → Task 完成 / 可 Resume
```

---

## 2. 设计原则

### P1. Grok Build 是唯一真相源

模型、上下文、工具、Skills、MCP、Plugins、Hooks、Subagents、Sandbox、Session 历史 **均在 Grok**。

GUI 只负责：展示、交互、任务索引、本地偏好、工作区路径。

### P2. 任务驱动，不是会话堆叠

默认导航单元是 **Task**（产品层），每个 Task 绑定 0..1 个 **Grok Session**。

不把「完整对话库」复制进自研 Agent；历史优先 `session/load` + `grok sessions *`。

### P3. 时间线 > 气泡聊天

中央区域是 **任务时间线**（You / Grok / Tool Card / Plan / Status），不是 IM 气泡瀑布。

### P4. 折叠细节，展开可审计

工具默认折叠摘要；一键展开输入/输出。Diff / Terminal / 日志按需打开。

### P5. 不绕过安全模型

不默认 `--always-approve`；不隐藏 Deny；Permission / Plan Gate 与 Grok 原生行为一致。

### P6. 能力发现驱动 UI

启动时探测 `grok version` / `inspect` / `models` / ACP capabilities，**按能力显示入口**，避免写死版本假设。

---

## 3. 信息架构（IA）

### 3.1 全局布局（三栏 + 底栏）

```text
┌─ Topbar: 产品名 | Project | Model | Reasoning | Mode | Settings ─┐
├─ Left ─┬────────── Center (Agent Workspace) ──────┬─ Right ────┤
│ New    │  Home 或 Task Timeline                   │ Context    │
│ Task   │  + Composer                              │ Plan       │
│ Tasks  │                                          │ Changes    │
│ Sess.  │                                          │ Agents     │
│ Skills │                                          │ Artifacts  │
│ Ext.   │                                          │            │
│ WT     │                                          │            │
├────────┴──────────────────────────────────────────┴────────────┤
│ Bottom: Terminal | Changes | Files | Problems | Agents | Logs  │
└────────────────────────────────────────────────────────────────┘
```

**Codex 对应关系：**

| 区域 | Codex 概念 | 职责 |
|---|---|---|
| Left | Threads / Projects 导航 | 任务与扩展入口 |
| Center | Active agent thread | 执行过程 + 输入 |
| Right | Review / context | 计划、变更、上下文 |
| Bottom | Secondary surfaces | 终端、文件、问题、子 Agent |

### 3.2 导航层级

```text
App
├─ Home（无 active timeline 时）
├─ Task Workspace（有 active task）
│   ├─ Timeline（主）
│   ├─ Changes
│   ├─ Files
│   ├─ Terminal
│   ├─ Plan
│   └─ Agents（subagents）
├─ Sessions（跨任务会话管理）
├─ Skills
├─ Extensions（Plugins / Hooks / MCP / Marketplace）
├─ Worktrees
└─ Settings
```

### 3.3 路由建议（实现无关）

| Route | 页面 |
|---|---|
| `/` | Home |
| `/tasks/:id` | Task Workspace |
| `/sessions` | Sessions browser |
| `/skills` | Skills |
| `/extensions/*` | Plugins / Hooks / MCP / Market |
| `/worktrees` | Worktrees |
| `/settings/*` | Settings |

---

## 4. 核心对象模型

### 4.1 Product Task（GUI 自有）

```ts
interface Task {
  id: string
  title: string
  workspace: string              // 绝对路径
  projectName?: string           // 显示用，默认可取目录名

  grokSessionId?: string         // 官方 Session
  status: TaskStatus

  // UI / 产品扩展
  pinned?: boolean
  labels?: string[]
  lastPromptPreview?: string
  unread?: boolean               // 后台完成未读

  // 运行时提示（不替代 Grok 配置）
  preferredModel?: string
  reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh'
  permissionMode?: 'ask' | 'auto' | 'always_approve'

  createdAt: string
  updatedAt: string
  completedAt?: string
}

type TaskStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'waiting_permission'
  | 'waiting_plan_review'
  | 'completed'
  | 'failed'
  | 'cancelled'
```

### 4.2 Session（Grok 真相）

```ts
interface GrokSessionRef {
  sessionId: string
  workspace: string
  taskId?: string
  title?: string                 // 来自 CLI list 或 Task 标题
  updatedAt?: string
}
```

映射：

```text
1 Task  →  0..1 活跃 Grok Session（可 Resume）
1 Session → 至多绑定 1 Task（可「仅会话、无 Task」从 Sessions 页打开）
```

### 4.3 Timeline / Tool / Plan

```ts
type TimelineItem =
  | { type: 'user'; text: string; attachments?: Attachment[] }
  | { type: 'assistant'; text: string; streaming?: boolean }
  | { type: 'thinking'; text: string; collapsed?: boolean }
  | { type: 'tool'; toolId: string }
  | { type: 'plan'; entries: PlanEntry[] }
  | { type: 'status'; text: string }
  | { type: 'error'; text: string }

interface ToolCard {
  id: string
  type: string          // read | edit | terminal | search | mcp | other
  title: string
  status: 'pending' | 'running' | 'success' | 'failed' | 'waiting'
  summary?: string
  details?: { input?: unknown; output?: unknown }
  paths?: string[]      // 涉及文件，便于点进 Diff
  startedAt?: number
  completedAt?: number
}
```

### 4.4 Change / Artifact

```ts
interface FileChange {
  path: string
  status: 'M' | 'A' | 'D' | 'R' | '?'
  hunks?: DiffHunk[]
}

interface Artifact {
  id: string
  path: string
  kind: 'code' | 'spreadsheet' | 'document' | 'pdf' | 'image' | 'data' | 'other'
  title: string
  createdAt: string
  producedInTaskId?: string
}
```

---

## 5. 状态机

### 5.1 Task 状态机

```text
        create
          │
          ▼
        idle ◄────────────────────────────┐
          │ submit                        │
          ▼                               │
       running ──permission──► waiting_permission
          │                         │ allow/deny
          │◄────────────────────────┘
          ├── plan ready ──► waiting_plan_review
          │                         │ approve
          │◄────────────────────────┘
          ├── success ──► completed
          ├── error ────► failed
          └── cancel ───► cancelled
```

### 5.2 Runtime 连接状态

```text
disconnected → connecting → ready → running → ready
                     │                  │
                     └──► error ◄───────┘
```

UI 必须始终可见 Runtime 状态（Topbar pill）。

### 5.3 Permission 状态

```text
(无) → open(modal, 阻断 Composer) → resolved(allow|deny) → (无)
```

规则：

- Permission 打开时 **禁止发送新 Prompt**
- Esc **不**自动 Deny（防误触）；需明确点 Deny  
- 选项文案 **原样使用 Grok 提供的 option.name**（不擅自改写策略）

---

## 6. 逐屏功能规格

### 6.1 Topbar

| 元素 | 行为 | 数据来源 |
|---|---|---|
| 产品名 | 回 Home | — |
| Project | 显示当前 workspace 名；点击切换目录 | FS dialog + prefs |
| Model | 下拉选择 | `grok models` + 会话参数 |
| Reasoning | Low/Med/High… | CLI / 配置，传入 agent 启动参数 |
| Permission Mode | Ask / Auto / Always | 与 Grok permission mode 同步 |
| Runtime pill | version / offline / auth missing | `grok version` + `~/.grok/auth.json` |
| Settings | 打开设置 | — |

**Codex 对齐：** 顶栏始终回答「我在哪个项目、用什么模型、Agent 是否在跑」。

---

### 6.2 Home（Codex 任务型首页）

**何时显示：** 无 active timeline，或用户点品牌回首页。

**区块：**

1. **标题区**  
   - 「Grok Build」  
   - 「What do you want to build today?」

2. **主 Composer**  
   - 多行输入  
   - Attach（文件/文件夹/图片）  
   - Model / Reasoning 快捷  
   - Send / 运行中 Cancel  

3. **快捷任务芯片**（写入 draft 或直接 New Task + Submit）  
   - Analyze project  
   - Fix bug  
   - Build feature  
   - Analyze data  
   - Create skill  
   - Research  

4. **Recent Tasks**  
   - 最近 N 条，状态点 + 标题 + 相对时间  
   - 点击进入 Task Workspace  

5. **Runtime 提示条**  
   - 未安装 grok / 未 login / 版本过旧  

**交互细节：**

| 操作 | 结果 |
|---|---|
| Enter | 发送（创建 Task 若无 active） |
| Shift+Enter | 换行 |
| 拖入文件 | 进入附件列表，提交时带路径提示 |
| 点芯片 | 填入模板 prompt，聚焦 Composer |
| 空 prompt 发送 | 禁止，Toast |

---

### 6.3 Left：Tasks 导航

**New Task**

- 创建 idle Task，绑定当前 workspace  
- 清空本地 timeline UI（新会话），可选立即 `session/new`  
- 聚焦 Composer  

**Task 列表项展示**

```text
● 标题（单行截断）
  status · 相对时间
  [可选] 最后一句预览
```

状态点颜色：

| status | 颜色语义 |
|---|---|
| running | 强调/动画 |
| waiting_* | 警告 |
| completed | 成功淡色 |
| failed | 危险 |
| idle | 中性 |

**列表操作（右键/菜单）**

- Open  
- Rename  
- Pin  
- Reveal in folder  
- Delete Task（不默认删 Grok session，可勾选「同时 delete session」）  

**次级入口（可折叠）**

- Sessions  
- Skills  
- Extensions  
- Worktrees  
- Settings  

**不做：** 默认整棵 IDE 文件树（Codex 同：文件在任务内按需出现）。

---

### 6.4 Center：Agent Workspace（时间线）

**消息类型渲染**

| 类型 | 表现 |
|---|---|
| User | 右对齐或「You」标签 + 正文 + 附件 chip |
| Assistant | 「Grok」+ 流式正文 + caret |
| Thinking | 默认折叠长思考，可展开 |
| Tool | 折叠卡片，见 6.5 |
| Plan | 内嵌或同步到 Right Plan |
| Status | 次要样式 |
| Error | 危险样式 + 可 Retry |

**滚动**

- 默认钉住底部  
- 用户上翻后取消钉住；显示「↓ Jump to latest」  
- 新 token 到达且未钉住时不抢滚动  

**运行中**

- Top 或 Composer 旁 **Activity strip**：Running · N tools · Cancel  
- 状态同步 Task.status = running  

---

### 6.5 Tool Card（Codex 核心控件）

**默认折叠行：**

```text
✓ Read    src/auth.ts          284 lines     success
● Terminal cargo test          running…
```

**展开：**

- Input / Output（格式化 JSON 或文本）  
- 若含 path → 「Open」/「Show diff」  
- 若 terminal → 「Show in Terminal panel」  

**类型映射（展示层，不重写工具）：**

| Grok tool 语义 | UI type | 图标语义 |
|---|---|---|
| 读文件 | read | 文件 |
| 编辑/写入 | edit | 铅笔 |
| shell | terminal | 终端 |
| 搜索 | search | 放大镜 |
| MCP | mcp | 插头 |
| 其他 | other | 扳手 |

---

### 6.6 Right：Context 栏

**固定分区（可折叠）：**

1. **Model / Reasoning / Mode**（只读当前生效值 + 快捷改）  
2. **Context meter**（若 Grok 暴露；否则占位「来自 Runtime」）+ Compact 按钮（调原生 compact，不自裁历史）  
3. **Plan**  
   - 步骤列表 + 状态  
   - 若 `waiting_plan_review`：Approve / Request changes / Cancel  
4. **Changes**  
   - 文件列表 M/A/D  
   - 点击打开 Diff  
5. **Agents**（Subagents 列表，V0.4）  
6. **Artifacts**（最近产物，V0.2）  

---

### 6.7 Bottom 面板（多 Tab）

| Tab | 内容 | 优先级 |
|---|---|---|
| Terminal | Agent 命令输出流 + 用户交互终端（分栏/分 Tab） | V0.1 可先 Agent 输出；V0.2 xterm 用户终端 |
| Changes | 全局变更列表 + Diff | V0.2 |
| Files | 工作区树 + 预览 + @ 引用 | V0.1 简版 / V0.2 Monaco |
| Problems | 诊断、失败工具、测试失败摘要 | V0.2 |
| Agents | Subagent 树与事件 | V0.4 |
| Logs | ACP/CLI 诊断日志 | V0.1 |

---

### 6.8 Diff / Changes（Codex Review 体验）

**列表**

```text
3 files changed
M src/auth.ts
M src/token.ts
A tests/auth.test.ts
```

**详情**

- Unified / Side-by-side  
- Hunk 导航  
- Open file  
- Copy path  
- Revert（仅当 Git/Grok 支持且用户确认）  

**原则：** Diff 是 **审查面**；真正改文件的是 Grok，不是 GUI 编辑器偷偷写盘。

---

### 6.9 Plan Mode（原生，非「请先写计划」提示词）

| 状态 | UI |
|---|---|
| Drafting | Plan 区骨架屏 / 流式步骤 |
| Ready for Review | 完整步骤 + Approve 操作条 |
| Approved | 步骤进入 Executing |
| Executing | 步骤状态跟随 tool/plan 事件 |
| Completed | 全部完成勾选 |

按钮：

- **Approve** → 向 Grok 传递批准（原生协议/命令，不伪造）  
- **Request Changes** → 附加用户修改意见再继续  
- **Cancel** → 取消计划回合  

---

### 6.10 Permission UI（最高优先级）

模态 + 可选非模态队列（多权限时队列化）。

```text
Permission required
Grok wants to: <title from runtime>
Working directory: <workspace>

[Deny]  [options from Grok...]
```

**模式（与 Grok 同步）：**

| Mode | 行为 |
|---|---|
| Ask | 每次弹窗 |
| Auto | 低风险自动（仅当 Grok 支持且用户显式开启） |
| Always Approve | 对应官方 always-approve，**必须二次确认开启** |

---

### 6.11 Sessions 页

数据：`grok sessions list/search` + 本地 Task 绑定。

功能：

- 按时间分组（Today / Yesterday / Earlier）  
- Search  
- Resume → 打开/创建 Task 并 `session/load`  
- Delete / Export / Import  
- 显示是否已绑定 Task  

---

### 6.12 Skills / Extensions / Worktrees

与开发方案 §19–26 一致，全部 **CLI 包装 + 可视化**：

- Skills：list / open path / create（原生目录格式）  
- Plugins + Marketplace  
- Hooks  
- MCP + Doctor  
- Worktrees：list / open / rm / gc  

GUI **不**发明第二套 skill/plugin 格式。

---

### 6.13 Settings

| 分区 | 内容 |
|---|---|
| General | 语言、启动行为、默认 workspace |
| Appearance | 主题、字号、密度 |
| Grok Build | CLI 路径、leader/no-leader、更新检查 |
| Models | 默认 model / reasoning |
| Permissions | 默认 mode、危险操作确认 |
| Notifications | 任务完成、权限等待 |
| Advanced | 日志级别、兼容性、实验开关 |

区分：

- **GUI 设置** → 本地 JSON/SQLite  
- **Grok 设置** → 官方 config / CLI，GUI 只做编辑入口  

---

## 7. 关键用户流程

### F1. 首次启动

```text
检测 grok → 显示 version
检测 auth.json → 无则引导 grok login
选择/确认 workspace
ACP connect → session/new
进入 Home
```

### F2. 一句话开干（Home）

```text
输入 Prompt → 自动 New Task（标题=首句截断）
→ session 绑定 → submit
→ 进入 Timeline 视图
```

### F3. 切换任务（Codex 多线程感）

```text
点击左侧 Task B
→ 持久化 Task A 的 UI 草稿（可选）
→ 加载 Task B timeline 缓存 / session/load
→ 若 B 仍 running，继续订阅事件
```

**V0.1：** 单 Runtime 单活跃 Session（切换时 disconnect/reconnect 或 load）。  
**V0.4+：** 评估多 Session 并行（对齐 Codex multi-agent；依赖 Grok leader/多进程能力）。

### F4. 权限介入

```text
Tool 需权限 → Task=waiting_permission → Modal
→ Allow → 继续 running
→ Deny → 工具失败/取消，Timeline 记录
```

### F5. 审查变更

```text
右侧 Changes 有文件 → 打开 Diff
→ 可选 Open in editor
→ 满意则继续对话「LGTM, continue」
```

### F6. Resume 昨日任务

```text
Sessions 或 Tasks → 选中 → session/load
→ 失败则 status 提示并 session/new（保留旧 id 备查）
```

---

## 8. 与 Grok Build 能力映射

| 功能 | 通道 | 接口/命令 |
|---|---|---|
| 会话/流式/工具/计划/权限 | ACP | `grok agent --no-leader stdio` |
| 版本 | CLI | `grok version` |
| 能力/配置发现 | CLI | `grok inspect --json` |
| 模型列表 | CLI | `grok models` |
| Sessions 管理 | CLI | `grok sessions *` |
| Skills/Plugins/MCP/Hooks | CLI | `grok plugin/mcp/...` |
| Worktree | CLI | `grok worktree *` |
| 更新 | CLI | `grok update --check` |
| 登录 | CLI（外部） | `grok login`（SuperGrok OAuth） |

**禁止：**

- 用 Grok HTTP API 自建 tool-calling loop  
- GUI 直接写业务文件冒充 Agent 编辑  
- 默认降低 reasoning / 禁用 subagent  

---

## 9. Composer 规格（Codex 输入箱）

### 9.1 能力清单

| 能力 | V0.1 | V0.2 | V0.3 |
|---|---|---|---|
| 多行 / Enter 发送 | ✅ | ✅ | ✅ |
| Cancel | ✅ | ✅ | ✅ |
| 快捷芯片 | ✅ | ✅ | ✅ |
| 附件路径提示 | △ | ✅ | ✅ |
| 拖放文件/文件夹 | | ✅ | ✅ |
| @ 文件补全 | | ✅ | ✅ |
| / Slash 命令面板 | | ✅ | ✅ |
| 图片附件 | | ✅ | ✅ |
| Model/Reasoning 内联选择 | △ | ✅ | ✅ |

### 9.2 Slash 命令（展示层）

动态优先；静态兜底示例：

`/plan` `/context` `/compact` `/rewind` `/resume` `/sessions` `/skills` `/plugins` `/hooks` `/mcps` `/settings`

执行：转交 Grok 原生命令语义，**不在 GUI 重实现**。

---

## 10. 快捷键（Codex 向）

| 快捷键 | 动作 |
|---|---|
| `Enter` | 发送 |
| `Shift+Enter` | 换行 |
| `Esc` | 取消当前 turn（仅 busy 时） |
| `Ctrl/Cmd+N` | New Task |
| `Ctrl/Cmd+K` | 命令面板 |
| `Ctrl/Cmd+P` | 文件/任务快速打开 |
| `Ctrl/Cmd+Enter` | 发送（备选） |
| `Ctrl/Cmd+,` | Settings |
| `Ctrl/Cmd+B` | 切换侧栏 |
| `Ctrl/Cmd+J` | 切换底栏 |

---

## 11. 空状态 / 错误 / 引导

| 场景 | UI |
|---|---|
| 未安装 grok | 阻断条 + 安装文档链接 |
| 未 login | 阻断条 +「在终端运行 grok login」 |
| ACP 崩溃 | Error 时间线条 + Reconnect |
| Session resume 失败 | Status + 自动 new session |
| 无任务 | Home 插画式空状态 |
| 无变更 | Changes「No changes yet」 |
| 权限超时 | 明确失败原因 |

---

## 12. 数据持久化

| 数据 | 位置 | 说明 |
|---|---|---|
| Tasks / UI 偏好 | `userData` JSON→SQLite | 产品层 |
| Grok Session | Grok 管理 | 只存 sessionId 引用 |
| Timeline 缓存 | 可选本地缓存 | 加速 UI；以 Session 为准 |
| GUI Settings | userData | — |
| Grok Config | `~/.grok/` 等 | 只读/官方写入 |

---

## 13. 非功能需求

| 项 | 目标 |
|---|---|
| 启动到可输入 | ≤ 3s（已 login、grok 本地） |
| 首 token 可见 | 取决于模型；UI 不额外阻塞 |
| Timeline 虚拟列表 | >500 条仍可滚动 |
| 崩溃 | 不杀死未落盘的 Grok 子进程策略：退出时 graceful cancel+close |
| 日志 | 主进程诊断可导出 |
| 无障碍 | 焦点顺序、模态陷阱、对比度 |

---

## 14. 分期与验收（对齐 Codex 能力密度）

### V0.1 — 「能替代 TUI 日常用」（当前基线）

- [x] Home + Composer + 芯片  
- [x] Task 列表 / New Task  
- [x] grok 检测 + version + auth  
- [x] ACP session + prompt + stream  
- [x] Tool 折叠卡  
- [x] Permission 弹窗  
- [x] Cancel  
- [x] Task↔sessionId 持久化  

**验收：** GUI 内完成一次「读文件 + 跑命令」类真实 Grok 任务。

### V0.2 — 「Codex 工作台成型」

- [ ] 三栏布局稳态 + Bottom tabs  
- [ ] Plan 原生模式 UI  
- [ ] Changes + Diff 查看  
- [ ] Files 树 + 预览  
- [ ] Session Resume 可靠  
- [ ] Model / Reasoning 选择  
- [ ] @ 文件 / 拖放附件  
- [ ] Context / Compact 入口  

**验收：** 完整「提需求 → 看计划 → 批权限 → 看 Diff」闭环。

### V0.3 — 「扩展体系」

- [ ] Skills 页  
- [ ] Plugins + Marketplace  
- [ ] Hooks  
- [ ] MCP + Doctor  
- [ ] Slash 命令面板  

### V0.4 — 「多 Agent 指挥台」

- [ ] Subagents 可视化  
- [ ] Worktree 管理  
- [ ] 并行任务策略（多 session）  
- [ ] Export/Import/Search  
- [ ] Dashboard  

### V1.0 — 「Grok Build Desktop GUI」

- 覆盖方案全文能力清单  
- 兼容层 + 能力发现成熟  
- 安装包 / 更新（GUI 与 grok 版本分离显示）  

---

## 15. UI 文案与视觉基调（Codex 向）

| 维度 | 建议 |
|---|---|
| 密度 | 中等；工具卡紧凑 |
| 色彩 | 浅色优先，中性灰 + 少量强调色 |
| 圆角 | 大卡片 12–16px |
| 字体 | 系统 UI + 等宽代码 |
| 动效 | 仅状态点/流式 caret，避免花哨 |
| 语言 | UI 中英可配置；Agent 内容不翻译 |

---

## 16. 功能优先级矩阵（P0–P2）

| 功能 | 优先级 | Codex 对应 | Grok 依赖 |
|---|---|---|---|
| Task 切换与列表 | P0 | Threads | 本地 + session id |
| 流式时间线 | P0 | Thread view | ACP |
| Tool Cards | P0 | Tool/trace | ACP |
| Permission | P0 | Approvals | ACP |
| Cancel | P0 | Stop | ACP cancel |
| Plan Review | P0 | Plan | ACP plan + 原生 mode |
| Changes/Diff | P0 | Review | ACP file events / git |
| Home 芯片 | P1 | Starters | — |
| Files/@ | P1 | Attachments | FS |
| Sessions 浏览 | P1 | History | CLI |
| Terminal | P1 | Logs/terminal | ACP + xterm |
| Skills/Plugins/MCP | P1–P2 | Extensions | CLI |
| Subagents/Worktree | P2 | Multi-agent | CLI + ACP |
| Artifacts 办公预览 | P2 | Outputs | FS |
| 并行多 Session | P2 | Parallel agents | leader/多进程 |

---

## 17. 实现约束（给研发）

1. **Integration Layer 三分：** `acp/` · `cli/` · `config/`  
2. **前端只消费 `GrokEvent`，不解析原始 JSON-RPC**  
3. **任何「管理页」先 `grok xxx --help/json`，再做 UI**  
4. **新 UI 入口必须能被 capability 开关隐藏**  
5. **默认参数不得削弱 Grok**（见方案 §48）  

---

## 18. 当前代码 vs 本设计

| 设计项 | 仓库现状（V0.1） |
|---|---|
| Codex Home | ✅ 基础版 |
| Task 列表 | ✅ |
| ACP 流式/工具/权限 | ✅ |
| 三栏 Context/Plan/Changes | △ 右侧简版，无 Diff |
| Bottom tabs | ❌ |
| Plan 原生审批 | ❌ |
| Sessions CLI 页 | ❌ |
| Skills/Ext/Worktree | ❌ |
| Slash / @ | ❌ |
| 并行 Agent | ❌ |

**下一步建议（按本设计）：** 优先 V0.2 的 **Plan + Changes/Diff + Files + Session Resume**，最接近 Codex「做完能审」的体验。

---

## 19. 总结

Codex 型 GUI 的本质不是「更好看的聊天」，而是：

```text
多任务组织
+ 长任务可观测
+ 关键审批
+ 变更可审
+ 项目作用域
+ Runtime 不自研
```

Grok Workbench 用 **官方 Grok Build** 填满 Runtime，用 **Codex 信息架构** 填满产品壳。  
功能演进严格按 V0.1 → V1.0 切片，每一刀都保持：**大脑在 Grok，工作台在 GUI。**
