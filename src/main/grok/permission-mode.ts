/**
 * Normalize product / config aliases onto Grok CLI `--permission-mode` values.
 * Legacy aliases: always-approve → bypassPermissions, ask → default.
 * @see ~/.grok/docs/user-guide/22-permissions-and-safety.md
 */
import type { GrokPermissionMode } from '../../shared/types.js'

const CLI_MODES = new Set<string>([
  'default',
  'acceptEdits',
  'auto',
  'dontAsk',
  'bypassPermissions',
  'plan',
])

/**
 * Map any user/config/UI string to a CLI-accepted mode.
 * Returns `default` for empty/unknown (omit flag at launch when default).
 */
export function normalizePermissionMode(raw: string | undefined | null): GrokPermissionMode {
  if (!raw) return 'default'
  const v = raw.trim()
  if (!v) return 'default'
  const lower = v.toLowerCase()

  if (lower === 'always-approve' || lower === 'always_approve' || lower === 'yolo' || lower === 'bypasspermissions') {
    return 'bypassPermissions'
  }
  if (lower === 'ask') return 'default'
  if (lower === 'acceptedits') return 'acceptEdits'
  if (lower === 'dontask') return 'dontAsk'
  if (lower === 'bypasspermissions') return 'bypassPermissions'

  // Preserve exact casing for known CLI enums
  if (CLI_MODES.has(v)) return v as GrokPermissionMode

  // Case-insensitive match
  for (const m of CLI_MODES) {
    if (m.toLowerCase() === lower) return m as GrokPermissionMode
  }
  return 'default'
}

/** True when the mode should be passed as a root `--permission-mode` flag. */
export function shouldPassPermissionFlag(mode: GrokPermissionMode): boolean {
  return mode !== 'default'
}
