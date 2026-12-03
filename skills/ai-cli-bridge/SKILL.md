---
name: ai-cli-bridge
description: Use the ai-cli-bridge MCP server to call local AI CLIs (claude, codex, gemini, dsh-tui, opencode, grok) for second opinions, parallel multi-model code reviews, cross-checks, or delegating specialized tasks with read-only defaults and session resume.
---

# AI CLI Bridge

Use the `ai-cli-bridge` MCP tools (`list_clis`, `check_cli`, `ask_cli`, `compare_clis`) instead of shelling out directly to external AI CLIs. The MCP server runs in the host environment with full PATH/auth access, avoids Windows PowerShell execution policy and quoting pitfalls, and enforces `read-only` mode by default.

## Supported CLIs

| `cli` value | Underlying CLI | Typical Strengths |
| :--- | :--- | :--- |
| `claude` | Claude Code (`claude -p`) | Deep reasoning, architecture review, nuanced code critique |
| `codex` | Codex CLI (`codex exec`) | Code-focused debugging, patch review, test/edge-case analysis |
| `gemini` | Gemini CLI (`gemini -p`) | Large-context synthesis, cross-check perspective |
| `dsh-tui` | DeepSeek Harness (`dsh-tui run`) | DeepSeek / multi-provider routing (`provider/model`) |
| `opencode` | OpenCode CLI (`opencode run`) | Multi-provider coding agent (`provider/model`) |
| `grok` | Grok Build CLI (`grok --prompt-file`) | Fast reasoning & alternate model perspective |
| `qodercn` | Qoder CN CLI (`qodercn` / `qoderclicn` / `qodercli` / `qoder -p`) | Qoder coding agent (`--model`, `--resume`, `-c`, `--yolo`) |
| `minimax` | MiniMax Code (`mcode exec --input -`) | MiniMax coding agent (`--permission off/smart/full`, `--model`, `--session`, `--continue`) |
| `kimi` | Kimi Code (`kimi -p`) | Moonshot Kimi coding agent (`--plan` / `-y` / `--auto`, `-m`, `-S`, `-c`) |
| `copilot` | GitHub Copilot CLI (`copilot -s`) | GitHub Copilot CLI (`--model`, `--allow-all-tools` / `--yolo`) |
| `codebuddy` | Tencent CodeBuddy CLI (`codebuddy` / `cbc -p`) | Tencent CodeBuddy coding agent (`--output-format json`, `--model`, `--resume`, `-y`) |
| `agy` | Antigravity CLI (`agy -p`, default `gemini-4-neon-medium`) | Antigravity account pool; before invoking `agy`, ask the user whether to stay on default `gemini-4-neon-medium` or switch to Antigravity's Claude/GPT pool (e.g. `claude-sonnet-5-5-medium` / `claude-opus-5-5-high`) |
| `ollama` | Local Ollama (`http://127.0.0.1:11434`, default `qwen3.5:9b`) | Lightweight local tasks such as translation & simple format conversion (official models <= 6GB only; keep polishing/summarizing/rewriting/key-point extraction on the main model) |

## Tool Usage Guidelines

1. **Discovery / Troubleshooting**
   - Call `list_clis` (fast) or `check_cli` (runs `--version`) if a CLI fails or before a large multi-model run when status is uncertain.
2. **Default to `read-only`**
   - Always keep `permission_mode: "read-only"` (the default) for Q&A, design review, code review, and second opinions.
   - Only pass `permission_mode: "workspace-write"` or `"full-access"` when the user explicitly asks the external CLI to edit files or run commands in `cwd`.
3. **Parallel Cross-Checks**
   - Use `compare_clis` when the user wants multiple models to review the same code, compare architectures, or verify a tricky conclusion.
   - Summarize agreements, disagreements, and unique insights rather than dumping raw JSON verbatim.
4. **Session Continuity**
   - When `ask_cli` returns a non-null `session_id`, pass it back in follow-up calls on the same topic instead of re-sending the entire history.
   - Use `session_id: "latest"` only when the user explicitly wants to continue the most recent session in that `cwd`.
5. **Working Directory (`cwd`)**
   - When asking a CLI to inspect repository files, pass the workspace path in `cwd` so the CLI resolves relative paths correctly.
6. **Dual-Track Async Delegation (Non-Blocking)**
   - When an external CLI call is likely to take 15+ seconds (e.g. `codex` review, `compare_clis`, or `ollama` batch translation) and you still have independent main-thread work to do, do not block the main turn waiting for the MCP call.
   - Instead, launch a lightweight background subagent with MCP access (`invoke_subagent` with `TypeName: "self"` and `Model: "flash"`, or `define_subagent` with `EnableMCPTools: true`, `EnableWriteTools: false`) using a clear role such as `Codex Code Reviewer` or `Local Ollama Translator`.
   - Instruct the subagent to call `ai-cli-bridge` in `read-only` mode (passing `cwd` and exact scope), wait for the response, and report back only a concise distilled summary plus any returned `session_id` (never raw JSON dumps).
   - Continue your main-thread work immediately; when the subagent's callback message arrives, verify and integrate its findings.

