# 架构定稿：只要壳，内核 = Grok Build

## 一句话

```text
┌──────────────────────────────────────────┐
│  GUI 壳（会话 / 时间线 / 权限 / Plan / 设置）│  ← Codeg 级工作台形态
│  不实现 Agent Loop / Tools / Skills / MCP  │
├──────────────────────────────────────────┤
│  Integration：ACP + 官方 CLI 探测/列表      │
├──────────────────────────────────────────┤
│  官方 Grok Build（grok agent stdio）       │  ← 唯一 Agent / 唯一内核
└──────────────────────────────────────────┘
```

## 要什么 / 不要什么

| 要 | 不要 |
|---|---|
| Codeg **级**的工作台壳 | 把 Codeg 当多 Agent 平台交付 |
| **仅** Grok Build 作为 Runtime | Hermes / Claude / Codex 等其它 Agent |
| `grok login` / `~/.grok` 官方会话与配置 | 自研 tool-calling 循环 |
| SuperGrok OAuth 或官方模型配置 | 产品默认偷偷 `--always-approve` |
| 设置项 **映射** 到 Grok CLI/ACP | 壳子自造第二套 policy |

## 产品边界

本产品是 Grok-only 工作台。多 Agent `@`、外部渠道和即时通信集成不进入产品范围；研究阶段使用的第三方参考源码和安装包不属于交付物，也不保存在项目目录中。

## 功能对齐矩阵（Grok 原生）

| Grok 能力 | 壳子做法 | 状态 |
|---|---|---|
| `grok agent --no-leader stdio` | 唯一启动路径 | ✅ |
| `--permission-mode` 根参数 | Settings / 合成器选择；`always-approve`→`bypassPermissions` | ✅ |
| `--model` / `session/set_model` | 启动 flag + 直播切换 | ✅ |
| `_meta.reasoningEffort` | Settings / 合成器 | ✅ |
| `--no-subagents` / `--disable-web-search` / `--no-memory` / `--no-plan` | Settings 高级开关（重启进程） | ✅ |
| 流式文本 / thinking / tools | ACP `session/update` | ✅ |
| 权限弹窗 | `session/request_permission` | ✅ |
| Plan 审批 | `_x.ai/exit_plan_mode` + 读 `plan.md` | ✅ |
| `ask_user_question` | 提问卡 | ✅ |
| `/plan` 等 slash | 透传为 prompt + 菜单 | ✅ |
| 会话 Resume | `session/load` + `~/.grok/sessions` 列表 | ✅ |
| MCP / Plugins | **仅** `grok mcp/plugin list` 展示 | ✅ 列表 |
| Skills 管理 | **不在壳内重写**；用 CLI / `~/.grok` | 明确不做壳内 CRUD |
| Worktree / Diff / 终端 | P1 增强 | ⏳ 部分（changes 列表） |
| 多 Agent / 第二 Runtime | **禁止** | 已删 |

## 启动约定

```text
grok \
  [--permission-mode <mode>] \
  [--model <id>] \
  [--reasoning-effort <level>] \
  [--no-subagents] [--disable-web-search] [--no-memory] [--no-plan] \
  agent --no-leader stdio
```

- 根参数 **必须** 在 `agent` 之前。
- `permission_mode=default` 时不传 flag，让 ACP 权限请求到壳。
- 用户 `~/.grok/config.toml` 的 `permission_mode = "always-approve"` 会 **种子** 到壳设置并规范为 `bypassPermissions`（与 Codeg 一致）。
- 壳 **默认不** 强制 always-approve；以用户设置 / 配置为准。

## 壳子该删 / 该加

### 删（已清理或禁止）

- Hermes / 双引擎
- 伪 “Skills” 芯片（改为 Starter prompts，不冒充 Grok skills）
- 产品内嵌其它 Agent registry
- 自建 tool loop / HTTP Grok API Agent

### 加（对接 Grok 全功能面）

- Session settings：model / effort / permission / feature flags
- Slash 命令菜单（透传）
- Plan 入口与审批（含 plan.md 回填）
- MCP / Plugins 只读列表（CLI）
- Grok sessions Resume
- `~/.grok` 快捷打开

## 禁止漂移

1. 禁止第二套 Agent Runtime  
2. 禁止用 HTTP API 自建 Agent  
3. 禁止壳子“默认永远放行”绕过 Grok 安全模型（用户自己 config 除外）  
4. 禁止重写 Skills / MCP / Subagent 协议  
