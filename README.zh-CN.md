# AI CLI Bridge

[English](./README.md) | 简体中文

一个**零第三方依赖**的标准 MCP 服务端（同时打包为 Antigravity 插件），原生支持 **stdio** 与 **Streamable HTTP** 两种传输模式，用于统一桥接本机已安装的各类 AI CLI 与本地 Ollama，实现单模型问答、多模型并发交叉评审以及会话续聊。

## 支持的 13 个后端

- **云端驱动 CLI**（提示词及可选的工作区上下文会发送至对应 CLI 自身配置的模型服务商）：
  - `claude`（Claude Code）
  - `codex`（Codex CLI）
  - `gemini`（Gemini CLI）
  - `dsh-tui`（DeepSeek Harness CLI）
  - `opencode`（OpenCode CLI）
  - `grok`（Grok Build CLI）
  - `qodercn`（Qoder CN CLI —— 自动识别 `~/.qoder-cn/bin/qoderclicn/qoderclicn.exe`、`qodercn`、`qoderclicn`、`qodercli`、`qoder`）
  - `minimax`（MiniMax Code —— `mcode exec`）
  - `kimi`（Kimi Code —— `kimi -p`）
  - `copilot`（GitHub Copilot CLI —— `copilot -s`）
  - `codebuddy`（腾讯 CodeBuddy CLI —— `codebuddy` / `cbc -p`）
  - `agy`（Antigravity CLI —— `agy -p`，默认 `gemini-4-neon-medium`；可通过 `model` 切到反重力账号下的 Gemini 与 Claude/GPT 模型池）
- **本地推理**：
  - `ollama`（本地 Ollama 回环 HTTP API，默认官方 `qwen3.5:9b`；强制仅允许无 `/` 社区前缀的官方模型，并通过 `/api/tags` 强制校验本地体积 `<= 6.6 GB`）

## 核心特性

- **零外部依赖**：纯 Node.js 标准库单文件（`server/index.mjs`，仅需 Node.js >= 18，无需 `npm install`）。
- **默认安全只读**：`permission_mode` 默认为 `read-only`，仅在显式传参时才开启 `workspace-write` 或 `full-access`；对参数做严格白名单校验，防止 shell 与选项注入。
- **4 个 MCP 工具**：
  - `list_clis`：检测 13 个后端的本机安装路径与可用状态。
  - `check_cli`：调用指定 CLI 的版本命令验证其是否可正常运行。
  - `ask_cli`：非交互调用单个后端（支持 `model`、`cwd`、`permission_mode`、`session_id`、`timeout_ms`）。
  - `compare_clis`：并发调用 2–13 个后端（`Promise.allSettled` 隔离单点失败），适合代码交叉 Review 与方案对比。

---

## 安装与接入

### 1. Antigravity（完整插件：MCP + Skill + 主动路由规则）

直接克隆到 Antigravity 插件目录，无需重启，自动识别 `plugin.json` 并从插件根目录拉起 `server/index.mjs`：

**macOS / Linux：**
```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/.gemini/config/plugins/ai-cli-bridge
```

**Windows (PowerShell)：**
```powershell
git clone https://github.com/linuxlemon256/ai-cli-bridge.git "$HOME\.gemini\config\plugins\ai-cli-bridge"
```

---

### 2. 其他 AI CLI / MCP 客户端（独立 MCP Server，无需 `.gemini` 目录）

先将仓库克隆到任意固定目录：

```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/tools/ai-cli-bridge
```

将下方命令/配置中的 `/path/to/ai-cli-bridge/server/index.mjs` 替换为你的实际绝对路径（Windows 示例：`C:/tools/ai-cli-bridge/server/index.mjs`）。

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
在 `opencode.json` 中添加：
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

#### Grok Build CLI / dsh-tui / Cursor / Claude Desktop / Windsurf / 其他标准 MCP 客户端
在客户端的 `mcpServers` JSON 配置中添加：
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

> **防套娃提示**：当你把 `ai-cli-bridge` 接进某个 CLI（例如 Claude Code）时，请用它调用**其他**后端（如 `codex`、`gemini`、`ollama`），避免自己递归调用自己。

---

## HTTP MCP 模式（Streamable HTTP）

在项目目录中运行：

```sh
node server/index.mjs --http
```

- 默认监听地址为 `http://127.0.0.1:3845/mcp`，可通过 `--host` 和 `--port` 修改，也可通过设置环境变量 `AI_CLI_BRIDGE_TRANSPORT=http` 开启 HTTP 模式。
- `POST /mcp` 接收 JSON-RPC 2.0 请求并返回 JSON 响应；`GET /healthz` 用于健康检查。
- 设置环境变量 `AI_CLI_BRIDGE_HTTP_TOKEN` 后，所有请求（含 `/healthz`）均强制校验 `Authorization: Bearer <token>`；绑定非回环地址时必须设置该 Token，远程暴露请前置 HTTPS 反向代理。

支持 Streamable HTTP 的客户端配置示例：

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

未设置 Token 的本机回环服务可省略 `headers` 字段。

## 安全与数据边界

- **仅限受信任的本地客户端**：本 MCP 服务默认信任拉起它的本地客户端；`permission_mode` 默认为 `read-only`，`workspace-write` / `full-access` 需由调用方显式指定。
- 调用云端 CLI 会将提示词（以及传入 `cwd` 时的工作区上下文）发送到对应 CLI 自身配置的上游 API。
- `ollama` 默认仅允许连接本机回环地址（`127.0.0.1` / `localhost` / `::1`）且禁用 HTTP 重定向；仅当明确需要连远端 Ollama 时才设置 `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA=1`。
- `grok` 与 `opencode` 使用的临时提示词文件写入系统临时目录（POSIX 下 `0600` 权限），并在 `finally` 中自动清理。

## 卸载

- **Antigravity**：在 Customizations 页面直接禁用/卸载，或删除 `~/.gemini/config/plugins/ai-cli-bridge`。
- **其他 CLI / 客户端**：移除对应的 `ai-cli-bridge` MCP 配置项（如 `claude mcp remove ai-cli-bridge` / `codex mcp remove ai-cli-bridge`）并删除克隆目录即可。

## 开源协议

[MIT](./LICENSE)
