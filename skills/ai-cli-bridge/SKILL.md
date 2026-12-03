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

## Multi-AI Roundtable / Meeting Template

When the user asks to hold a meeting, roundtable, or debate among multiple AIs (e.g., "开个会", "圆桌讨论", "让几个 AI 互相挑刺"), act as the **Chair (主持人)** and run this structured workflow in `read-only` mode:

### Pre-Flight Quota Reminder (会前额度提醒)
- Before launching a multi-round meeting or large `compare_clis` fan-out, **explicitly remind the user to confirm sufficient quota** across the selected CLIs/model pools, stating the expected call count (e.g., `N participants × 3 rounds = 3N calls`).
- If the user wants to conserve quota, offer to reduce rounds (e.g., 1–2 rounds) or switch to lighter models.

### Default Setup
- **Participants**: Use the CLIs the user names (default 2–3 ready backends such as `codex`, `claude`, `qodercn`; if `agy` is included, confirm whether to stay on `gemini-4-neon-medium` or use Antigravity's Claude/GPT pool).
- **Rounds**: Default **3 rounds** (adjust if the user asks for 1 or 2 rounds).
- **Guardrail**: Keep each participant's response concise (≤ 250 words / 3–5 bullets) to stay fast and focused.

### Dropout & Quota-Exhaustion Handling (掉线/额度不足兜底)
Never stall or abort an entire meeting because one participant fails (quota exhausted, HTTP 429/401/403, timeout, or network error):
- **Do not blindly retry** a participant that fails with quota/auth/region errors (avoid burning extra retries or hanging).
- **Mark & preserve**: Mark the failed participant as `已掉线（原因简述）` from that round onward while preserving any earlier rounds it completed.
- **Graceful continuation**:
  - **≥ 2 active participants remain**: Continue the remaining rounds normally among active participants and note the dropout in the minutes.
  - **1 active participant remains**: Have the Chair (main agent) act as a constructive devil's advocate for the remaining wrap-up, or conclude early with the active participant's final stance.
  - **0 active participants remain**: Stop immediately, report the exact failure reasons, and synthesize the minutes from whatever earlier rounds succeeded plus the Chair's own analysis.

### Round 1 — Independent Positions (Blind, Parallel via `compare_clis`)
Send the same prompt to all participants via `compare_clis` (`permission_mode: "read-only"`):
> 「圆桌会议 · 第 1 轮独立发言」
> 议题：<TOPIC>
> 背景/约束：<CONTEXT>
> 请在 200 字以内独立给出：1) 核心立场/推荐方案；2) 最关键的 2 条理由；3) 你认为最大的 1 个风险或前提假设。

Record each participant's `session_id` (if returned) and summarize their Round 1 positions.

### Round 2 — Cross-Critique (Resume via `ask_cli` with `session_id`)
For each participant, send a concise digest of the *other* participants' Round 1 positions (passing that participant's `session_id` when supported):
> 「圆桌会议 · 第 2 轮交叉质询」
> 其他参会者的第 1 轮观点摘要：
> - <Peer A>: <summary>
> - <Peer B>: <summary>
> 请在 200 字以内回应：1) 指出其他观点中你最不认同的 1 个漏洞；2) 吸收对方最有价值的 1 个补充；3) 提出需要全员在第 3 轮聚焦解决的 1 个核心分歧。

### Round 3 — Convergence & Final Vote (Resume via `ask_cli` with `session_id`)
Distill the remaining open disputes from Round 2 and send them to all participants for final convergence:
> 「圆桌会议 · 第 3 轮终局收敛与表决」
> 第 2 轮交锋后的核心分歧与待决点：
> - <Dispute 1>
> - <Dispute 2>
> 请在 150 字以内做最终表态：1) 你的最终推荐方案与置信度（高/中/低）；2) 若仍有保留意见请一句话说明；3) 最关键的第 1 步落地动作。

*(Tip: Launch Round 2 and Round 3 calls in parallel or via lightweight background subagents when there are 3+ participants.)*

### Final Minutes Format (会议纪要输出模板)
Present the result cleanly to the user without dumping raw JSON:
1. **会议概览**：议题、参会 AI、轮次（默认 3 轮）
2. **第 1 轮 · 独立立场**（简明对比表）
3. **第 2 轮 · 交锋与质询**（每人挑出的核心漏洞与吸收点）
4. **第 3 轮 · 终局收敛与表决**（最终方案、置信度、保留意见）
5. **会议纪要与拍板建议**：
   - **达成共识**
   - **残留分歧**
   - **主持人综合建议**（附下一步可执行动作）


