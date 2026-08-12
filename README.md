# Rino

[![CI](https://github.com/JerryLee2000/rino-desktop/actions/workflows/ci.yml/badge.svg)](https://github.com/JerryLee2000/rino-desktop/actions/workflows/ci.yml)
[![CodeQL](https://github.com/JerryLee2000/rino-desktop/actions/workflows/codeql.yml/badge.svg)](https://github.com/JerryLee2000/rino-desktop/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/JerryLee2000/rino-desktop?display_name=tag)](https://github.com/JerryLee2000/rino-desktop/releases)
[![License](https://img.shields.io/github/license/JerryLee2000/rino-desktop)](LICENSE)

<p align="center">
  <img src="docs/assets/rino-workbench.png" alt="Rino desktop workbench" width="100%" />
</p>

**Rino is an independent Windows desktop workbench for the official Grok Build runtime.**

It adds a task-oriented desktop interface around `grok agent --no-leader stdio`: projects and sessions, permission prompts, model configuration, plugins and skills, generated-file previews, and managed Grok Build kernel updates.

> [!IMPORTANT]
> Rino is an independent community project. It is not affiliated with, endorsed by, sponsored by, or an official product of xAI or SpaceXAI. Grok, Grok Build, xAI, and SpaceXAI are trademarks of their respective owners.

[中文说明](#中文说明) · [Architecture](docs/ARCHITECTURE_SHELL_ONLY.md) · [Roadmap](ROADMAP.md) · [Governance](GOVERNANCE.md) · [Windows setup](docs/WINDOWS_SETUP.md) · [Security](SECURITY.md)

## Highlights

- Native Windows desktop shell built with Tauri 2, React 19, and TypeScript.
- One `Workspace Root` shared by the file tree, terminal context, tools, and Grok ACP session.
- Project-scoped tasks, queueing, cancellation, session history, plan review, and permission prompts.
- xAI OAuth plus configurable OpenAI-compatible model providers.
- Plugins, skills, and MCP discovery backed by the official Grok Build CLI.
- Unified preview panel for PDF, DOCX, spreadsheets, source code, images, audio, and video.
- Image zoom, pointer-centered wheel zoom, drag-to-pan, reset controls, and annotations.
- Official stable/alpha Grok Build update checks, managed installation, ACP reconnection, and rollback.
- Simplified Chinese, Traditional Chinese, English, Japanese, Korean, French, and German UI options.

## Architecture

```text
React renderer
    ↕ Tauri invoke / events
Tauri 2 native Windows shell (Rust)
    ↕ JSON Lines
Node.js SessionHost sidecar
    ↕ Agent Client Protocol over stdio
Official Grok Build CLI
```

Rino is the desktop orchestration layer. The agent, tools, skills, plugins, MCP integrations, authentication, and model runtime remain provided by Grok Build.

## Requirements

- Windows 10 or Windows 11 x64.
- Node.js 20+ for development.
- Rust toolchain for desktop builds.
- MSYS2 UCRT64 GCC at `C:\msys64\ucrt64\bin`, or set `GW_MINGW_BIN`.
- A valid xAI account or a configured compatible API provider.

The Windows installer bundles Node.js and an official Grok Build binary. Rino can update its managed Grok Build kernel from the official release channel after installation.

## Development

```powershell
npm install
npm run desktop:dev
```

Run the complete non-network test suite:

```powershell
npm test
```

Build the production Windows installer:

```powershell
npm run desktop:build
```

The installer is generated under:

```text
src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/
```

Builds download or copy an official Grok Build binary. Before distributing binaries, retain the upstream Apache-2.0 license and third-party notices included in `src-tauri/licenses/`.

## Security model

Rino can read and modify files, run commands, install plugins, and call external model providers with the privileges of the current Windows user. Review permission prompts and install only plugins you trust. See [SECURITY.md](SECURITY.md) for the supported disclosure process and known boundaries.

## Contributing

Bug reports, focused feature proposals, documentation improvements, and tested pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

Community support expectations are documented in [SUPPORT.md](SUPPORT.md). Project decision-making and maintainer responsibilities are documented in [GOVERNANCE.md](GOVERNANCE.md).

## License

Rino is licensed under the [Apache License 2.0](LICENSE).

The bundled or downloaded Grok Build runtime remains copyrighted by SpaceXAI and licensed under its upstream Apache-2.0 license. Third-party components retain their original licenses; see [NOTICE](NOTICE) and `src-tauri/licenses/`.

---

## 中文说明

Rino 是一个面向 Windows 的独立 Grok Build 桌面工作台，采用 Tauri 2 + React 19 开发，通过 ACP 连接官方 Grok Build 内核。

核心能力包括：

- 项目、Workspace Root、任务与 Grok Session 统一管理；
- 会话队列、停止、重新编辑、复制、权限审批与计划审阅；
- OAuth 与兼容 API 模型配置；
- 插件、技能和 MCP 管理；
- PDF、DOCX、表格、代码、图片、音频和视频预览；
- 官方 Grok Build 内核检查、自动更新、重连与失败回滚。

Rino 并非 xAI 或 SpaceXAI 官方产品，也未获得其赞助或背书。
