# AI CLI Bridge

English | [简体中文](./README.zh-CN.md)

A zero-dependency MCP server (and Antigravity plugin) with stdio and Streamable HTTP transports. It bridges installed AI CLIs and local Ollama for single queries, parallel multi-model comparison, and session resume.

## Supported Backends

- **Cloud-backed CLIs** (prompts and optional workspace context are sent to each CLI's configured provider):
  - `claude` (Claude Code)
  - `codex` (Codex CLI)
  - `gemini` (Gemini CLI)
  - `dsh-tui` (DeepSeek Harness CLI)
  - `opencode` (OpenCode CLI)
  - `grok` (Grok Build CLI)
  - `qodercn` (Qoder CN CLI — auto-detects `~/.qoder-cn/bin/qoderclicn/qoderclicn.exe`, `qodercn`, `qoderclicn`, `qodercli`, or `qoder`)
  - `minimax` (MiniMax Code — `mcode exec`)
  - `kimi` (Kimi Code — `kimi -p`)
  - `copilot` (GitHub Copilot CLI — `copilot -s`)
  - `codebuddy` (Tencent CodeBuddy CLI — `codebuddy` / `cbc -p`)
  - `agy` (Antigravity CLI — `agy -p`, defaults to `gemini-4-neon-medium`; supports Antigravity's Gemini and Claude/GPT model pools via `--model`)
- **Local inference**:
  - `ollama` (Local Ollama loopback HTTP API, default official `qwen3.5:9b`; enforces official models without `/` prefix and local size cap `<= 6.6 GB`)

## Features

- **Zero external dependencies**: Pure Node.js standard library (`server/index.mjs`, requires Node.js >= 18, no `npm install`).
- **Safe by default**: `read-only` permission mode unless `workspace-write` or `full-access` is explicitly requested; strict argument validation against shell/option injection.
- **4 MCP Tools**:
  - `list_clis`: Detect installed CLIs and paths.
  - `check_cli`: Verify a specific CLI with `--version`.
  - `ask_cli`: Run a single non-interactive prompt (supports `model`, `cwd`, `permission_mode`, `session_id`, `timeout_ms`).
  - `compare_clis`: Query 2–13 CLIs in parallel (`Promise.allSettled`) for cross-checking or code review.

---

## Installation

### 1. Antigravity (Full Plugin: MCP + Skill + Rules)

Clone directly into Antigravity's plugins directory (Antigravity automatically discovers `plugin.json` and launches `server/index.mjs` from the plugin root):

**macOS / Linux:**
```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/.gemini/config/plugins/ai-cli-bridge
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/linuxlemon256/ai-cli-bridge.git "$HOME\.gemini\config\plugins\ai-cli-bridge"
```

---

### 2. Other AI CLIs & MCP Clients (Standalone MCP Server)

First, clone the repository to any permanent directory on your machine (no `.gemini` folder required):

```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/tools/ai-cli-bridge
```

Replace `/path/to/ai-cli-bridge/server/index.mjs` below with your actual absolute path (e.g. `C:/tools/ai-cli-bridge/server/index.mjs` on Windows).

#### Claude Code
```bash
claude mcp add ai-cli-bridge -- node /path/to/ai-cli-bridge/server/index.mjs
```

#### Codex CLI
```bash
codex mcp add ai-cli-bridge -- node /path/to/ai-cli-bridge/server/index.mjs
```

#### Gemini CLI
```bash
gemini mcp add ai-cli-bridge node /path/to/ai-cli-bridge/server/index.mjs
```

#### OpenCode
Add to your `opencode.json`:
```json
{
  "mcp": {
    "ai-cli-bridge": {
      "type": "local",
      "command": ["node", "/path/to/ai-cli-bridge/server/index.mjs"],
      "enabled": true
    }
  }
}
```

#### Grok Build CLI / dsh-tui / Cursor / Claude Desktop / Windsurf / Any Standard MCP Client
Add to your client's `mcpServers` JSON configuration:
```json
{
  "mcpServers": {
    "ai-cli-bridge": {
      "command": "node",
      "args": ["/path/to/ai-cli-bridge/server/index.mjs"]
    }
  }
}
```

> **Tip (Avoid Self-Recursion):** When registering `ai-cli-bridge` inside a CLI (for example, Claude Code), use it to call *other* backends (`codex`, `gemini`, `ollama`, etc.) rather than invoking itself recursively.

---

## HTTP MCP Mode

From the project directory, start the server with:

```sh
node server/index.mjs --http
```

The default endpoint is `http://127.0.0.1:3845/mcp`. Use `--host` and `--port` to change the bind address and port. Setting `AI_CLI_BRIDGE_TRANSPORT=http` also enables HTTP mode. The endpoint accepts JSON-RPC via POST and returns JSON responses. Use `GET /healthz` to check the server.

Set `AI_CLI_BRIDGE_HTTP_TOKEN` in the server environment to require `Authorization: Bearer <token>` on every request, including health checks. A token is required for non-loopback binds. For remote access, terminate HTTPS at a reverse proxy to protect the token and trust anyone you give it to with access to the bridge's tools.

Example configuration for a client that accepts Streamable HTTP entries under `mcpServers`:

```json
{
  "mcpServers": {
    "ai-cli-bridge": {
      "type": "http",
      "url": "http://127.0.0.1:3845/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

Replace `YOUR_TOKEN` with the configured token, or omit `headers` for a loopback server without a token.

## Security & Data Boundaries

- **Trusted local clients only**: This stdio MCP server trusts the local MCP client that spawns it; `permission_mode` defaults to `read-only`, while `workspace-write` / `full-access` are opt-in parameters controlled by the caller.
- Invoking cloud CLIs (`claude`, `codex`, `gemini`, `dsh-tui`, `opencode`, `grok`) transmits your prompt (and workspace context when `cwd` is passed) to that CLI's configured upstream API.
- `ollama` only connects to loopback (`127.0.0.1` / `localhost` / `::1`) with redirects disabled by default; set `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA=1` only if you intentionally use a remote Ollama host.
- Temporary prompt files (used for `grok` and `opencode`) are written to the OS temp directory (restricted permissions on POSIX, user temp dir on Windows) and deleted in `finally`.

## Uninstall

- **Antigravity**: Disable or uninstall from the Customizations page, or remove `~/.gemini/config/plugins/ai-cli-bridge`.
- **Other CLIs / Clients**: Remove the `ai-cli-bridge` MCP entry (e.g. `claude mcp remove ai-cli-bridge` / `codex mcp remove ai-cli-bridge`) and delete the cloned folder.

## License

[MIT](./LICENSE)

