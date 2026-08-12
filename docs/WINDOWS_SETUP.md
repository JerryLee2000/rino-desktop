# Rino Windows Setup

`npm run desktop:build` creates a 64-bit NSIS installer at:

```text
src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/rino_<version>_x64-setup.exe
```

## Bundled runtime

The desktop build runs `scripts/prepare-runtime.mjs` and embeds these files in the installer:

- `runtime/node.exe` — Node.js runtime for the Rino sidecar.
- `runtime/grok.exe` — official Grok Build CLI.
- `tauri-sidecar/index.js` — Rino's JSON-lines/ACP bridge.
- `runtime/licenses/*` — Grok Build and Node.js license notices.
- Microsoft WebView2 bootstrapper.

The release application resolves the bundled runtime from Tauri's resource directory. It does not require Node.js or Grok CLI on the target computer's `PATH`.

## Build inputs

- Node defaults to the executable running the build. Override it with `RINO_NODE_COMMAND`.
- Grok defaults to `%USERPROFILE%\.grok\bin\grok.exe`. Override it with `RINO_GROK_COMMAND`.
- The current build is Windows x64. ARM64 requires a separate target and matching runtime binaries.

## First run

The installer contains the Grok executable, but it never packages user credentials. Each Windows user must sign in to Grok on first use or configure an API key. Credentials remain under that user's Grok home directory.

## Distribution checklist

1. Build with `npm run desktop:build`.
2. Verify the installer SHA256 and run a clean Windows 10/11 VM installation test.
3. Sign the installer and application executable with an Authenticode certificate before public distribution.
4. Retain the bundled files under `runtime/licenses`.
5. Update the bundled Grok and Node versions through a new signed Rino release.
