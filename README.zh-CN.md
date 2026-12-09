<p align="center">
  <img src="./assets/logo.svg" width="88" height="88" alt="AI CLI Bridge logo" />
</p>

<h1 align="center">AI CLI Bridge</h1>

<p align="center">
  <strong>零第三方依赖的 Node.js MCP 服务端与 Antigravity 插件，统一桥接 13 款主流 AI CLI 与本地 Ollama。</strong>
</p>

<p align="center">
  <a href="https://github.com/linuxlemon256/ai-cli-bridge/releases/tag/v1.4.2"><img src="https://img.shields.io/badge/release-v1.4.2-38BDF8?style=flat-square" alt="Release v1.4.2" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-34D399?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-818CF8?style=flat-square" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/dependencies-0-34D399?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/MCP-stdio%20%7C%20Streamable%20HTTP-0EA5E9?style=flat-square" alt="MCP Transports" />
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

---

## 项目简介

**AI CLI Bridge** 用一个零外部依赖的纯 Node.js 标准 MCP 服务端（`server/index.mjs`）统一桥接本机已安装的 **13 款云端/本地 AI CLI 与 Ollama**，原生支持 **stdio** 与 **Streamable HTTP** 双传输模式。无论在 Antigravity、Claude Code、Codex、Gemini CLI、OpenCode 还是 Cursor 中，都能一键发起单模型问答、多模型并行 Code Review、全后端多轮续聊以及 3 轮 AI 圆桌会议。

```mermaid
flowchart LR
    Host["MCP 宿主 (Antigravity / Claude Code / Codex / Cursor)"]
    Bridge["ai-cli-bridge (纯 Node.js 零依赖 MCP)"]
    Cloud["12 款云端 AI CLI (默认只读)"]
    Local["本地 Ollama (/api/chat · qwen3.5:9b)"]

    Host -- "stdio / Streamable HTTP" --> Bridge
    Bridge --> Cloud
    Bridge --> Local
```

### 核心特点

- **零第三方依赖**：单文件纯 Node.js 标准库实现，无需 `npm install`，冷启动 < 80 ms。
- **双传输模式**：默认无端口 **stdio** 随宿主自动拉起回收；加 `--http` 即可切为 **Streamable HTTP** 服务（内置 Bearer Token 与 Origin 校验）。
- **全量 13 后端支持多轮续聊**：原生 CLI 续聊 + `ollama` (`/api/chat` LRU) / `copilot` 上下文续接，且 `compare_clis` 支持 `session_ids` 并发续聊。
- **默认安全加固**：全后端默认 `permission_mode: "read-only"`，严格拦截 `cmd.exe` 命令注入与 `-` 选项注入，内置进程树回收与 Ollama 官方/体积 Fail-Closed 校验。

---

## 快速上手

### 前置要求

- **Node.js >= 18**
- 本机已安装至少一款支持的 AI CLI（或本地已运行 **Ollama**）

### 方式一：Antigravity 插件（完整版：MCP + Skill + 路由规则）

直接克隆到 Antigravity 插件目录，无需重启自动加载：

```bash
# macOS / Linux
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/.gemini/config/plugins/ai-cli-bridge
```

```powershell
# Windows (PowerShell)
git clone https://github.com/linuxlemon256/ai-cli-bridge.git "$HOME\.gemini\config\plugins\ai-cli-bridge"
```

### 方式二：其他 AI CLI / MCP 客户端（独立 MCP Server）

克隆到任意固定目录（无需 `.gemini` 文件夹）：

```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/tools/ai-cli-bridge
```

将下方配置中的 `/path/to/ai-cli-bridge/server/index.mjs` 替换为你的实际**绝对路径**：

<details>
<summary><strong>Claude Code / Codex CLI / Gemini CLI（一行命令接入）</strong></summary>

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
<summary><strong>OpenCode（<code>opencode.json</code>）</strong></summary>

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
<summary><strong>Cursor / Claude Desktop / Windsurf / Grok / dsh-tui（标准 <code>mcpServers</code>）</strong></summary>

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

> **防套娃提示**：在某个 CLI（如 Claude Code）里接入 `ai-cli-bridge` 后，请用它调用**其他**后端，避免递归调用自身。

### 方式三：Streamable HTTP 模式

```bash
node server/index.mjs --http
# 端点：http://127.0.0.1:3845/mcp（POST JSON-RPC 2.0）
# 探活：http://127.0.0.1:3845/healthz
```

绑定非回环地址（如 `--host 0.0.0.0`）时**强制要求**配置 `AI_CLI_BRIDGE_HTTP_TOKEN`（`Authorization: Bearer <token>`，使用 `crypto.timingSafeEqual` 校验），远程访问请前置 HTTPS 反向代理。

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

## 支持的 13 个后端

| `cli` | 对应工具 | 默认（`read-only`） | 多轮续聊 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `claude` | Claude Code | `--permission-mode plan` | 原生（`--resume` / `-c`） | `-p --output-format json`（`stdin`） |
| `codex` | Codex CLI | `--sandbox read-only` | 原生（`exec resume --all`） | `codex exec --skip-git-repo-check --json -` |
| `gemini` | Gemini CLI | `--approval-mode plan` | 原生（`--resume`） | `--skip-trust -p "" -o json`（`stdin`） |
| `dsh-tui` | DeepSeek Harness | `--permission-mode read-only` | 原生（`--session-id`） | `dsh --profile headless --json` |
| `opencode` | OpenCode CLI | 不加 `--auto` | 原生（`-s` / `-c`） | `run --format json -f <临时文件>` |
| `grok` | Grok Build CLI | `--permission-mode plan` | 原生（`-r` / `-c`） | `--prompt-file <临时文件> --output-format json` |
| `qodercn` | Qoder CN CLI | 不加 `--yolo` | 原生（`--resume` / `-c`） | 自动识别 `qoderclicn` / `qodercn` / `qodercli` / `qoder` |
| `minimax` | MiniMax Code | `--permission off` | 原生（`--session` / `--continue`） | `mcode exec --input - --output-format json` |
| `kimi` | Kimi Code | `--plan` | 原生（`-S` / `-c`） | `kimi -p <prompt> --output-format stream-json` |
| `copilot` | GitHub Copilot CLI | 不加自动放行参数 | 桥接层上下文续接 | `copilot -s`（`stdin`） |
| `codebuddy` | 腾讯 CodeBuddy | 不加 `-y` | 原生（`--resume` / `-c`） | 自动识别 `codebuddy` / `cbc` |
| `agy` | Antigravity CLI | 无界面默认自动拒写 | 原生（`--resume` / `-c`） | 默认 `gemini-4-neon-medium`，支持反重力 Gemini 与 Claude/GPT 池 |
| `ollama` | 本地 Ollama | 仅只读 | 桥接层 LRU（`/api/chat`） | 默认仅回环，默认官方 `qwen3.5:9b`（`<= 6.6 GB` Fail-Closed） |

---

## MCP 工具参考

| 工具名 | 用途 | 核心参数 |
| :--- | :--- | :--- |
| `list_clis` | 列出 13 个后端安装状态、解析路径与续聊能力 | `include_version`（`boolean`，默认 `false`） |
| `check_cli` | 通过版本命令检测单个 CLI 是否可运行 | `cli` *（必填）* |
| `ask_cli` | 向单个后端发起非交互问答 | `cli`, `prompt`, `cwd`, `permission_mode`, `model`, `session_id`, `timeout_ms`, `raw_output` |
| `compare_clis` | 并发调用 2–13 个后端（`Promise.allSettled` 隔离失败） | `clis`, `prompt`, `cwd`, `permission_mode`, `models`, `session_ids`, `timeout_ms` |

<details>
<summary><strong><code>ask_cli</code> 与 <code>compare_clis</code> 调用示例</strong></summary>

```json
// ask_cli
{
  "cli": "codex",
  "prompt": "审查 server/index.mjs 的安全边界与异常清理逻辑。",
  "cwd": "/path/to/repo",
  "permission_mode": "read-only"
}
```

```json
// compare_clis（带并发多轮续聊）
{
  "clis": ["codex", "claude", "qodercn"],
  "prompt": "第 2 轮交叉质询：指出其他方案的 1 个漏洞并修正你的建议。",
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

## 内置协作工作流（Antigravity 插件）

1. **智能主动路由（`rules/AGENTS.md`）**：重要代码复核、架构权衡与疑难排错默认优先 `codex`；纯机械翻译/格式转换交给本地 `ollama`（`qwen3.5:9b`）；调用 `agy` 前确认是否切反重力 Claude/GPT 池。
2. **双线异步开工（`skills/ai-cli-bridge/SKILL.md`）**：耗时外部调用交由轻量后台子代理（`flash` + MCP 权限）异步等待并提炼摘要，主线零阻塞继续写代码。
3. **3 轮多 AI 圆桌会议（`skills/ai-cli-bridge/SKILL.md`）**：会前额度提醒 → 第 1 轮盲投立场 → 第 2 轮带 `session_id` 交叉挑刺 → 第 3 轮终局收敛与主持人纪要，内置 429/掉线平滑降级。

---

## 启动参数与环境变量

| 参数 / 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--http` / `AI_CLI_BRIDGE_TRANSPORT=http` | `stdio` | 切换为 Streamable HTTP 模式 |
| `--host <地址>` / `AI_CLI_BRIDGE_HTTP_HOST` | `127.0.0.1` | HTTP 监听地址（非回环必须设 Token） |
| `--port <端口>` / `AI_CLI_BRIDGE_HTTP_PORT` | `3845` | HTTP 监听端口 |
| `AI_CLI_BRIDGE_HTTP_TOKEN` | *(空)* | 为所有 HTTP 接口开启 Bearer Token 鉴权 |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | 本地 Ollama 服务地址 |
| `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA` | *(空)* | 设为 `1` 才允许连接非回环地址的 Ollama |

---

## 安全与数据边界

- **仅限受信任的本地客户端**：`permission_mode` 默认 `read-only`，`workspace-write` / `full-access` 需由调用方显式指定。
- **云端与本地数据流向**：云端 CLI 会将提示词（及传入 `cwd` 时的工作区上下文）发往各自配置的上游 API；`ollama` 默认严格限制在回环地址且禁用 HTTP 重定向。
- **注入与进程防护**：`model`/`session_id` 强制字母数字开头白名单；Windows `.cmd` 启用 `windowsVerbatimArguments: true` 并拦截元字符；2 MB 流式缓冲上限、异步 `stdin` EPIPE 防护、`os.tmpdir()` 临时文件 `finally` 自动清理。

---

## 项目结构

```text
ai-cli-bridge/
├── plugin.json                    # Antigravity 插件清单
├── mcp_config.json                # 插件 stdio MCP 注册配置
├── server/
│   └── index.mjs                  # 零依赖 MCP 服务端（stdio + Streamable HTTP）
├── skills/ai-cli-bridge/SKILL.md  # 双线异步与三轮圆桌会议模板
├── rules/AGENTS.md                # 主动路由与额度纪律规则
├── assets/logo.svg                # 插件图标
├── README.md / README.zh-CN.md    # 中英文双语文档
└── LICENSE                        # MIT 开源协议
```

## 常见问题排查

- **某个 CLI 显示 `installed: false`**：确认已加入 `PATH` 或位于标准目录（`~/.grok/bin`、`~/.qoder-cn/bin/qoderclicn`、`~/.kimi-code/bin`、`~/.minimax-code`）。
- **Ollama 报错拒绝**：默认仅放行无 `/` 前缀的官方模型且体积 `<= 6.6 GB`，并确保本地 `ollama serve` 已运行。
- **Antigravity 更新后未生效**：在 Customizations 页面将 `ai-cli-bridge` 开关一次，重启常驻 MCP 进程即可。

## 卸载

- **Antigravity**：在 Customizations 页面禁用/卸载，或删除 `~/.gemini/config/plugins/ai-cli-bridge`。
- **其他客户端**：移除对应的 `ai-cli-bridge` MCP 条目（如 `claude mcp remove ai-cli-bridge`）并删除克隆目录。

## 贡献与协议

欢迎提交 Issue 与 Pull Request！请保持 `server/index.mjs` 零第三方依赖且默认只读。

基于 [MIT License](./LICENSE) 开源。
