# AI CLI Bridge

[English](./README.md) | 简体中文

一个**零第三方依赖**的 Node.js 标准 MCP 服务端（同时打包为完整 Antigravity 插件），原生支持 **stdio** 与 **Streamable HTTP** 两种传输模式。将 **13 个主流云端/本地 AI CLI 与本地 Ollama** 统一封装为 4 个结构化 MCP 工具，支持单模型问答、多模型并发代码审查、会话续聊以及 **3 轮多 AI 圆桌会议**。

---

## 核心亮点

- **零外部依赖**：纯 Node.js 标准库单文件（`server/index.mjs`，仅需 Node.js >= 18，无需 `npm install`）。
- **双传输模式**：
  - **stdio（默认）**：不开端口、随宿主自动拉起与回收、冷启动 < 80ms。
  - **Streamable HTTP（`--http`）**：提供 `POST /mcp` 与 `GET /healthz`，默认仅监听回环地址，支持 Bearer Token（`timingSafeEqual`）与跨站 `Origin` 校验。
- **13 个后端全家桶**：Claude Code、Codex CLI、Gemini CLI、DeepSeek Harness（`dsh-tui`）、OpenCode、Grok Build、Qoder CN、MiniMax Code、Kimi Code、GitHub Copilot CLI、腾讯 CodeBuddy、Antigravity CLI（`agy`）及本地 Ollama。
- **默认安全加固**：
  - 所有后端默认锁定 `permission_mode: "read-only"`，仅在显式传参时放开写权限。
  - 严格参数白名单与元字符拦截，杜绝 Windows `cmd.exe` 命令注入及以 `-` 开头的选项注入。
  - 完善的进程与资源防护：`stdin` 异步 `EPIPE` 防护、POSIX 进程组清理、Windows `taskkill /t /f`、2 MB 流式缓冲上限、临时文件落 `os.tmpdir()` 并在 `finally` 自动清理。
- **Antigravity 插件增强能力**：内置主动路由规则（`rules/AGENTS.md`）、后台轻量子代理双线异步调用、以及带**会前额度提醒**与**掉线/429 容错降级**的 **3 轮圆桌会议模板**（`skills/ai-cli-bridge/SKILL.md`）。

---

## 支持的 13 个后端对照表

| `cli` | 对应工具 | 非交互调用方式 | 默认（`read-only`） | 写权限 / 完全权限 | 会话续聊 | 备注 |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| `claude` | Claude Code | `claude -p --output-format json`（`stdin`） | `--permission-mode plan` | `acceptEdits` / `--dangerously-skip-permissions` | 支持（`--resume` / `-c`） | 继承本机 Claude Code 登录态与中转网关 |
| `codex` | Codex CLI | `codex exec --skip-git-repo-check --json -`（`stdin`） | `--sandbox read-only` | `workspace-write` / `danger-full-access` | 支持（`exec resume`） | 插件规则中默认首选的代码复核/排错主力 |
| `gemini` | Gemini CLI | `gemini --skip-trust -p "" -o json`（`stdin`） | `--approval-mode plan` | `auto_edit` / `yolo` | 支持（`--resume`） | 自动附加 `--skip-trust` 适配无界面目录 |
| `dsh-tui` | DeepSeek Harness | `dsh-tui dsh --profile headless --approval-policy never -` | `--permission-mode read-only` | `workspace-write` / `danger-full-access` | 支持（`--session-id`） | 绕过旧版适配器校验，兼容新版 DSH 运行时 |
| `opencode` | OpenCode CLI | `opencode run --format json -f <临时文件>` | 不加 `--auto` | `--auto` | 支持（`-s` / `-c`） | `model` 支持 `provider/model` 格式 |
| `grok` | Grok Build CLI | `grok --prompt-file <临时文件> --output-format json` | `--permission-mode plan` | `acceptEdits` / `bypassPermissions` | 支持（`-r` / `-c`） | 自动识别 `~/.grok/bin/grok` |
| `qodercn` | Qoder CN CLI | `qoderclicn -p --output-format json`（`stdin`） | 不加 `--yolo` | `--yolo` | 支持（`--resume` / `-c`） | 自动识别 `~/.qoder-cn/bin/qoderclicn/qoderclicn.exe`、`qodercn`、`qoderclicn`、`qodercli`、`qoder` |
| `minimax` | MiniMax Code | `mcode exec --input -`（`stdin`） | `--permission off` | `smart` / `full` | 支持（`--session` / `--continue`） | 自动识别 `~/.minimax-code/mcode` |
| `kimi` | Kimi Code | `kimi -p <prompt> --output-format text` | `--plan` | `-y` / `--auto` | 支持（`-S` / `-c`） | 自动识别 `~/.kimi-code/bin/kimi` |
| `copilot` | GitHub Copilot CLI | `copilot -s`（`stdin`） | 不加自动放行参数 | `--allow-all-tools` / `--yolo` | 不支持 | 不加 `-p` 以支持管道传入 `stdin` |
| `codebuddy` | 腾讯 CodeBuddy | `codebuddy -p --output-format json`（`stdin`） | 不加 `-y` | `-y` | 支持（`--resume` / `-c`） | 自动识别 `codebuddy` / `cbc` |
| `agy` | Antigravity CLI | `agy --output-format json --disable-slash-commands ... -p <prompt>` | `--mode plan` | `accept-edits` / `--dangerously-skip-permissions` | 支持（`--resume` / `-c`） | 默认 `gemini-4-neon-medium`；可通过 `model` 切反重力 Gemini 与 Claude/GPT 模型池 |
| `ollama` | 本地 Ollama | `POST /api/generate`（`stream: false, think: false`） | 天然只读 | 仅只读 | 不支持 | 默认仅回环地址，默认官方 `qwen3.5:9b`；强制无 `/` 官方模型且通过 `/api/tags` 校验体积 `<= 6.6 GB` |

---

## MCP 工具参数说明

### 1. `list_clis`
列出全部 13 个后端的安装状态、解析路径及是否支持续聊。
- `include_version`（`boolean`，可选，默认 `false`）：为 `true` 时逐个探测版本号。

### 2. `check_cli`
单项探测某个 CLI 是否已安装且可正常运行。
- `cli`（`string`，必填）：13 个支持的后端名称之一。

### 3. `ask_cli`
向单个后端发起非交互问答，返回结构化 JSON（`ok`、`exit_code`、`duration_ms`、`session_id`、`response`）。
- `cli`（`string`，必填）
- `prompt`（`string`，必填）
- `cwd`（`string`，可选）：指定工作区目录，便于外部 CLI 读取项目上下文。
- `permission_mode`（`"read-only" | "workspace-write" | "full-access"`，可选，默认 `"read-only"`）
- `model`（`string`，可选）：指定模型（如 `o3`、`claude-sonnet-5-5-medium`、`qwen3.5:9b`、`provider/model`）。
- `session_id`（`string`，可选）：传入上次返回的会话 ID 续聊，或传 `"latest"` 续接当前目录最近一次会话。
- `timeout_ms`（`integer`，可选，默认 `180000`，上限 `600000`）
- `raw_output`（`boolean`，可选，默认 `false`）：为 `true` 时附带原始 stdout/stderr 片段用于排障。

调用示例：
```json
{
  "cli": "codex",
  "prompt": "审查 server/index.mjs 是否存在安全边界漏洞。",
  "cwd": "/path/to/repo",
  "permission_mode": "read-only"
}
```

### 4. `compare_clis`
通过 `Promise.allSettled` 并发调用 2–13 个后端（单点失败不影响其余模型返回）。
- `clis`（`string[]`，必填，2–13 个不重复后端名）
- `prompt`（`string`，必填）
- `cwd`（`string`，可选）
- `permission_mode`（`string`，可选，默认 `"read-only"`）
- `models`（`Record<string, string>`，可选）：按后端分别覆盖模型，例如 `{ "agy": "claude-sonnet-5-5-medium", "codex": "o3" }`。
- `timeout_ms`（`integer`，可选，默认 `180000`）

---

## 内置进阶工作流（Antigravity 插件）

作为 Antigravity 插件安装后，额外自带三套开箱即用的协作能力：
1. **智能主动路由（`rules/AGENTS.md`）**：
   - 重要代码复核、复杂架构权衡、疑难 Bug 排错 → 默认优先 `codex`；
   - 翻译、简单格式转换等轻量机械文本活 → 本地 `ollama`（`qwen3.5:9b`，仅官方模型 `<= 6 GB`），润色/摘要/改写/要点提取等高质量任务保留给主模型亲自完成；
   - `agy` 后端 → 默认 `gemini-4-neon-medium`，调用前先确认是否切反重力 Claude/GPT 池。
2. **双线异步开工（`skills/ai-cli-bridge/SKILL.md`）**：
   - 当外部模型耗时较长且主线还有独立工作时，自动派轻量后台子代理（`flash` + MCP 权限）异步发请求并等待回调，主线不阻塞。
3. **3 轮多 AI 圆桌会议模板（`skills/ai-cli-bridge/SKILL.md`）**：
   - **会前额度提醒**：提前告知预计调用次数（`参会人数 × 3 轮`），确认各池额度充足；
   - **第 1 轮**：`compare_clis` 盲投独立立场；
   - **第 2 轮**：带 `session_id` 交叉质询、互相挑刺与吸收亮点；
   - **第 3 轮**：终局收敛与表决 → 主持人输出结构化会议纪要；
   - **掉线容错**：遇 429 / 额度耗尽 / 网络中断自动标为掉线、不盲目重试，由其余在线模型与主持人平滑收尾。

---

## 安装与接入

### 1. Antigravity（完整插件：MCP + Skill + 路由规则）

直接克隆到 Antigravity 插件目录，无需重启自动生效：

**macOS / Linux：**
```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/.gemini/config/plugins/ai-cli-bridge
```

**Windows (PowerShell)：**
```powershell
git clone https://github.com/linuxlemon256/ai-cli-bridge.git "$HOME\.gemini\config\plugins\ai-cli-bridge"
```

### 2. 其他 AI CLI / MCP 客户端（独立 MCP Server，无需 `.gemini` 目录）

先将仓库克隆到任意固定目录：

```bash
git clone https://github.com/linuxlemon256/ai-cli-bridge.git ~/tools/ai-cli-bridge
```

将下方配置中的 `/path/to/ai-cli-bridge/server/index.mjs` 替换为你的实际绝对路径（Windows 示例：`C:/tools/ai-cli-bridge/server/index.mjs`）。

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

#### Grok Build / dsh-tui / Cursor / Claude Desktop / Windsurf / 其他标准 MCP 客户端
在 `mcpServers` JSON 配置中添加：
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

> **防套娃提示**：把 `ai-cli-bridge` 接进某个 CLI（如 Claude Code）后，请用它调用**其他**后端（如 `codex`、`gemini`、`ollama`），避免自己递归调用自己。

---

## HTTP MCP 模式（Streamable HTTP）

在项目目录中运行：

```bash
node server/index.mjs --http
```

- 默认端点：`http://127.0.0.1:3845/mcp`（`POST` 接收 JSON-RPC 2.0，通知类请求返回 `202 Accepted`）。
- 健康检查：`GET http://127.0.0.1:3845/healthz`。
- 绑定非回环地址（如 `--host 0.0.0.0`）时**强制要求**设置 `AI_CLI_BRIDGE_HTTP_TOKEN`（校验 `Authorization: Bearer <token>`）；远程访问请务必前置 HTTPS 反向代理。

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
*（本机回环且未配 Token 时可省略 `headers`。）*

---

## 启动参数与环境变量

| 参数 / 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--http` / `AI_CLI_BRIDGE_TRANSPORT=http` | `stdio` | 切换为 Streamable HTTP 传输模式 |
| `--host <地址>` / `AI_CLI_BRIDGE_HTTP_HOST` | `127.0.0.1` | HTTP 监听地址（非回环必须配置 Token） |
| `--port <端口>` / `AI_CLI_BRIDGE_HTTP_PORT` | `3845` | HTTP 监听端口 |
| `AI_CLI_BRIDGE_HTTP_TOKEN` | *(空)* | 为所有 HTTP 接口开启 Bearer Token 鉴权 |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | 本地 Ollama 服务地址 |
| `AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA` | *(空)* | 设为 `1` 才允许连接非回环地址的 Ollama |

---

## 安全与数据边界

- **仅限受信任的本地客户端**：服务端信任拉起或连接它的本地 MCP 客户端；`permission_mode` 默认 `read-only`，`workspace-write` / `full-access` 需由调用方显式指定。
- **云端与本地数据流向**：云端 CLI 会将提示词（及传入 `cwd` 时的工作区上下文）发往各自配置的上游 API；`ollama` 默认严格限制在本机回环地址且禁用 HTTP 重定向。
- **注入与临时文件防护**：`model` / `session_id` 必须字母或数字开头且匹配白名单；Windows `.cmd` 调用禁用 shell 元字符并启用 `windowsVerbatimArguments: true`；临时提示词文件（`grok`、`opencode`）写入 `os.tmpdir()` 并在 `finally` 自动删除。

## 常见问题排查

- **某个 CLI 显示 `installed: false`**：调用 `list_clis` 查看路径，确认已安装到 `PATH` 或默认目录（如 `~/.grok/bin`、`~/.qoder-cn/bin/qoderclicn`、`~/.kimi-code/bin`、`~/.minimax-code`）。
- **Ollama 报模型不合法或超限**：默认只放行无 `/` 前缀的官方模型且体积 `<= 6.6 GB`（如 `qwen3.5:9b`），请确保本机 Ollama 服务已启动。
- **Antigravity 更新代码后未生效**：在 Customizations 页面将 `ai-cli-bridge` 插件开关一次，即可重启常驻 MCP 进程加载新版。

## 卸载

- **Antigravity**：在 Customizations 页面直接禁用或卸载，或删除 `~/.gemini/config/plugins/ai-cli-bridge`。
- **其他 CLI / 客户端**：移除对应的 `ai-cli-bridge` MCP 条目（如 `claude mcp remove ai-cli-bridge` / `codex mcp remove ai-cli-bridge`）并删除克隆目录即可。

## 开源协议

[MIT](./LICENSE)
