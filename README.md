# AI CLI Bridge Plugin

A zero-dependency Antigravity plugin and standard MCP stdio server that bridges installed AI CLIs and local Ollama:

- **Cloud-backed CLIs** (prompts and optional workspace context are sent to each CLI's configured provider):
  - `claude` (Claude Code)
  - `codex` (Codex CLI)
  - `gemini` (Gemini CLI)
  - `dsh-tui` (DeepSeek Harness CLI)
  - `opencode` (OpenCode CLI)
  - `grok` (Grok Build CLI)
- **Local inference**:
  - `ollama` (Local Ollama loopback HTTP API, default official `qwen3.5:9b`; enforces official models without `/` prefix and local size cap <= 6.6 GB)

## Features

- **Zero external dependencies**: Pure Node.js standard library (`server/index.mjs`).
- **Safe by default**: `read-only` permission mode unless `workspace-write` or `full-access` is explicitly requested; strict argument validation against shell metacharacters.
- **4 MCP Tools**:
  - `list_clis`: Detect installed CLIs and paths.
  - `check_cli`: Verify a specific CLI with `--version`.
  - `ask_cli`: Run a single non-interactive prompt (supports `model`, `cwd`, `permission_mode`, `session_id`, `timeout_ms`).
  - `compare_clis`: Query 2–7 CLIs in parallel (`Promise.allSettled`) for cross-checking or code review.

## Installation

### Antigravity Plugin

Clone into your Antigravity plugins directory:

```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge ~/.gemini/config/plugins/ai-cli-bridge
```

Antigravity automatically launches `mcp_config.json` with `cwd` set to the plugin root (`node server/index.mjs`).

### Other MCP Clients (Claude Code, Codex, Cursor, etc.)

Register `server/index.mjs` using its **absolute path** in your client's `mcpServers` config:

```json
{
  "mcpServers": {
    "ai-cli-bridge": {
      "command": "node",
      "args": ["/absolute/path/to/ai-cli-bridge/server/index.mjs"]
    }
  }
}
```

## Security & Data Boundaries

- **Trusted local clients only**: This stdio MCP server trusts the local MCP client that spawns it; `permission_mode` defaults to `read-only`, while `workspace-write` / `full-access` are opt-in parameters controlled by the caller.
- Invoking cloud CLIs (`claude`, `codex`, `gemini`, `dsh-tui`, `opencode`, `grok`) transmits your prompt (and workspace context when `cwd` is passed) to that CLI's configured upstream API.
- `ollama` only connects to loopback (`127.0.0.1` / `localhost` / `::1`) with redirects disabled by default; set `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA=1` only if you intentionally use a remote Ollama host.
- Temporary prompt files (used for `grok` and `opencode`) are written to the OS temp directory (restricted permissions on POSIX, user temp dir on Windows) and deleted in `finally`.

## Uninstall

Disable or uninstall this plugin from Antigravity's Customizations page, or remove the plugin folder directly.
