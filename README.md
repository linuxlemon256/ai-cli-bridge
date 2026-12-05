# AI CLI Bridge

English | [简体中文](./README.zh-CN.md)

A **zero-dependency** Node.js MCP server (and complete Antigravity plugin) supporting both **stdio** and **Streamable HTTP** transports. It unifies **13 local/cloud AI CLIs and local Ollama** behind 4 structured MCP tools for single queries, parallel multi-model code reviews, session resume, and 3-round AI roundtable discussions.

---

## Highlights

- **Zero external dependencies**: Single-file pure Node.js standard library (`server/index.mjs`, requires Node.js >= 18, no `npm install`).
- **Dual transport modes**:
  - **stdio** (default): No open port, auto-spawned & torn down by your MCP host, <80ms cold start.
  - **Streamable HTTP** (`--http`): `POST /mcp` + `GET /healthz`, loopback-only by default, optional Bearer token (`timingSafeEqual`) & Origin CSRF protection.
- **13 supported backends**: Claude Code, Codex CLI, Gemini CLI, DeepSeek Harness (`dsh-tui`), OpenCode, Grok Build, Qoder CN, MiniMax Code, Kimi Code, GitHub Copilot CLI, Tencent CodeBuddy, Antigravity CLI (`agy`), and local Ollama.
- **Safe by default**:
  - `permission_mode` defaults to `read-only` across every backend.
  - Strict regex allowlists & shell metacharacter blocking prevent Windows `cmd.exe` and CLI option (`-`) injection.
  - Hardened process management: async `stdin` EPIPE guard, POSIX process-group cleanup, Windows `taskkill /t /f`, 2 MB stream cap, and `os.tmpdir()` temp prompt files cleaned up in `finally`.
- **Antigravity Plugin Extras**: Ships with proactive routing rules (`rules/AGENTS.md`), dual-track async subagent delegation, and a **3-round Multi-AI Roundtable Meeting Template** with pre-flight quota reminders and dropout resilience (`skills/ai-cli-bridge/SKILL.md`).

---

## Supported Backends (13)

| `cli` | Tool | Headless Invocation | Default (`read-only`) | Write / Full Access | Session Resume | Notes |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| `claude` | Claude Code | `claude -p --output-format json` (`stdin`) | `--permission-mode plan` | `acceptEdits` / `--dangerously-skip-permissions` | Yes (`--resume` / `-c`) | Uses your local Claude Code auth/gateway |
| `codex` | Codex CLI | `codex exec --skip-git-repo-check --json -` (`stdin`) | `--sandbox read-only` | `workspace-write` / `danger-full-access` | Yes (`exec resume`) | Default primary reviewer in plugin rules |
| `gemini` | Gemini CLI | `gemini --skip-trust -p "" -o json` (`stdin`) | `--approval-mode plan` | `auto_edit` / `yolo` | Yes (`--resume`) | Headless workspace trust enabled |
| `dsh-tui` | DeepSeek Harness | `dsh-tui dsh --profile headless --approval-policy never -` | `--permission-mode read-only` | `workspace-write` / `danger-full-access` | Yes (`--session-id`) | Compatible with newer DSH runtimes |
| `opencode` | OpenCode CLI | `opencode run --format json -f <tmpfile>` | No `--auto` | `--auto` | Yes (`-s` / `-c`) | Uses `provider/model` format |
| `grok` | Grok Build CLI | `grok --prompt-file <tmpfile> --output-format json` | `--permission-mode plan` | `acceptEdits` / `bypassPermissions` | Yes (`-r` / `-c`) | Auto-detects `~/.grok/bin/grok` |
| `qodercn` | Qoder CN CLI | `qoderclicn -p --output-format json` (`stdin`) | No `--yolo` | `--yolo` | Yes (`--resume` / `-c`) | Auto-detects `~/.qoder-cn/bin/qoderclicn/qoderclicn.exe`, `qodercn`, `qoderclicn`, `qodercli`, `qoder` |
| `minimax` | MiniMax Code | `mcode exec --input -` (`stdin`) | `--permission off` | `smart` / `full` | Yes (`--session` / `--continue`) | Auto-detects `~/.minimax-code/mcode` |
| `kimi` | Kimi Code | `kimi -p <prompt> --output-format text` | `--plan` | `-y` / `--auto` | Yes (`-S` / `-c`) | Auto-detects `~/.kimi-code/bin/kimi` |
| `copilot` | GitHub Copilot CLI | `copilot -s` (`stdin`) | No tool-approval flags | `--allow-all-tools` / `--yolo` | No | Pipes prompt via `stdin` without `-p` |
| `codebuddy` | Tencent CodeBuddy | `codebuddy -p --output-format json` (`stdin`) | No `-y` | `-y` | Yes (`--resume` / `-c`) | Auto-detects `codebuddy` / `cbc` |
| `agy` | Antigravity CLI | `agy --output-format json --disable-slash-commands ... -p <prompt>` | Headless auto-deny (no write flags) | `accept-edits` / `--dangerously-skip-permissions` | Yes (`--resume` / `-c`) | Defaults to `gemini-4-neon-medium`; supports Antigravity's Gemini and Claude/GPT pools via `model` |
| `ollama` | Local Ollama | `POST /api/generate` (`stream: false, think: false`) | Inherently read-only | Read-only only | No | Loopback-only by default; defaults to official `qwen3.5:9b`; enforces official models (no `/`) and `<= 6.6 GB` fail-closed via `/api/tags` |

---

## MCP Tools Reference

### 1. `list_clis`
Detects all 13 backends, their resolved binary paths, and `supports_resume` status.
- `include_version` (`boolean`, optional, default `false`): Probes each installed CLI with `--version` / `version`.

### 2. `check_cli`
Runs a quick version/runnability check on a single backend.
- `cli` (`string`, required): One of the 13 supported CLI names.

### 3. `ask_cli`
Runs a single non-interactive prompt against one backend and returns structured JSON (`ok`, `exit_code`, `duration_ms`, `session_id`, `response`).
- `cli` (`string`, required)
- `prompt` (`string`, required)
- `cwd` (`string`, optional): Working directory for repository-aware CLIs.
- `permission_mode` (`"read-only" | "workspace-write" | "full-access"`, optional, default `"read-only"`)
- `model` (`string`, optional): Override model (e.g. `o3`, `claude-sonnet-5-5-medium`, `qwen3.5:9b`, `provider/model`).
- `session_id` (`string`, optional): Resume a previous session ID, or `"latest"` for the most recent session in `cwd`.
- `timeout_ms` (`integer`, optional, default `180000`, max `600000`)
- `raw_output` (`boolean`, optional, default `false`): Include raw stdout/stderr snippets for debugging.

Example arguments:
```json
{
  "cli": "codex",
  "prompt": "Review server/index.mjs for security edge cases.",
  "cwd": "/path/to/repo",
  "permission_mode": "read-only"
}
```

### 4. `compare_clis`
Queries 2–13 backends in parallel using `Promise.allSettled` (one failure never breaks the batch).
- `clis` (`string[]`, required, 2–13 unique CLI names)
- `prompt` (`string`, required)
- `cwd` (`string`, optional)
- `permission_mode` (`string`, optional, default `"read-only"`)
- `models` (`Record<string, string>`, optional): Per-CLI model overrides, e.g. `{ "agy": "claude-sonnet-5-5-medium", "codex": "o3" }`.
- `timeout_ms` (`integer`, optional, default `180000`)

---

## Built-in Workflows (Antigravity Plugin)

When installed as an Antigravity plugin, `ai-cli-bridge` also bundles:
1. **Smart Routing Rules (`rules/AGENTS.md`)**:
   - Complex code review, architecture trade-offs, and tough debugging → defaults to `codex`.
   - Lightweight mechanical text tasks (translation, simple formatting) → local `ollama` (`qwen3.5:9b`, official models `<= 6 GB`), keeping high-judgment writing/polishing/summarization on the main model.
   - `agy` calls → defaults to `gemini-4-neon-medium` and asks before switching to Antigravity's Claude/GPT pool.
2. **Dual-Track Async Delegation (`skills/ai-cli-bridge/SKILL.md`)**:
   - Launches a lightweight background subagent (`Model: "flash"` with MCP access) to wait for slower external CLIs while the main thread keeps coding.
3. **3-Round Multi-AI Roundtable Meeting Template (`skills/ai-cli-bridge/SKILL.md`)**:
   - **Pre-flight quota reminder**: States estimated calls (`N participants × 3 rounds`) before starting.
   - **Round 1**: Blind independent positions via `compare_clis`.
   - **Round 2**: Cross-critique via `ask_cli` with `session_id` resume.
   - **Round 3**: Convergence & final vote → Chair synthesizes structured minutes.
   - **Dropout resilience**: Automatically marks quota-exhausted / 429 / offline models without blind retries and continues gracefully with remaining participants.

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

### 2. Other AI CLIs & MCP Clients (Standalone MCP Server)

Clone to any permanent directory (no `.gemini` folder required):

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

#### Grok Build / dsh-tui / Cursor / Claude Desktop / Windsurf / Any Standard MCP Client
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

> **Tip (Avoid Self-Recursion):** When registering `ai-cli-bridge` inside a CLI (e.g., Claude Code), use it to call *other* backends (`codex`, `gemini`, `ollama`, etc.) rather than invoking itself recursively.

---

## HTTP MCP Mode (Streamable HTTP)

Start the HTTP MCP server from the project directory:

```bash
node server/index.mjs --http
```

- Default endpoint: `http://127.0.0.1:3845/mcp` (`POST` JSON-RPC 2.0; returns `202 Accepted` for notifications).
- Health check: `GET http://127.0.0.1:3845/healthz`.
- Non-loopback binds (`--host 0.0.0.0`) **require** `AI_CLI_BRIDGE_HTTP_TOKEN` (enforced via `Authorization: Bearer <token>` with `crypto.timingSafeEqual`). Always place a reverse proxy with HTTPS in front of any remote bind.

Example HTTP MCP client configuration:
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
*(Omit `headers` for a loopback server without a token.)*

---

## Configuration & Environment Variables

| Option / Env Var | Default | Description |
| :--- | :--- | :--- |
| `--http` / `AI_CLI_BRIDGE_TRANSPORT=http` | `stdio` | Switch transport from stdio to Streamable HTTP |
| `--host <addr>` / `AI_CLI_BRIDGE_HTTP_HOST` | `127.0.0.1` | HTTP bind host (non-loopback requires token) |
| `--port <num>` / `AI_CLI_BRIDGE_HTTP_PORT` | `3845` | HTTP bind port |
| `AI_CLI_BRIDGE_HTTP_TOKEN` | *(unset)* | Require `Authorization: Bearer <token>` on all HTTP endpoints |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Local Ollama API base URL |
| `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA` | *(unset)* | Set to `1` to allow non-loopback `OLLAMA_HOST` |

---

## Security & Data Boundaries

- **Trusted local clients only**: This server trusts the local MCP client that spawns or connects to it; `permission_mode` defaults to `read-only`, while `workspace-write` / `full-access` are caller-controlled opt-ins.
- **Cloud vs. local data flow**: Cloud CLIs transmit prompts (and workspace files when `cwd` is passed) to their configured upstream APIs; `ollama` stays strictly on loopback unless `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA=1` is set.
- **Injection & temp file defenses**: `model` and `session_id` must start with alphanumeric characters and match strict allowlists; Windows `.cmd` invocations reject shell metacharacters and use `windowsVerbatimArguments: true`; temp prompt files (`grok`, `opencode`) live in `os.tmpdir()` and are deleted in `finally`.

## Troubleshooting

- **CLI shows `installed: false`**: Run `list_clis` and verify the CLI is installed in your `PATH` or its standard home directory (e.g. `~/.grok/bin`, `~/.qoder-cn/bin/qoderclicn`, `~/.kimi-code/bin`, `~/.minimax-code`).
- **Ollama fails with size/official error**: Only official library models (without `/` prefix) `<= 6.6 GB` are allowed by default (e.g. `qwen3.5:9b`). Ensure `ollama serve` is running locally.
- **Updates not taking effect in Antigravity**: Toggle the `ai-cli-bridge` plugin off and back on in Antigravity's Customizations page to restart the persistent MCP server process.

## Uninstall

- **Antigravity**: Disable or uninstall from the Customizations page, or remove `~/.gemini/config/plugins/ai-cli-bridge`.
- **Other CLIs / Clients**: Remove the `ai-cli-bridge` MCP entry (e.g. `claude mcp remove ai-cli-bridge` / `codex mcp remove ai-cli-bridge`) and delete the cloned folder.

## License

[MIT](./LICENSE)
