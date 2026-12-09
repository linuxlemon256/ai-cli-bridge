<p align="center">
  <img src="./assets/logo.svg" width="88" height="88" alt="AI CLI Bridge logo" />
</p>

<h1 align="center">AI CLI Bridge</h1>

<p align="center">
  <strong>Zero-dependency Node.js MCP server &amp; Antigravity plugin bridging 13 AI CLIs and local Ollama.</strong>
</p>

<p align="center">
  <a href="https://github.com/linuxlemon256/ai-cli-bridge/releases/tag/v1.4.2"><img src="https://img.shields.io/badge/release-v1.4.2-38BDF8?style=flat-square" alt="Release v1.4.2" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-34D399?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-818CF8?style=flat-square" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/dependencies-0-34D399?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/MCP-stdio%20%7C%20Streamable%20HTTP-0EA5E9?style=flat-square" alt="MCP Transports" />
</p>

<p align="center">
  <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Overview

**AI CLI Bridge** unifies **13 cloud and local AI CLIs** behind a single, zero-dependency MCP server (`server/index.mjs`) supporting both **stdio** and **Streamable HTTP** transports. Call any installed CLI from Antigravity, Claude Code, Codex, Gemini CLI, OpenCode, or Cursor for single queries, parallel multi-model code reviews, multi-turn session resume, and 3-round AI roundtable discussions.

```mermaid
flowchart LR
    Host["MCP Host (Antigravity / Claude Code / Codex / Cursor)"]
    Bridge["ai-cli-bridge (Node.js Zero-Dep MCP)"]
    Cloud["12 Cloud AI CLIs (read-only default)"]
    Local["Local Ollama (/api/chat · qwen3.5:9b)"]

    Host -- "stdio / Streamable HTTP" --> Bridge
    Bridge --> Cloud
    Bridge --> Local
```

### Why AI CLI Bridge?

- **Zero dependencies**: Single-file pure Node.js standard library — no `npm install`, < 80 ms cold start.
- **Dual transports**: Default portless **stdio** for local hosts, or **Streamable HTTP** (`--http`) with Bearer token & Origin protection.
- **Universal multi-turn resume**: All 13 backends support `session_id` (native CLI resume or bounded in-memory session state) plus parallel `session_ids` in `compare_clis`.
- **Hardened by default**: `permission_mode: "read-only"` across every backend, strict argument allowlists against `cmd.exe` & option (`-`) injection, process-tree timeout cleanup, and fail-closed Ollama size/official checks.

---

## Quick Start

### Prerequisites

- **Node.js >= 18**
- At least one supported AI CLI installed (or local **Ollama** running)

### Option 1: Antigravity Plugin (MCP + Skill + Rules)

Clone directly into Antigravity's plugins directory — no restart required:

```bash
# macOS / Linux
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/.gemini/config/plugins/ai-cli-bridge
```

```powershell
# Windows (PowerShell)
git clone https://github.com/linuxlemon256/ai-cli-bridge.git "$HOME\.gemini\config\plugins\ai-cli-bridge"
```

### Option 2: Standalone MCP Server (Other CLIs & Clients)

Clone to any permanent folder (no `.gemini` directory needed):

```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/tools/ai-cli-bridge
```

Register `server/index.mjs` using its **absolute path** in your client:

<details>
<summary><strong>Claude Code / Codex CLI / Gemini CLI (one-line commands)</strong></summary>

```bash
# Claude Code
claude mcp add ai-cli-bridge -- node /path/to/ai-cli-bridge/server/index.mjs

# Codex CLI
codex mcp add ai-cli-bridge -- node /path/to/ai-cli-bridge/server/index.mjs

# Gemini CLI
gemini mcp add ai-cli-bridge node /path/to/ai-cli-bridge/server/index.mjs
```

</details>

<details>
<summary><strong>OpenCode (<code>opencode.json</code>)</strong></summary>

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

</details>

<details>
<summary><strong>Cursor / Claude Desktop / Windsurf / Grok / dsh-tui (standard <code>mcpServers</code>)</strong></summary>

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

</details>

> **Avoid self-recursion:** When registered inside a CLI (e.g., Claude Code), use `ai-cli-bridge` to call *other* backends rather than invoking the same CLI recursively.

### Option 3: Streamable HTTP Mode

```bash
node server/index.mjs --http
# Endpoint: http://127.0.0.1:3845/mcp (POST JSON-RPC 2.0)
# Health:   http://127.0.0.1:3845/healthz
```

For non-loopback binds (e.g., `--host 0.0.0.0`), `AI_CLI_BRIDGE_HTTP_TOKEN` is **required** (`Authorization: Bearer <token>` verified with `crypto.timingSafeEqual`). Always terminate HTTPS at a reverse proxy for remote access.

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

---

## Supported Backends (13)

| `cli` | Backend | Default (`read-only`) | Multi-Turn Resume | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `claude` | Claude Code | `--permission-mode plan` | Native (`--resume` / `-c`) | `-p --output-format json` (`stdin`) |
| `codex` | Codex CLI | `--sandbox read-only` | Native (`exec resume --all`) | `codex exec --skip-git-repo-check --json -` |
| `gemini` | Gemini CLI | `--approval-mode plan` | Native (`--resume`) | `--skip-trust -p "" -o json` (`stdin`) |
| `dsh-tui` | DeepSeek Harness | `--permission-mode read-only` | Native (`--session-id`) | `dsh --profile headless --json` |
| `opencode` | OpenCode CLI | No `--auto` | Native (`-s` / `-c`) | `run --format json -f <tmpfile>` |
| `grok` | Grok Build CLI | `--permission-mode plan` | Native (`-r` / `-c`) | `--prompt-file <tmpfile> --output-format json` |
| `qodercn` | Qoder CN CLI | No `--yolo` | Native (`--resume` / `-c`) | Auto-detects `qoderclicn` / `qodercn` / `qodercli` / `qoder` |
| `minimax` | MiniMax Code | `--permission off` | Native (`--session` / `--continue`) | `mcode exec --input - --output-format json` |
| `kimi` | Kimi Code | `--plan` | Native (`-S` / `-c`) | `kimi -p <prompt> --output-format stream-json` |
| `copilot` | GitHub Copilot CLI | No tool-approval flags | Bridge context replay | `copilot -s` (`stdin`) |
| `codebuddy` | Tencent CodeBuddy | No `-y` | Native (`--resume` / `-c`) | Auto-detects `codebuddy` / `cbc` |
| `agy` | Antigravity CLI | Headless auto-deny | Native (`--resume` / `-c`) | Defaults to `gemini-4-neon-medium`; supports Gemini & Claude/GPT pools |
| `ollama` | Local Ollama | Read-only only | Bridge LRU (`/api/chat`) | Loopback-only; defaults to official `qwen3.5:9b` (`<= 6.6 GB` fail-closed) |

---

## MCP Tools Reference

| Tool | Purpose | Key Parameters |
| :--- | :--- | :--- |
| `list_clis` | List all 13 backends, resolved binary paths, and `supports_resume` | `include_version` (`boolean`, default `false`) |
| `check_cli` | Verify a single CLI is runnable via its version command | `cli` *(required)* |
| `ask_cli` | Run a non-interactive prompt against one backend | `cli`, `prompt`, `cwd`, `permission_mode`, `model`, `session_id`, `timeout_ms`, `raw_output` |
| `compare_clis` | Query 2–13 backends in parallel (`Promise.allSettled`) | `clis`, `prompt`, `cwd`, `permission_mode`, `models`, `session_ids`, `timeout_ms` |

<details>
<summary><strong>Example <code>ask_cli</code> &amp; <code>compare_clis</code> payloads</strong></summary>

```json
// ask_cli
{
  "cli": "codex",
  "prompt": "Review server/index.mjs for security edge cases.",
  "cwd": "/path/to/repo",
  "permission_mode": "read-only"
}
```

```json
// compare_clis (with parallel multi-turn resume)
{
  "clis": ["codex", "claude", "qodercn"],
  "prompt": "Round 2: critique your peers' proposals and refine your stance.",
  "session_ids": {
    "codex": "01a2...",
    "claude": "58b4...",
    "qodercn": "4819..."
  },
  "permission_mode": "read-only"
}
```

</details>

---

## Built-in Antigravity Workflows

When installed as an Antigravity plugin, three opinionated workflows activate automatically:

1. **Proactive Routing (`rules/AGENTS.md`)**: Defaults complex code reviews, architecture trade-offs, and tough debugging to `codex`; routes lightweight mechanical translation/formatting to local `ollama` (`qwen3.5:9b`); prompts before switching `agy` to Antigravity's Claude/GPT pool.
2. **Dual-Track Async Delegation (`skills/ai-cli-bridge/SKILL.md`)**: Offloads slower external CLI calls to a lightweight background subagent (`Model: "flash"`) so the main thread keeps coding without blocking.
3. **3-Round Multi-AI Roundtable (`skills/ai-cli-bridge/SKILL.md`)**: Pre-flight quota reminder → Round 1 blind positions → Round 2 cross-critique via `session_id` → Round 3 convergence & Chair minutes, with automatic 429/dropout resilience.

---

## Configuration

| Flag / Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `--http` / `AI_CLI_BRIDGE_TRANSPORT=http` | `stdio` | Enable Streamable HTTP transport |
| `--host <addr>` / `AI_CLI_BRIDGE_HTTP_HOST` | `127.0.0.1` | HTTP bind host (non-loopback requires token) |
| `--port <num>` / `AI_CLI_BRIDGE_HTTP_PORT` | `3845` | HTTP bind port |
| `AI_CLI_BRIDGE_HTTP_TOKEN` | *(unset)* | Require `Authorization: Bearer <token>` on all HTTP endpoints |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Local Ollama API base URL |
| `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA` | *(unset)* | Set to `1` to allow non-loopback `OLLAMA_HOST` |

---

## Security & Data Boundaries

- **Trusted local clients only**: Caller controls `permission_mode` (`read-only` default; `workspace-write` and `full-access` are explicit opt-ins).
- **Cloud vs. local data flow**: Cloud CLIs send prompts (and workspace context when `cwd` is passed) to their configured upstream providers; `ollama` stays strictly on loopback with redirects disabled unless explicitly opted out.
- **Hardened execution**: Strict alphanumeric-leading allowlists on `model`/`session_id`, `windowsVerbatimArguments: true` with shell metacharacter blocking for Windows `.cmd` shims, 2 MB stream cap, async `stdin` EPIPE guard, and `os.tmpdir()` temp files cleaned in `finally`.

---

## Project Structure

```text
ai-cli-bridge/
├── plugin.json                    # Antigravity plugin manifest
├── mcp_config.json                # Plugin stdio MCP registration
├── server/
│   └── index.mjs                  # Zero-dependency MCP server (stdio + Streamable HTTP)
├── skills/ai-cli-bridge/SKILL.md  # Dual-track async & 3-round roundtable templates
├── rules/AGENTS.md                # Proactive routing & quota discipline rules
├── assets/logo.svg                # Plugin icon
├── README.md / README.zh-CN.md    # Bilingual documentation
└── LICENSE                        # MIT License
```

## Troubleshooting

- **Backend shows `installed: false`**: Verify the CLI is in `PATH` or its standard install directory (`~/.grok/bin`, `~/.qoder-cn/bin/qoderclicn`, `~/.kimi-code/bin`, `~/.minimax-code`).
- **Ollama rejected**: Only official library models (no `/` prefix) `<= 6.6 GB` are allowed by default; confirm `ollama serve` is running.
- **Updates not reflected in Antigravity**: Toggle `ai-cli-bridge` off and on once in Antigravity's Customizations page to restart the persistent MCP server.

## Uninstall

- **Antigravity**: Disable or uninstall from the Customizations page, or delete `~/.gemini/config/plugins/ai-cli-bridge`.
- **Other clients**: Remove the `ai-cli-bridge` MCP entry (e.g., `claude mcp remove ai-cli-bridge`) and delete the cloned folder.

## Contributing & License

Issues and Pull Requests are welcome! Please keep `server/index.mjs` zero-dependency and `read-only` by default.

Licensed under the [MIT License](./LICENSE).
