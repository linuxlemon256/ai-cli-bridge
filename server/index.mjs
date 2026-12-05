#!/usr/bin/env node
/**
 * ai-cli-bridge MCP Server (Zero-dependency Node.js JSON-RPC 2.0)
 *
 * Bridges Antigravity to locally installed AI CLIs:
 *   claude, codex, gemini, dsh-tui, opencode, grok
 *
 * Supports newline-delimited stdio and Streamable HTTP.
 * Diagnostic logs are strictly written to stderr.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import http from "node:http";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, "..");
const TMP_DIR = path.join(os.tmpdir(), "ai-cli-bridge");

const SERVER_NAME = "ai-cli-bridge";
const SERVER_VERSION = "1.4.2";
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"];
const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_TIMEOUT_MS = 600_000;
const MAX_OUTPUT_CHARS = 60_000;
const MAX_BUFFER_CHARS = 2 * 1024 * 1024;
const MAX_BRIDGE_SESSIONS = 64;
const MAX_SESSION_TURNS = 24;
const BRIDGE_SESSIONS = new Map(); // sessionId -> { cli, messages: [{role, content}], updatedAt }
const LAST_BRIDGE_SESSION = new Map(); // cli -> sessionId

function saveBridgeTurn(cli, sessionId, userText, assistantText) {
  let id = sessionId && sessionId !== "latest" ? sessionId : null;
  if (!id || !BRIDGE_SESSIONS.has(id)) {
    id = `bridge-${cli}-${crypto.randomBytes(6).toString("hex")}`;
    BRIDGE_SESSIONS.set(id, { cli, messages: [], updatedAt: Date.now() });
  }
  const entry = BRIDGE_SESSIONS.get(id);
  entry.messages.push({ role: "user", content: userText });
  entry.messages.push({ role: "assistant", content: assistantText });
  if (entry.messages.length > MAX_SESSION_TURNS * 2) {
    entry.messages = entry.messages.slice(-MAX_SESSION_TURNS * 2);
  }
  entry.updatedAt = Date.now();
  LAST_BRIDGE_SESSION.set(cli, id);
  // LRU eviction
  if (BRIDGE_SESSIONS.size > MAX_BRIDGE_SESSIONS) {
    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [k, v] of BRIDGE_SESSIONS.entries()) {
      if (v.updatedAt < oldestTime) {
        oldestTime = v.updatedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) BRIDGE_SESSIONS.delete(oldestKey);
  }
  return id;
}

function resolveBridgeSession(cli, sessionId) {
  if (!sessionId) return null;
  const targetId = sessionId === "latest" ? LAST_BRIDGE_SESSION.get(cli) : sessionId;
  if (!targetId) return null;
  const entry = BRIDGE_SESSIONS.get(targetId);
  if (!entry || entry.cli !== cli) return null;
  return { id: targetId, messages: entry.messages };
}
const DEFAULT_OLLAMA_MODEL = "qwen3.5:9b";
const DEFAULT_AGY_MODEL = "gemini-4-neon-medium";
const OLLAMA_MAX_MODEL_BYTES = 6_600_000_000; // ~6.6 GB (covers official <= 6 GiB / 6.x GB builds)
const OLLAMA_BASE_URL = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "");

const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@#+-]{0,127}$/;
const SAFE_SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CMD_UNSAFE_RE = /[&|<>^%!\r\n]/;

const SUPPORTED_CLIS = [
  "claude",
  "codex",
  "gemini",
  "dsh-tui",
  "opencode",
  "grok",
  "qodercn",
  "minimax",
  "kimi",
  "copilot",
  "codebuddy",
  "agy",
  "ollama",
];
const PERMISSION_MODES = ["read-only", "workspace-write", "full-access"];

function logErr(msg) {
  process.stderr.write(`[${SERVER_NAME}] ${msg}\n`);
}

function ensureTmpDir() {
  if (!fs.existsSync(TMP_DIR)) {
    fs.mkdirSync(TMP_DIR, { recursive: true });
  }
}

function createTempPromptFile(prefix, content) {
  ensureTmpDir();
  const id = crypto.randomBytes(6).toString("hex");
  const filePath = path.join(TMP_DIR, `${prefix}-${Date.now()}-${id}.txt`);
  fs.writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600 });
  return filePath;
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup errors
  }
}

function truncateText(text, limit = MAX_OUTPUT_CHARS) {
  if (!text) return "";
  if (text.length <= limit) return text;
  const half = Math.floor(limit * 0.7);
  const tail = limit - half;
  return `${text.slice(0, half)}\n\n... [truncated ${text.length - limit} chars] ...\n\n${text.slice(-tail)}`;
}

function findInPath(candidates) {
  const pathEnv = process.env.PATH || process.env.Path || "";
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of candidates) {
      const full = path.join(dir, name);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          return full;
        }
      } catch {
        // skip unreadable dirs
      }
    }
  }
  return null;
}

function resolveCliBinary(cli) {
  const isWin = process.platform === "win32";
  const npmDir = process.env.APPDATA ? path.join(process.env.APPDATA, "npm") : "";
  const homeDir = os.homedir();

  if (cli === "grok") {
    const preferred = isWin
      ? [
          path.join(homeDir, ".grok", "bin", "grok.exe"),
          path.join(homeDir, ".grok", "bin", "grok.cmd"),
        ]
      : [path.join(homeDir, ".grok", "bin", "grok")];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    return findInPath(isWin ? ["grok.exe", "grok.cmd", "grok"] : ["grok"]);
  }

  if (cli === "qodercn") {
    const preferred = isWin
      ? [
          path.join(homeDir, ".qoder-cn", "bin", "qoderclicn", "qoderclicn.exe"),
          path.join(homeDir, ".qoder-cn", "entry", "qodercn.cmd"),
          path.join(homeDir, ".qoder-cn", "entry", "qoder-cn.cmd"),
        ]
      : [
          path.join(homeDir, ".qoder-cn", "bin", "qoderclicn", "qoderclicn"),
          path.join(homeDir, ".qoder-cn", "entry", "qodercn"),
        ];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    const names = ["qodercn", "qoderclicn", "qodercli", "qoder"];
    const dirs = [
      npmDir,
      path.join(homeDir, ".qoder-cn", "bin"),
      path.join(homeDir, ".qodercn", "bin"),
      path.join(homeDir, ".qoder", "bin"),
      path.join(homeDir, ".local", "bin"),
    ].filter(Boolean);
    const exts = isWin ? [".exe", ".cmd", ""] : [""];
    for (const dir of dirs) {
      for (const name of names) {
        for (const ext of exts) {
          const p = path.join(dir, `${name}${ext}`);
          if (fs.existsSync(p)) return p;
        }
      }
    }
    const pathCandidates = names.flatMap((n) => (isWin ? [`${n}.exe`, `${n}.cmd`, n] : [n]));
    return findInPath(pathCandidates);
  }

  if (cli === "minimax") {
    const preferred = isWin
      ? [
          path.join(homeDir, ".minimax-code", "mcode.cmd"),
          path.join(homeDir, ".minimax-code", "mcode.exe"),
        ]
      : [
          path.join(homeDir, ".minimax-code", "mcode"),
          path.join(homeDir, ".local", "bin", "mcode"),
        ];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    return findInPath(isWin ? ["mcode.exe", "mcode.cmd", "mcode"] : ["mcode"]);
  }

  if (cli === "kimi") {
    const preferred = isWin
      ? [
          path.join(homeDir, ".kimi-code", "bin", "kimi.exe"),
          path.join(homeDir, ".kimi-code", "bin", "kimi.cmd"),
        ]
      : [
          path.join(homeDir, ".kimi-code", "bin", "kimi"),
          path.join(homeDir, ".local", "bin", "kimi"),
        ];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    return findInPath(isWin ? ["kimi.exe", "kimi.cmd", "kimi"] : ["kimi"]);
  }

  if (cli === "codebuddy") {
    const names = ["codebuddy", "cbc"];
    if (isWin && npmDir) {
      for (const n of names) {
        const cmdPath = path.join(npmDir, `${n}.cmd`);
        if (fs.existsSync(cmdPath)) return cmdPath;
        const exePath = path.join(npmDir, `${n}.exe`);
        if (fs.existsSync(exePath)) return exePath;
      }
    }
    return findInPath(names.flatMap((n) => (isWin ? [`${n}.exe`, `${n}.cmd`, n] : [n])));
  }

  if (cli === "agy") {
    const localAppData = process.env.LOCALAPPDATA || "";
    const preferred = isWin
      ? [
          localAppData ? path.join(localAppData, "agy", "bin", "agy.exe") : "",
          localAppData ? path.join(localAppData, "agy", "bin", "agy.cmd") : "",
        ].filter(Boolean)
      : [
          path.join(homeDir, ".local", "bin", "agy"),
          "/usr/local/bin/agy",
        ];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    return findInPath(isWin ? ["agy.exe", "agy.cmd", "agy"] : ["agy"]);
  }

  if (cli === "ollama") {
    const localAppData = process.env.LOCALAPPDATA || "";
    const preferred = isWin && localAppData
      ? [path.join(localAppData, "Programs", "Ollama", "ollama.exe")]
      : ["/usr/local/bin/ollama", "/usr/bin/ollama"];
    for (const p of preferred) {
      if (fs.existsSync(p)) return p;
    }
    return findInPath(isWin ? ["ollama.exe", "ollama"] : ["ollama"]);
  }

  if (isWin && npmDir) {
    const cmdPath = path.join(npmDir, `${cli}.cmd`);
    if (fs.existsSync(cmdPath)) return cmdPath;
    const exePath = path.join(npmDir, `${cli}.exe`);
    if (fs.existsSync(exePath)) return exePath;
  }

  return findInPath(isWin ? [`${cli}.exe`, `${cli}.cmd`, cli] : [cli]);
}

function killProcessTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", String(pid), "/t", "/f"], {
        stdio: "ignore",
        windowsHide: true,
      });
      killer.on("error", () => {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // already exited
        }
      });
    } else {
      process.kill(-pid, "SIGKILL");
    }
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already exited
    }
  }
}

function quoteForCmd(arg) {
  if (arg === "") return '""';
  if (CMD_UNSAFE_RE.test(arg) || arg.includes('"')) {
    throw new Error("Argument contains disallowed shell metacharacters.");
  }
  if (/[\s()]/.test(arg)) {
    return `"${arg}"`;
  }
  return arg;
}

function spawnCli({ binary, args, cwd, stdinText, timeoutMs }) {
  return new Promise((resolve) => {
    const start = Date.now();
    const isWin = process.platform === "win32";
    const isBatch = isWin && /\.(cmd|bat)$/i.test(binary);

    let child;
    try {
      if (isBatch) {
        // Avoid PowerShell execution policy and strictly reject cmd metacharacters
        const cmdLine = `"${[quoteForCmd(binary), ...args.map(quoteForCmd)].join(" ")}"`;
        child = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", cmdLine], {
          cwd: cwd || process.cwd(),
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
          windowsVerbatimArguments: true,
        });
      } else {
        child = spawn(binary, args, {
          cwd: cwd || process.cwd(),
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
          stdio: ["pipe", "pipe", "pipe"],
          detached: !isWin,
          windowsHide: true,
        });
      }
    } catch (err) {
      resolve({
        exitCode: -1,
        stdout: "",
        stderr: err?.message || String(err),
        timedOut: false,
        durationMs: Date.now() - start,
      });
      return;
    }

    let stdout = "";
    let stderr = "";
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let settled = false;
    let killFallbackTimer = null;

    const finish = (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killFallbackTimer) clearTimeout(killFallbackTimer);
      resolve({
        exitCode,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - start,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child.pid);
      killFallbackTimer = setTimeout(() => finish(-1), 3_000);
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk) => {
      if (stdout.length < MAX_BUFFER_CHARS) {
        stdout += chunk.slice(0, MAX_BUFFER_CHARS - stdout.length);
      } else if (!stdoutTruncated) {
        stdoutTruncated = true;
      }
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < MAX_BUFFER_CHARS) {
        stderr += chunk.slice(0, MAX_BUFFER_CHARS - stderr.length);
      } else if (!stderrTruncated) {
        stderrTruncated = true;
      }
    });

    child.stdin.on("error", () => {
      // ignore async EPIPE if child closes stdin early
    });

    child.on("error", (err) => {
      stderr = stderr ? `${stderr}\n${err.message}` : err.message;
      finish(-1);
    });

    child.on("close", (code) => {
      finish(code ?? -1);
    });

    try {
      if (stdinText !== undefined && stdinText !== null) {
        child.stdin.write(stdinText, "utf8");
      }
      child.stdin.end();
    } catch {
      // ignore sync write errors if child exited early
    }
  });
}

function tryParseJson(str) {
  const trimmed = (str || "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function tryParseJsonLines(str) {
  const lines = (str || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const parsed = [];
  for (const line of lines) {
    if (line.startsWith("{") && line.endsWith("}")) {
      try {
        parsed.push(JSON.parse(line));
      } catch {
        // skip non-json log lines
      }
    }
  }
  return parsed;
}

function parseCliOutput(cli, stdout) {
  const raw = (stdout || "").trim();
  if (!raw) return { text: "", sessionId: null, status: null, deniedActions: null };

  // 1. Single JSON object output (claude, gemini, dsh-tui, grok, agy)
  const obj = tryParseJson(raw);
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    const sessionId =
      obj.session_id ||
      obj.sessionId ||
      obj.sessionID ||
      obj.thread_id ||
      obj.conversation_id ||
      obj.conversationId ||
      obj.session?.id ||
      obj.meta?.session_id ||
      obj.data?.session_id ||
      null;

    const status = typeof obj.status === "string" ? obj.status : null;
    const deniedActions =
      Array.isArray(obj.denied_actions) && obj.denied_actions.length > 0
        ? obj.denied_actions
        : null;

    const textCandidates = [
      obj.result,
      obj.response,
      obj.text,
      obj.content,
      obj.output,
      obj.message?.content,
    ];
    let text = textCandidates.find((v) => typeof v === "string") ?? null;

    if (text === null && Array.isArray(obj.messages)) {
      text = obj.messages
        .filter((m) => m.role === "assistant")
        .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
        .join("\n");
    }

    if (text !== null) {
      return { text: text.trim(), sessionId, status, deniedActions };
    }
  }

  // 2. JSONL / NDJSON event stream (codex --json, opencode --format json, dsh-tui stream-json)
  const events = tryParseJsonLines(raw);
  if (events.length > 0) {
    let sessionId = null;
    const chunks = [];

    for (const ev of events) {
      if (!sessionId) {
        sessionId =
          ev.thread_id ||
          ev.session_id ||
          ev.sessionId ||
          ev.sessionID ||
          ev.conversation_id ||
          ev.conversationId ||
          ev.session?.id ||
          ev.data?.session_id ||
          ev.part?.sessionID ||
          null;
      }

      // Codex JSONL
      if (cli === "codex" && ev.type === "item.completed" && ev.item) {
        if (ev.item.type === "agent_message" && typeof ev.item.text === "string") {
          chunks.push(ev.item.text);
        }
      }
      // OpenCode JSONL
      else if (cli === "opencode") {
        if (ev.type === "text" && typeof ev.part?.text === "string") {
          chunks.push(ev.part.text);
        } else if (typeof ev.text === "string") {
          chunks.push(ev.text);
        }
      }
      // Kimi / DSH / Generic JSONL
      else {
        if (typeof ev.result === "string") chunks.push(ev.result);
        else if (typeof ev.response === "string") chunks.push(ev.response);
        else if (typeof ev.delta === "string") chunks.push(ev.delta);
        else if (typeof ev.text === "string" && (!ev.role || ev.role === "assistant")) chunks.push(ev.text);
        else if (ev.role === "assistant" && typeof ev.content === "string") chunks.push(ev.content);
        else if (ev.type === "message" && ev.role === "assistant" && typeof ev.content === "string") {
          chunks.push(ev.content);
        } else if (typeof ev.message?.content === "string" && ev.message?.role === "assistant") {
          chunks.push(ev.message.content);
        }
      }
    }

    if (chunks.length > 0) {
      return { text: chunks.join("\n").trim(), sessionId, status: null, deniedActions: null };
    }
    if (sessionId) {
      return { text: raw, sessionId, status: null, deniedActions: null };
    }
  }

  return { text: raw, sessionId: null, status: null, deniedActions: null };
}

function buildInvocation(cli, { prompt, cwd, permissionMode, model, sessionId, timeoutMs }) {
  const mode = PERMISSION_MODES.includes(permissionMode) ? permissionMode : "read-only";
  const tempFiles = [];
  let args = [];
  let stdinText = null;

  switch (cli) {
    case "claude": {
      args.push("-p", "--output-format", "json");
      if (mode === "read-only") {
        args.push("--permission-mode", "plan");
      } else if (mode === "workspace-write") {
        args.push("--permission-mode", "acceptEdits");
      } else if (mode === "full-access") {
        args.push("--dangerously-skip-permissions");
      }
      if (model) args.push("--model", model);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("--resume", sessionId);
      }
      stdinText = prompt;
      break;
    }

    case "codex": {
      const codexSandbox =
        mode === "workspace-write"
          ? "workspace-write"
          : mode === "full-access"
            ? "danger-full-access"
            : "read-only";
      if (sessionId === "latest") {
        args.push("exec", "resume", "--skip-git-repo-check", "--json", "-c", `sandbox_mode=${codexSandbox}`);
        if (model) args.push("-m", model);
        args.push("--last");
      } else if (sessionId) {
        args.push("exec", "resume", "--skip-git-repo-check", "--json", "--all", "-c", `sandbox_mode=${codexSandbox}`);
        if (model) args.push("-m", model);
        args.push(sessionId);
      } else {
        args.push("exec", "--skip-git-repo-check", "--json");
        if (cwd) args.push("-C", cwd);
        args.push("--sandbox", codexSandbox);
        if (model) args.push("-m", model);
      }
      args.push("-");
      stdinText = prompt;
      break;
    }

    case "gemini": {
      args.push("--skip-trust", "-p", "", "-o", "json");
      if (mode === "read-only") {
        args.push("--approval-mode", "plan");
      } else if (mode === "workspace-write") {
        args.push("--approval-mode", "auto_edit");
      } else if (mode === "full-access") {
        args.push("--approval-mode", "yolo");
      }
      if (model) args.push("-m", model);
      if (sessionId) args.push("--resume", sessionId);
      stdinText = prompt;
      break;
    }

    case "dsh-tui": {
      // Route via `dsh-tui dsh --profile headless --json` to extract session_id & stay compatible with newer DSH runtimes
      args.push("dsh", "--profile", "headless", "--json", "--approval-policy", "never");
      if (mode === "read-only") {
        args.push("--permission-mode", "read-only");
      } else if (mode === "workspace-write") {
        args.push("--permission-mode", "workspace-write");
      } else if (mode === "full-access") {
        args.push("--permission-mode", "danger-full-access");
      }
      if (sessionId && sessionId !== "latest") {
        args.push("--session-id", sessionId);
      }
      args.push("-");
      stdinText = prompt;
      break;
    }

    case "opencode": {
      args.push("run", "--format", "json");
      if (mode === "workspace-write" || mode === "full-access") {
        args.push("--auto");
      }
      if (model) args.push("-m", model);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("-s", sessionId);
      }
      // Attach prompt via temp file to avoid cmd.exe quoting/length limits on Windows
      const promptFile = createTempPromptFile("opencode-prompt", prompt);
      tempFiles.push(promptFile);
      args.push("-f", promptFile, "Please respond to the instructions in the attached prompt file.");
      break;
    }

    case "grok": {
      const promptFile = createTempPromptFile("grok-prompt", prompt);
      tempFiles.push(promptFile);
      args.push("--prompt-file", promptFile, "--output-format", "json");
      if (mode === "read-only") {
        args.push("--permission-mode", "plan");
      } else if (mode === "workspace-write") {
        args.push("--permission-mode", "acceptEdits");
      } else if (mode === "full-access") {
        args.push("--permission-mode", "bypassPermissions");
      }
      if (cwd) args.push("--cwd", cwd);
      if (model) args.push("-m", model);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("-r", sessionId);
      }
      break;
    }

    case "qodercn": {
      args.push("-p", "--output-format", "json");
      if (mode === "workspace-write" || mode === "full-access") {
        args.push("--yolo");
      }
      if (model) args.push("--model", model);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("--resume", sessionId);
      }
      stdinText = prompt;
      break;
    }

    case "minimax": {
      args.push("exec", "--input", "-", "--output-format", "json");
      if (mode === "read-only") {
        args.push("--permission", "off");
      } else if (mode === "workspace-write") {
        args.push("--permission", "smart");
      } else if (mode === "full-access") {
        args.push("--permission", "full");
      }
      if (cwd) args.push("--cwd", cwd);
      if (model) args.push("--model", model);
      if (sessionId === "latest") {
        args.push("--continue");
      } else if (sessionId) {
        args.push("--session", sessionId);
      }
      if (timeoutMs) args.push("--timeout", `${Math.ceil(timeoutMs / 1000)}s`);
      stdinText = prompt;
      break;
    }

    case "kimi": {
      args.push("-p", prompt, "--output-format", "stream-json");
      if (mode === "read-only") {
        args.push("--plan");
      } else if (mode === "workspace-write") {
        args.push("-y");
      } else if (mode === "full-access") {
        args.push("--auto");
      }
      if (model) args.push("-m", model);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("-S", sessionId);
      }
      break;
    }

    case "copilot": {
      // Pipe prompt via stdin without -p (per Copilot CLI docs, piped stdin is ignored if -p is set)
      args.push("-s");
      if (mode === "workspace-write") {
        args.push("--allow-all-tools");
      } else if (mode === "full-access") {
        args.push("--yolo");
      }
      if (model) args.push("--model", model);
      const prevCopilot = resolveBridgeSession("copilot", sessionId);
      if (prevCopilot && prevCopilot.messages.length > 0) {
        const transcript = prevCopilot.messages
          .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
          .join("\n\n");
        stdinText = `Previous conversation:\n${transcript}\n\nUser: ${prompt}`;
      } else {
        stdinText = prompt;
      }
      break;
    }

    case "codebuddy": {
      args.push("-p", "--output-format", "json");
      if (mode === "workspace-write" || mode === "full-access") {
        args.push("-y");
      }
      if (model) args.push("--model", model);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("--resume", sessionId);
      }
      stdinText = prompt;
      break;
    }

    case "agy": {
      args.push("--output-format", "json", "--disable-slash-commands");
      if (mode === "workspace-write") {
        args.push("--mode", "accept-edits");
      } else if (mode === "full-access") {
        args.push("--dangerously-skip-permissions");
      }
      // Note: in read-only mode, omit `--mode plan` (ignored with `--disable-slash-commands`);
      // headless auto-deny enforces read-only safety without `--dangerously-skip-permissions`.
      args.push("--model", model || DEFAULT_AGY_MODEL);
      if (sessionId === "latest") {
        args.push("-c");
      } else if (sessionId) {
        args.push("--resume", sessionId);
      }
      if (timeoutMs) args.push("--print-timeout", `${Math.ceil(timeoutMs / 1000)}s`);
      args.push("-p", prompt);
      break;
    }

    default:
      throw new Error(`Unsupported CLI: ${cli}`);
  }

  return { args, stdinText, tempFiles };
}

function isLoopbackUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

async function runOllama({ prompt, model, sessionId, timeoutMs, rawOutput }) {
  const start = Date.now();
  const targetModel = (model && model.trim()) || DEFAULT_OLLAMA_MODEL;

  if (!SAFE_MODEL_RE.test(targetModel)) {
    return {
      cli: "ollama",
      ok: false,
      exit_code: -1,
      timed_out: false,
      duration_ms: Date.now() - start,
      permission_mode: "read-only",
      session_id: null,
      response: "",
      error: `Invalid Ollama model identifier "${targetModel}".`,
    };
  }

  // Enforce loopback-only Ollama by default unless explicitly opted in
  if (!isLoopbackUrl(OLLAMA_BASE_URL) && process.env.AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA !== "1") {
    return {
      cli: "ollama",
      ok: false,
      exit_code: -1,
      timed_out: false,
      duration_ms: Date.now() - start,
      permission_mode: "read-only",
      session_id: null,
      response: "",
      error: `Non-loopback OLLAMA_HOST ("${OLLAMA_BASE_URL}") is blocked by default. Set AI_CLI_BRIDGE_ALLOW_REMOTE_OLLAMA=1 to allow remote Ollama hosts.`,
    };
  }

  // Enforce official-models-only guardrail (reject community/HF namespaces with '/')
  if (targetModel.includes("/")) {
    return {
      cli: "ollama",
      ok: false,
      exit_code: -1,
      timed_out: false,
      duration_ms: Date.now() - start,
      permission_mode: "read-only",
      session_id: null,
      response: "",
      error: `Unofficial Ollama model "${targetModel}" is disallowed. Use an official library model (default: ${DEFAULT_OLLAMA_MODEL}).`,
    };
  }

  try {
    // Fail-closed check: verify model exists locally and respects the <= 6.6GB size cap
    const tagsRes = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      redirect: "error",
      signal: AbortSignal.timeout(Math.min(10_000, timeoutMs)),
    });
    if (tagsRes.status !== 200) {
      return {
        cli: "ollama",
        ok: false,
        exit_code: tagsRes.status,
        timed_out: false,
        duration_ms: Date.now() - start,
        permission_mode: "read-only",
        model: targetModel,
        session_id: null,
        response: "",
        error: `Failed to verify local Ollama models via /api/tags (HTTP ${tagsRes.status}).`,
      };
    }
    const tagsData = tryParseJson(await tagsRes.text());
    const modelsList = Array.isArray(tagsData?.models) ? tagsData.models : null;
    if (!modelsList) {
      return {
        cli: "ollama",
        ok: false,
        exit_code: -1,
        timed_out: false,
        duration_ms: Date.now() - start,
        permission_mode: "read-only",
        model: targetModel,
        session_id: null,
        response: "",
        error: "Malformed /api/tags response from Ollama.",
      };
    }
    const matched = modelsList.find(
      (m) => m?.name === targetModel || m?.model === targetModel || `${targetModel}:latest` === m?.name
    );
    if (!matched || typeof matched.size !== "number") {
      return {
        cli: "ollama",
        ok: false,
        exit_code: -1,
        timed_out: false,
        duration_ms: Date.now() - start,
        permission_mode: "read-only",
        model: targetModel,
        session_id: null,
        response: "",
        error: `Ollama model "${targetModel}" is not installed locally (or size metadata unavailable).`,
      };
    }
    if (matched.size > OLLAMA_MAX_MODEL_BYTES) {
      const gb = (matched.size / 1e9).toFixed(2);
      return {
        cli: "ollama",
        ok: false,
        exit_code: -1,
        timed_out: false,
        duration_ms: Date.now() - start,
        permission_mode: "read-only",
        model: targetModel,
        session_id: null,
        response: "",
        error: `Ollama model "${targetModel}" is ${gb} GB, exceeding the configured local size cap.`,
      };
    }

    const prevSession = resolveBridgeSession("ollama", sessionId);
    const messages = [
      ...(prevSession ? prevSession.messages : []),
      { role: "user", content: prompt },
    ];

    const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      body: JSON.stringify({
        model: targetModel,
        messages,
        stream: false,
        think: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const rawText = await res.text();
    const data = tryParseJson(rawText);

    if (!res.ok) {
      return {
        cli: "ollama",
        ok: false,
        exit_code: res.status,
        timed_out: false,
        duration_ms: Date.now() - start,
        permission_mode: "read-only",
        session_id: prevSession?.id || null,
        response: "",
        error: data?.error || `Ollama HTTP ${res.status}`,
        ...(rawOutput ? { raw_stdout: truncateText(rawText, 8_000) } : {}),
      };
    }

    const msgContent =
      typeof data?.message?.content === "string"
        ? data.message.content
        : typeof data?.response === "string"
          ? data.response
          : null;

    if (!data || msgContent === null) {
      return {
        cli: "ollama",
        ok: false,
        exit_code: -1,
        timed_out: false,
        duration_ms: Date.now() - start,
        permission_mode: "read-only",
        model: targetModel,
        session_id: prevSession?.id || null,
        response: "",
        error: "Unexpected non-JSON or malformed response from Ollama /api/chat.",
        ...(rawOutput ? { raw_stdout: truncateText(rawText, 8_000) } : {}),
      };
    }

    const answer = msgContent.trim();
    const activeSessionId = saveBridgeTurn("ollama", prevSession?.id || sessionId, prompt, answer);
    return {
      cli: "ollama",
      ok: true,
      exit_code: 0,
      timed_out: false,
      duration_ms: Date.now() - start,
      permission_mode: "read-only",
      model: targetModel,
      session_id: activeSessionId,
      response: truncateText(answer),
      ...(rawOutput ? { raw_stdout: truncateText(rawText, 12_000) } : {}),
    };
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    return {
      cli: "ollama",
      ok: false,
      exit_code: -1,
      timed_out: timedOut,
      duration_ms: Date.now() - start,
      permission_mode: "read-only",
      model: targetModel,
      session_id: null,
      response: "",
      error: timedOut
        ? `Timed out after ${timeoutMs}ms`
        : `Failed to reach Ollama at ${OLLAMA_BASE_URL}: ${err?.message || err}`,
    };
  }
}

async function runSingleCli(params) {
  const {
    cli,
    prompt,
    cwd,
    permission_mode = "read-only",
    model,
    session_id,
    timeout_ms = DEFAULT_TIMEOUT_MS,
    raw_output = false,
  } = params;

  if (!SUPPORTED_CLIS.includes(cli)) {
    return {
      cli,
      ok: false,
      error: `Unsupported CLI "${cli}". Supported: ${SUPPORTED_CLIS.join(", ")}`,
    };
  }
  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    return { cli, ok: false, error: "prompt must be a non-empty string." };
  }
  if (!PERMISSION_MODES.includes(permission_mode)) {
    return {
      cli,
      ok: false,
      error: `Invalid permission_mode "${permission_mode}". Supported: ${PERMISSION_MODES.join(", ")}`,
    };
  }
  if (model !== undefined && model !== null && model !== "") {
    if (typeof model !== "string" || !SAFE_MODEL_RE.test(model)) {
      return { cli, ok: false, error: "Invalid model identifier (contains disallowed characters)." };
    }
  }
  if (session_id !== undefined && session_id !== null && session_id !== "") {
    if (typeof session_id !== "string" || !SAFE_SESSION_RE.test(session_id)) {
      return { cli, ok: false, error: "Invalid session_id (contains disallowed characters)." };
    }
  }

  const effectiveTimeout = Math.max(5_000, Math.min(Number(timeout_ms) || DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS));

  if (cli === "ollama") {
    return runOllama({
      prompt,
      model,
      sessionId: session_id,
      timeoutMs: effectiveTimeout,
      rawOutput: raw_output,
    });
  }

  const binary = resolveCliBinary(cli);
  if (!binary) {
    return {
      cli,
      ok: false,
      error: `CLI "${cli}" not found in PATH or default install directories.`,
    };
  }

  let effectiveCwd = process.cwd();
  if (cwd !== undefined && cwd !== null && cwd !== "") {
    if (typeof cwd !== "string" || CMD_UNSAFE_RE.test(cwd) || cwd.includes('"')) {
      return { cli, ok: false, error: "Invalid cwd (contains disallowed shell characters)." };
    }
    try {
      if (!fs.statSync(cwd).isDirectory()) {
        return { cli, ok: false, error: `cwd is not a directory: ${cwd}` };
      }
      effectiveCwd = cwd;
    } catch {
      return { cli, ok: false, error: `cwd does not exist: ${cwd}` };
    }
  }

  const { args, stdinText, tempFiles } = buildInvocation(cli, {
    prompt,
    cwd: effectiveCwd,
    permissionMode: permission_mode,
    model,
    sessionId: session_id,
    timeoutMs: effectiveTimeout,
  });

  try {
    const res = await spawnCli({
      binary,
      args,
      cwd: effectiveCwd,
      stdinText,
      timeoutMs: effectiveTimeout,
    });

    const parsed = parseCliOutput(cli, res.stdout);
    const hasDenied = Boolean(parsed.deniedActions?.length);
    const isErrorStatus = typeof parsed.status === "string" && /^(error|failed)$/i.test(parsed.status);
    const emptyDenied = hasDenied && !parsed.text.trim();
    const ok = !res.timedOut && res.exitCode === 0 && !isErrorStatus && !emptyDenied;

    let finalSessionId = parsed.sessionId;
    if (ok && cli === "copilot") {
      const prevCopilot = resolveBridgeSession("copilot", session_id);
      finalSessionId = saveBridgeTurn("copilot", prevCopilot?.id || session_id, prompt, parsed.text);
    }

    const payload = {
      cli,
      ok,
      exit_code: res.exitCode,
      timed_out: res.timedOut,
      duration_ms: res.durationMs,
      permission_mode,
      session_id: finalSessionId,
      response: truncateText(parsed.text),
    };

    if (hasDenied) {
      payload.denied_actions = parsed.deniedActions;
    }

    if (!ok || hasDenied || raw_output) {
      if (res.stderr.trim()) {
        payload.stderr = truncateText(res.stderr.trim(), 8_000);
      }
      if (raw_output && res.stdout.trim()) {
        payload.raw_stdout = truncateText(res.stdout.trim(), 12_000);
      }
      if (res.timedOut) {
        payload.error = `Timed out after ${effectiveTimeout}ms`;
      } else if (res.exitCode !== 0) {
        payload.error = `CLI exited with code ${res.exitCode}`;
      } else if (emptyDenied) {
        const names = parsed.deniedActions
          .map((d) => d?.display_name || d?.action || "unknown")
          .join(", ");
        payload.error = `CLI produced empty output because headless mode auto-denied tool permission(s): ${names}`;
      } else if (isErrorStatus) {
        payload.error = `CLI returned error status: ${parsed.status}`;
      }
    }

    return payload;
  } finally {
    for (const f of tempFiles) safeUnlink(f);
  }
}

async function checkCliVersion(cli) {
  const binary = resolveCliBinary(cli);
  if (!binary) {
    return { cli, installed: false, binary: null, version: null, error: "Not found" };
  }
  const versionArgs = cli === "dsh-tui" ? ["version"] : ["--version"];
  const res = await spawnCli({
    binary,
    args: versionArgs,
    cwd: process.cwd(),
    stdinText: null,
    timeoutMs: 15_000,
  });
  const out = (res.stdout || res.stderr || "").trim().split(/\r?\n/).slice(0, 3).join(" | ");
  return {
    cli,
    installed: true,
    binary,
    runnable: res.exitCode === 0 && !res.timedOut,
    exit_code: res.exitCode,
    version: out || null,
    duration_ms: res.durationMs,
  };
}

const TOOLS = [
  {
    name: "list_clis",
    description:
      "List all 13 supported local AI CLIs (claude, codex, gemini, dsh-tui, opencode, grok, qodercn, minimax, kimi, copilot, codebuddy, agy, ollama), their resolved executable paths, and installation status.",
    inputSchema: {
      type: "object",
      properties: {
        include_version: {
          type: "boolean",
          description: "If true, probes each installed CLI with --version (slower). Default: false.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "check_cli",
    description:
      "Check whether a specific local AI CLI is installed and runnable by invoking its version command.",
    inputSchema: {
      type: "object",
      properties: {
        cli: {
          type: "string",
          enum: SUPPORTED_CLIS,
          description: "Target AI CLI name.",
        },
      },
      required: ["cli"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_cli",
    description:
      "Run a single non-interactive prompt against one local AI CLI (claude, codex, gemini, dsh-tui, opencode, grok, qodercn, minimax, kimi, copilot, codebuddy, agy, or ollama). Defaults to read-only mode; ollama defaults to official qwen3.5:9b.",
    inputSchema: {
      type: "object",
      properties: {
        cli: {
          type: "string",
          enum: SUPPORTED_CLIS,
          description: "Target AI CLI to invoke.",
        },
        prompt: {
          type: "string",
          description: "The prompt to send to the CLI.",
        },
        cwd: {
          type: "string",
          description: "Optional working directory for the CLI process.",
        },
        permission_mode: {
          type: "string",
          enum: PERMISSION_MODES,
          description:
            "Permission level: 'read-only' (default, safe Q&A/review), 'workspace-write' (auto-edit workspace files), or 'full-access' (unrestricted).",
        },
        model: {
          type: "string",
          description:
            "Optional model override (e.g. 'qwen3.5:9b' for ollama, 'claude-sonnet-4-6', 'o3', 'gemini-2.5-pro', or 'provider/model' for dsh-tui/opencode).",
        },
        session_id: {
          type: "string",
          description: "Optional session ID from a previous call to resume, or 'latest' to continue the most recent session.",
        },
        timeout_ms: {
          type: "integer",
          description: "Timeout in milliseconds (default 180000, max 600000).",
        },
        raw_output: {
          type: "boolean",
          description: "If true, include raw stdout/stderr snippets for debugging. Default: false.",
        },
      },
      required: ["cli", "prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "compare_clis",
    description:
      "Run the same prompt across 2 to 13 local AI CLIs in parallel for cross-checking, code review, or multi-model comparison.",
    inputSchema: {
      type: "object",
      properties: {
        clis: {
          type: "array",
          items: { type: "string", enum: SUPPORTED_CLIS },
          minItems: 2,
          maxItems: 13,
          description: "List of 2 to 13 CLIs to query in parallel.",
        },
        prompt: {
          type: "string",
          description: "The prompt to send to all selected CLIs.",
        },
        cwd: {
          type: "string",
          description: "Optional working directory for the CLI processes.",
        },
        permission_mode: {
          type: "string",
          enum: PERMISSION_MODES,
          description: "Permission level for all CLIs (default: 'read-only').",
        },
        models: {
          type: "object",
          additionalProperties: { type: "string" },
          description: "Optional per-CLI model overrides, e.g. { \"claude\": \"opus\", \"codex\": \"o3\" }.",
        },
        session_ids: {
          type: "object",
          additionalProperties: { type: "string" },
          description: "Optional per-CLI session_id overrides to continue multi-turn conversations in parallel, e.g. { \"codex\": \"...\", \"claude\": \"...\" }.",
        },
        timeout_ms: {
          type: "integer",
          description: "Per-CLI timeout in milliseconds (default 180000, max 600000).",
        },
      },
      required: ["clis", "prompt"],
      additionalProperties: false,
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === "list_clis") {
    const includeVersion = Boolean(args.include_version);
    const results = includeVersion
      ? await Promise.all(SUPPORTED_CLIS.map((cli) => checkCliVersion(cli)))
      : SUPPORTED_CLIS.map((cli) => {
          const binary = resolveCliBinary(cli);
          return {
            cli,
            installed: Boolean(binary),
            binary,
            default_permission_mode: "read-only",
            supports_resume: true,
          };
        });
    return {
      content: [{ type: "text", text: JSON.stringify({ clis: results }, null, 2) }],
    };
  }

  if (name === "check_cli") {
    if (!SUPPORTED_CLIS.includes(args.cli)) {
      return {
        isError: true,
        content: [{ type: "text", text: `Unsupported CLI: ${args.cli}` }],
      };
    }
    const result = await checkCliVersion(args.cli);
    return {
      isError: !result.installed,
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }

  if (name === "ask_cli") {
    const result = await runSingleCli(args);
    return {
      isError: !result.ok,
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }

  if (name === "compare_clis") {
    const uniqueClis = [...new Set(Array.isArray(args.clis) ? args.clis : [])];
    if (uniqueClis.length < 2) {
      return {
        isError: true,
        content: [{ type: "text", text: "Provide at least 2 distinct CLIs in 'clis'." }],
      };
    }
    const models = args.models && typeof args.models === "object" ? args.models : {};
    const sessionIds = args.session_ids && typeof args.session_ids === "object" ? args.session_ids : {};
    const settledRaw = await Promise.allSettled(
      uniqueClis.map((cli) =>
        runSingleCli({
          cli,
          prompt: args.prompt,
          cwd: args.cwd,
          permission_mode: args.permission_mode || "read-only",
          model: models[cli],
          session_id: sessionIds[cli],
          timeout_ms: args.timeout_ms,
        })
      )
    );
    const settled = settledRaw.map((entry, idx) =>
      entry.status === "fulfilled"
        ? entry.value
        : { cli: uniqueClis[idx], ok: false, error: entry.reason?.message || String(entry.reason) }
    );
    const anyOk = settled.some((r) => r.ok);
    return {
      isError: !anyOk,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              compared: uniqueClis,
              succeeded: settled.filter((r) => r.ok).map((r) => r.cli),
              failed: settled.filter((r) => !r.ok).map((r) => r.cli),
              results: settled,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  throw { code: -32601, message: `Unknown tool: ${name}` };
}

function sendMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

async function handleRequest(req) {
  if (!req || typeof req !== "object" || Array.isArray(req) || typeof req.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: req && typeof req === "object" && "id" in req ? req.id : null,
      error: { code: -32600, message: "Invalid Request" },
    };
  }

  const { id, method, params } = req;

  // Notifications have no id and expect no response
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === "initialize") {
      const requested = params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : "2024-11-05";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: SERVER_NAME,
            version: SERVER_VERSION,
          },
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    }

    if (method === "tools/call") {
      const result = await handleToolCall(params?.name, params?.arguments);
      return { jsonrpc: "2.0", id, result };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    const code = typeof err?.code === "number" ? err.code : -32603;
    const message = err?.message || String(err);
    return {
      jsonrpc: "2.0",
      id,
      error: { code, message },
    };
  }
}

function startStdio() {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let req;
    try {
      req = JSON.parse(trimmed);
    } catch (err) {
      logErr(`Invalid JSON on stdin: ${err.message}`);
      sendMessage(rpcError(-32700, "Parse error"));
      return;
    }
    handleRequest(req)
      .then((response) => {
        if (response !== undefined) sendMessage(response);
      })
      .catch((err) => {
        logErr(`Unhandled error: ${err?.stack || err}`);
      });
  });

  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
}

const HTTP_BODY_LIMIT = 1024 * 1024;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function rpcError(code, message) {
  return { jsonrpc: "2.0", id: null, error: { code, message } };
}

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

function isAllowedOrigin(origin) {
  const match = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i.exec(origin);
  return match !== null && Number(match[1] ?? 0) <= 65535;
}

function tokenDigest(token) {
  return crypto.createHash("sha256").update(token).digest();
}

async function handleHttpRequest(request, response, expectedToken) {
  const { origin, authorization } = request.headers;
  if (origin !== undefined && !isAllowedOrigin(origin)) {
    return sendJson(response, 403, { error: "Origin is not allowed" });
  }
  if (expectedToken) {
    const token = /^Bearer ([^\s]+)$/i.exec(authorization ?? "")?.[1];
    if (!token || !crypto.timingSafeEqual(tokenDigest(token), expectedToken)) {
      response.setHeader("WWW-Authenticate", "Bearer");
      return sendJson(response, 401, { error: "Bearer token required" });
    }
  }

  const pathname = request.url.split("?", 1)[0];
  if (pathname !== "/healthz" && pathname !== "/mcp") {
    return sendJson(response, 404, { error: "Not found" });
  }
  const allowedMethod = pathname === "/healthz" ? "GET" : "POST";
  if (request.method !== allowedMethod) {
    response.setHeader("Allow", allowedMethod);
    return sendJson(response, 405, { error: "Method not allowed" });
  }
  if (pathname === "/healthz") {
    return sendJson(response, 200, {
      ok: true,
      name: SERVER_NAME,
      version: SERVER_VERSION,
      transport: "http",
    });
  }

  const rejectOversizedBody = () => {
    response.setHeader("Connection", "close");
    sendJson(response, 413, { error: "Request body exceeds 1 MB" });
  };
  if (Number(request.headers["content-length"]) > HTTP_BODY_LIMIT) {
    return rejectOversizedBody();
  }

  const chunks = [];
  let size = 0;
  // Keep the socket open long enough to write the 413 response.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > HTTP_BODY_LIMIT) return rejectOversizedBody();
    chunks.push(chunk);
  }

  let message;
  try {
    message = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    return sendJson(response, 400, rpcError(-32700, "Parse error"));
  }
  if (!message || Array.isArray(message) || message.jsonrpc !== "2.0"
      || typeof message.method !== "string"
      || (Object.hasOwn(message, "id") && typeof message.id !== "string"
        && !Number.isFinite(message.id))) {
    return sendJson(response, 400, rpcError(-32600, "Invalid Request"));
  }

  const result = await handleRequest(message);
  if (result === undefined) {
    response.writeHead(202).end();
    return;
  }
  sendJson(response, 200, result);
}

function startHttp(args) {
  const { values } = parseArgs({
    args,
    options: {
      http: { type: "boolean" },
      host: { type: "string", default: "127.0.0.1" },
      port: { type: "string", default: "3845" },
    },
  });
  const host = values.host.toLowerCase();
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || port > 65535) {
    throw new Error("--port must be an integer between 0 and 65535.");
  }
  if (!host || values.host !== values.host.trim()) {
    throw new Error("--host must be a non-empty hostname or IP address.");
  }
  const token = process.env.AI_CLI_BRIDGE_HTTP_TOKEN;
  if (!LOOPBACK_HOSTS.has(host) && !token) {
    throw new Error("Set AI_CLI_BRIDGE_HTTP_TOKEN before binding to a non-loopback --host.");
  }

  const expectedToken = token ? tokenDigest(token) : null;
  const server = http.createServer((request, response) => {
    handleHttpRequest(request, response, expectedToken).catch((err) => {
      if (request.destroyed || response.destroyed) return;
      logErr(`HTTP request failed: ${err?.stack || err}`);
      if (!response.headersSent) sendJson(response, 500, rpcError(-32603, "Internal error"));
    });
  });
  server.on("error", (err) => {
    logErr(`HTTP server error: ${err.message}`);
    process.exitCode = 1;
  });
  server.listen(port, host === "localhost" ? "127.0.0.1" : host, () => {
    const { address, family, port: boundPort } = server.address();
    logErr(`HTTP MCP listening on http://${family === "IPv6" ? `[${address}]` : address}:${boundPort}/mcp`);
  });

  const shutdown = () => {
    server.close();
    server.closeIdleConnections();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const args = process.argv.slice(2);
if (args.includes("--http") || process.env.AI_CLI_BRIDGE_TRANSPORT === "http") {
  try {
    startHttp(args);
  } catch (err) {
    logErr(`HTTP startup failed: ${err.message}`);
    process.exitCode = 1;
  }
} else {
  startStdio();
}
