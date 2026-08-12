# Grok Build 功能面 ↔ 壳子对接清单

> 以 `grok 0.2.112` + 官方 user-guide 为准。壳只做 **透传 / 展示 / 审批**，不做第二大脑。

## 1. 进程与会话

| Grok | 壳 |
|---|---|
| `grok agent stdio` | 唯一 ACP 通道 |
| `--no-leader` | 默认：一壳一进程 |
| `session/new` · `session/load` | 新建 / Resume |
| `session/prompt` · `session/cancel` | 发送 / 取消 |
| `~/.grok/sessions/**` | 列表 + plan.md 读取 |

## 2. 模型与推理

| Grok | 壳 |
|---|---|
| `grok models` | 探测默认与列表 |
| `--model` | 启动参数 |
| `session/set_model` + `_meta.reasoningEffort` | 合成器下拉实时切换 |
| `/model` · `/effort` | Slash 透传 |

## 3. 权限与安全

| Grok | 壳 |
|---|---|
| `--permission-mode` | 设置项；改则重连 |
| `always-approve` (config) | 规范为 `bypassPermissions` |
| `session/request_permission` | 权限弹窗 |
| deny / allow 规则 | 留在 `~/.grok`，壳不重写 |

## 4. Plan mode

| Grok | 壳 |
|---|---|
| `/plan` · agent `enter_plan_mode` | 合成器 Plan 按钮 / slash |
| `plan` sessionUpdate | 右侧 + 底栏 Plan |
| `_x.ai/exit_plan_mode` | 审批模态 |
| `plan.md` on disk | Content 为空时回填 |

## 5. 用户交互

| Grok | 壳 |
|---|---|
| `ask_user_question` | 提问卡 |
| Slash builtins | `/` 菜单 → 原文发送 |

## 6. 集成（只读壳面）

| Grok CLI | 壳 |
|---|---|
| `grok mcp list` | 底栏 MCP |
| `grok plugin list` | 底栏 Plugins |
| skills / marketplace | 提示用 CLI / 打开 `~/.grok` |

## 7. 明确不做（该删）

- 多 Agent 编排 UI
- 自建 Skills 商店 / MCP 协议实现
- 自建 sandbox / worktree 算法（可后续调 `grok worktree` CLI）
- TUI-only 渲染（vim mode、fullscreen pager 等）

## 8. 后续 P1

- Diff 全文查看（git show / x.ai/git/diffs）
- 用户终端面板（x.ai/terminal/*）
- Worktree 管理页（`grok worktree`）
- 会话 transcript 完整导入时间线（updates.jsonl 解析）
