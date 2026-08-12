# Contributing to Rino

Thanks for helping improve Rino.

## Before opening an issue

- Search existing issues.
- Test the latest release or current `main` branch.
- Remove API keys, OAuth tokens, personal paths, private project data, and identifying screenshots from logs.
- Keep feature requests focused on Rino's desktop orchestration layer. Agent tools and model behavior belong to the upstream Grok Build project.

## Development setup

```powershell
npm install
npm run desktop:dev
```

Run checks before submitting a pull request:

```powershell
npm test
npm run build
```

Windows installer builds additionally require Rust and MSYS2 UCRT64 GCC:

```powershell
npm run desktop:build
```

## Pull requests

- Keep the change narrowly scoped.
- Explain the user-visible outcome and relevant security implications.
- Add or update smoke tests for runtime, storage, workspace, provider, preview, or updater changes.
- Preserve Workspace Root isolation and never introduce credentials into fixtures.
- Include before/after screenshots for meaningful UI changes.
- Do not commit generated directories, installers, personal workspaces, logs, or user-data files.

By submitting a contribution, you agree that it is licensed under Apache-2.0.
