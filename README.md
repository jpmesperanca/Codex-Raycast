# Codex-Raycast

Raycast extension for asking questions through your local `codex` CLI session.

This extension works currently for macOS only.

## Local Setup

This extension depends on a working local Codex install. If Codex is not installed or not logged in, the command will not run.

1. Install the `codex` CLI and make sure it is available on your shell `PATH`.
2. Confirm codex is working locally:

```bash
command -v codex
codex --version
```

3. Log in with your ChatGPT account:

```bash
codex login
codex login status
```

The extension uses your local `codex login` session when it runs commands.
