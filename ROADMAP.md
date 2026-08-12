# Rino roadmap

This roadmap communicates direction rather than a delivery guarantee. Priorities may change in response to security findings, upstream Grok Build changes, and community feedback.

## Current: hardening the 0.1 series

- Improve cancellation and task-switch concurrency guarantees.
- Expand automated coverage for ACP disconnects, authentication renewal, and rapid workspace switching.
- Harden model-provider transactions and recovery from interrupted writes.
- Improve installer diagnostics, update rollback, and reproducible release verification.
- Continue accessibility, localization, and Chinese path compatibility work.

## Next

- More complete project, task, session, and generated-artifact management.
- Better inspection of tool activity, changes, plans, logs, and subagents.
- Safer plugin installation and explicit trust review.
- Preview performance improvements for large documents and media.
- Opt-in, privacy-preserving diagnostics suitable for issue reports.

## Later

- Evaluate signed updates and stronger release provenance.
- Evaluate macOS and Linux feasibility without weakening Windows reliability.
- Define stable extension points for community integrations.

Please open a focused feature request before starting substantial work. See [CONTRIBUTING.md](CONTRIBUTING.md).
