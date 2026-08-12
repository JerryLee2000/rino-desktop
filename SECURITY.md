# Security Policy

## Supported versions

Security fixes are provided for the latest public release. Older builds may be asked to upgrade before a report is investigated.

## Reporting a vulnerability

Please do not open a public GitHub issue for vulnerabilities involving credential exposure, arbitrary command execution, path traversal, plugin trust, updater integrity, or workspace isolation.

Use GitHub's **Report a vulnerability** private reporting form when it is enabled for the repository. Include:

- the Rino version and Windows version;
- the affected feature and Workspace Root;
- minimal reproduction steps;
- expected and actual behavior;
- logs with API keys, OAuth tokens, personal paths, and project contents removed.

You should receive an acknowledgement within seven days. Do not include active credentials or private source code in the report.

## Security boundaries

Rino is a local coding-agent workbench and can perform high-impact actions:

- Grok tools may read and edit files and execute commands with the current user's privileges.
- `Full access` reduces interactive approval prompts; it is not a sandbox.
- Plugins, MCP servers, hooks, and skills may execute third-party code. Install only sources you trust.
- Model-provider API keys are secrets. Never commit `%APPDATA%` Rino data, `.env` files, `auth.json`, logs, or screenshots containing credentials.
- The managed kernel updater accepts only the official Grok Build release channel, verifies the executable and ACP surface, and rolls back when reconnection fails. Release binaries should still be distributed with checksums.

See the upstream [Grok Build permissions and safety documentation](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/22-permissions-and-safety.md) for the runtime permission model.
