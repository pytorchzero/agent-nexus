import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const AGENT_CLIENT_INFO = Object.freeze({
  name: 'mcp-relay-agent',
  version: '2.0.0',
});

export const SUPPORTED_PROTOCOL_VERSIONS = Object.freeze([
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

const MAX_STDERR_BUF_CHARS = 64 * 1024; // 64 KB
const MAX_STDOUT_BUF_CHARS = 16 * 1024 * 1024; // 16 MB
const MAX_PROXY_TEE_BYTES = 1024 * 1024; // 1 MB

const WINDOWS_SHELL_COMMANDS = new Set([
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'corepack',
]);

const FORBIDDEN_ENV_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Safely merge process.env with instance-provided environment variables.
 */
export function buildSafeEnv(extraEnv = {}) {
  const merged = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && v !== null) {
      merged[k] = String(v);
    }
  }
  if (process.platform !== 'win32') {
    if (!merged.HOME) {
      try {
        merged.HOME = os.homedir() || '/root';
      } catch {
        merged.HOME = '/root';
      }
    }
    if (!merged.USER) {
      try {
        merged.USER = os.userInfo().username || 'root';
      } catch {
        merged.USER = 'root';
      }
    }
    if (!merged.PATH) {
      merged.PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
    }
  }
  if (extraEnv && typeof extraEnv === 'object' && !Array.isArray(extraEnv)) {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (!k || FORBIDDEN_ENV_KEYS.has(k) || typeof k !== 'string') continue;
      if (v === undefined || v === null) continue;
      merged[k] = String(v);
    }
  }
  return merged;
}

/**
 * Determine whether Windows needs shell: true (for .cmd/.bat shims like npm/npx).
 */
function needsWindowsShell(command) {
  if (process.platform !== 'win32') return false;
  const trimmed = String(command || '').trim();
  const base = path.basename(trimmed).toLowerCase();
  if (base.endsWith('.cmd') || base.endsWith('.bat')) return true;
  if (WINDOWS_SHELL_COMMANDS.has(base)) return true;
  return false;
}

/**
 * Quote a single argument for Windows cmd.exe /c invocation without DEP0190.
 */
function quoteWinCmdArg(arg) {
  const s = String(arg);
  if (!/[\s"&|<>^()%!]/.test(s)) return s;
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Resolve spawn executable + args safely across POSIX and Windows.
 */
function resolveSpawnSpec(command, args) {
  if (needsWindowsShell(command)) {
    const cmdLine = [command, ...args].map(quoteWinCmdArg).join(' ');
    return {
      exe: process.env.ComSpec || 'cmd.exe',
      spawnArgs: ['/d', '/s', '/c', cmdLine],
      usedShell: true,
    };
  }
  return {
    exe: command,
    spawnArgs: args,
    usedShell: false,
  };
}
function inferStderrLevel(line) {
  if (/\b(fatal|error|exception|traceback|unhandled|panic|enoent|eaddrinuse)\b/i.test(line)) {
    return 'ERROR';
  }
  if (/\b(warn|warning|deprecated)\b/i.test(line)) {
    return 'WARN';
  }
  return 'INFO';
}

function isMethodNotFoundError(err) {
  if (!err) return false;
  if (err.code === -32601 || err.code === -32600) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('method not found') ||
    msg.includes('not implemented') ||
    msg.includes('not supported') ||
    msg.includes('unknown method')
  );
}

/**
 * Shared base for circular log buffering, metrics tracking, and process termination.
 */
class ManagedProcessBase {
  constructor(options = {}) {
    this.id = options.id || options.slug || 'mcp';
    this.slug = options.slug || this.id;
    this.command = String(options.command || '').trim();
    this.args = Array.isArray(options.args) ? options.args.map(String) : [];
    this.cwd = options.cwd || process.cwd();
    this.env = options.env && typeof options.env === 'object' ? { ...options.env } : {};
    this.autoRestart = options.autoRestart !== false;
    this.maxLogEntries = Number(options.maxLogEntries) > 0 ? Number(options.maxLogEntries) : 500;
    this.defaultTimeoutMs = Number(options.defaultTimeoutMs) > 0 ? Number(options.defaultTimeoutMs) : 30000;
    this.maxRestartBackoffMs = 30000;
    this.maxConsecutiveRestarts = 10;
    this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;
    this.onNotification = typeof options.onNotification === 'function' ? options.onNotification : null;
    this.onMetricsRecorded = typeof options.onMetricsRecorded === 'function' ? options.onMetricsRecorded : null;
    this.onToolCallAudit = typeof options.onToolCallAudit === 'function' ? options.onToolCallAudit : null;

    this.child = null;
    this.pid = null;
    this.status = 'stopped';
    this.startedAt = null;
    this.stoppedIntentionally = false;
    this.restartCount = 0;
    this.restartTimer = null;
    this.lastError = null;
    this._usedShell = false;

    this.initialized = false;
    this._initializeResult = null;
    this.protocolVersion = null;
    this.serverInfo = null;
    this.serverCapabilities = null;
    this.tools = [];
    this.resources = [];
    this.prompts = [];

    // Circular log buffer and SSE subscribers
    this._logs = [];
    this._logSubscribers = new Set();

    // Rolling 24h request timestamps & latency samples for p95 / sparkline
    this._requestTimestamps = [];
    this._toolCallTimestamps = [];
    this._latencySamples = [];
    this._maxLatencySamples = 200;
    this.totalToolCalls = 0;
    this.lastCallAt = null;
    this.lastToolName = '';
    this.lastCallLatencyMs = 0;
    this.lastCallStatus = 'ok';

    if (options.persistedMetrics && typeof options.persistedMetrics === 'object') {
      this.hydratePersistedMetrics(options.persistedMetrics);
    }
  }

  _emitStateChange() {
    if (this.onStateChange) {
      try {
        this.onStateChange(this);
      } catch {
        // Ignore observer errors
      }
    }
  }

  _setStatus(status) {
    if (this.status !== status) {
      this.status = status;
      this._emitStateChange();
    }
  }

  pushLog(level, source, message) {
    const text = String(message ?? '').replace(/\r?\n$/, '');
    if (!text) return;
    const entry = {
      ts: new Date().toISOString(),
      level: String(level || 'INFO').toUpperCase(),
      source: String(source || 'bridge'),
      message: text,
    };
    this._logs.push(entry);
    if (this._logs.length > this.maxLogEntries) {
      this._logs.splice(0, this._logs.length - this.maxLogEntries);
    }
    for (const cb of this._logSubscribers) {
      try {
        cb(entry);
      } catch {
        // Subscriber failure should not affect bridge
      }
    }
  }

  getLogs(tail = 200) {
    const n = Math.max(1, Math.min(Number(tail) || 200, this.maxLogEntries));
    return this._logs.slice(-n);
  }

  subscribeLogs(callback) {
    if (typeof callback !== 'function') return () => {};
    this._logSubscribers.add(callback);
    return () => {
      this._logSubscribers.delete(callback);
    };
  }

  recordRequestMetric(latencyMs) {
    const now = Date.now();
    this._requestTimestamps.push(now);
    this._pruneRequestTimestamps(now);

    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      this._latencySamples.push(Math.round(latencyMs));
      if (this._latencySamples.length > this._maxLatencySamples) {
        this._latencySamples.splice(0, this._latencySamples.length - this._maxLatencySamples);
      }
    }
  }

  recordToolCall(toolName, latencyMs, status = 'ok', detail = '') {
    const now = Date.now();
    this._toolCallTimestamps.push(now);
    this._pruneToolCallTimestamps(now);
    this.totalToolCalls += 1;
    this.lastCallAt = new Date(now).toISOString();
    this.lastToolName = String(toolName || 'unknown');
    this.lastCallLatencyMs = Math.max(0, Math.round(Number(latencyMs) || 0));
    this.lastCallStatus = String(status || 'ok');
    const level = status === 'error' ? 'ERROR' : (status === 'warn' ? 'WARN' : 'INFO');
    const suffix = detail ? ` · ${detail}` : '';
    this.pushLog(
      level,
      'rpc',
      `tools/call ${this.lastToolName} -> ${this.lastCallStatus.toUpperCase()} (${this.lastCallLatencyMs}ms)${suffix}`
    );
    if (this.onMetricsRecorded) {
      try {
        this.onMetricsRecorded(this);
      } catch {
        // Ignore observer errors
      }
    }
  }

  exportPersistedMetrics() {
    const now = Date.now();
    this._pruneToolCallTimestamps(now);
    this._pruneRequestTimestamps(now);
    return {
      totalToolCalls: Number(this.totalToolCalls) || 0,
      lastCallAt: this.lastCallAt || null,
      lastToolName: this.lastToolName || '',
      lastCallLatencyMs: Number(this.lastCallLatencyMs) || 0,
      lastCallStatus: this.lastCallStatus || 'ok',
      toolCallTimestamps: [...this._toolCallTimestamps],
      latencySamples: this._latencySamples.slice(-this._maxLatencySamples),
    };
  }

  hydratePersistedMetrics(data) {
    if (!data || typeof data !== 'object') return;
    const now = Date.now();
    const cutoff = now - 86_400_000;
    if (Number.isFinite(Number(data.totalToolCalls)) && Number(data.totalToolCalls) >= 0) {
      this.totalToolCalls = Math.floor(Number(data.totalToolCalls));
    }
    if (typeof data.lastCallAt === 'string' && data.lastCallAt) {
      this.lastCallAt = data.lastCallAt;
    }
    if (typeof data.lastToolName === 'string') {
      this.lastToolName = data.lastToolName;
    }
    if (Number.isFinite(Number(data.lastCallLatencyMs)) && Number(data.lastCallLatencyMs) >= 0) {
      this.lastCallLatencyMs = Math.round(Number(data.lastCallLatencyMs));
    }
    if (typeof data.lastCallStatus === 'string' && data.lastCallStatus) {
      this.lastCallStatus = data.lastCallStatus;
    }
    const rawTimestamps = Array.isArray(data.toolCallTimestamps)
      ? data.toolCallTimestamps
      : (Array.isArray(data._toolCallTimestamps) ? data._toolCallTimestamps : null);
    if (rawTimestamps) {
      this._toolCallTimestamps = rawTimestamps
        .map((t) => Number(t))
        .filter((t) => Number.isFinite(t) && t >= cutoff && t <= now + 60_000)
        .sort((a, b) => a - b);
    }
    const rawSamples = Array.isArray(data.latencySamples)
      ? data.latencySamples
      : (Array.isArray(data._latencySamples) ? data._latencySamples : null);
    if (rawSamples) {
      this._latencySamples = rawSamples
        .map((v) => Math.round(Number(v)))
        .filter((v) => Number.isFinite(v) && v >= 0)
        .slice(-this._maxLatencySamples);
    }
  }

  _pruneToolCallTimestamps(now = Date.now()) {
    const cutoff = now - 86_400_000;
    let firstValid = 0;
    while (firstValid < this._toolCallTimestamps.length && this._toolCallTimestamps[firstValid] < cutoff) {
      firstValid++;
    }
    if (firstValid > 0) {
      this._toolCallTimestamps.splice(0, firstValid);
    }
  }

  get toolCalls24h() {
    this._pruneToolCallTimestamps();
    return this._toolCallTimestamps.length;
  }

  _pruneRequestTimestamps(now = Date.now()) {
    const cutoff = now - 86_400_000;
    let firstValid = 0;
    while (firstValid < this._requestTimestamps.length && this._requestTimestamps[firstValid] < cutoff) {
      firstValid++;
    }
    if (firstValid > 0) {
      this._requestTimestamps.splice(0, firstValid);
    }
  }

  get p95LatencyMs() {
    const len = this._latencySamples.length;
    if (len === 0) return 0;
    const sorted = [...this._latencySamples].sort((a, b) => a - b);
    const idx = Math.min(len - 1, Math.floor(len * 0.95));
    return sorted[idx];
  }

  get requests24h() {
    this._pruneRequestTimestamps();
    return this._requestTimestamps.length;
  }

  get uptimeSec() {
    if (this.status !== 'running' || !this.startedAt) return 0;
    return Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000));
  }

  getMetrics() {
    const sparkline = this._latencySamples.slice(-12);
    return {
      pid: this.pid,
      status: this.status,
      startedAt: this.startedAt,
      uptimeSec: this.uptimeSec,
      requests24h: this.toolCalls24h,
      rpcRequests24h: this.requests24h,
      totalToolCalls: this.totalToolCalls,
      lastCallAt: this.lastCallAt,
      lastToolName: this.lastToolName,
      lastCallLatencyMs: this.lastCallLatencyMs,
      lastCallStatus: this.lastCallStatus,
      p95LatencyMs: this.p95LatencyMs,
      lastError: this.lastError,
      restartCount: this.restartCount,
      sparkline,
    };
  }

  _clearRestartTimer() {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  async _terminateChild(child, graceMs = 3000) {
    if (!child) return;
    const pid = child.pid;
    if (child.exitCode !== null || child.signalCode !== null) return;

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        clearTimeout(hardTimer);
        resolve();
      };

      child.once('exit', done);
      child.once('close', done);

      try {
        if (child.stdin && !child.stdin.destroyed) {
          child.stdin.end();
        }
      } catch {
        // Ignore stdin close errors
      }

      try {
        if (process.platform === 'win32' && this._usedShell && pid) {
          spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        } else {
          child.kill('SIGTERM');
        }
      } catch {
        // Ignore kill error if already dead
      }

      const killTimer = setTimeout(() => {
        if (settled) return;
        try {
          if (process.platform === 'win32' && pid) {
            spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          } else {
            child.kill('SIGKILL');
          }
        } catch {
          // Ignore
        }
      }, graceMs);
      killTimer.unref?.();

      const hardTimer = setTimeout(done, graceMs + 2000);
      hardTimer.unref?.();
    });
  }
}

/**
 * Manages a single stdio-based MCP child process with newline-delimited JSON-RPC 2.0 framing,
 * request multiplexing (ID remapping), MCP initialize/inspect handshake, circular log streaming,
 * metrics tracking, and auto-restart with exponential backoff.
 */
export class StdioMcpProcess extends ManagedProcessBase {
  constructor(options = {}) {
    super(options);
    this._nextInternalId = 1;
    this._pending = new Map(); // internalId -> { resolve, reject, timer, startMs, rawMode, originalId, method }
    this._stdoutBuf = '';
    this._stderrBuf = '';
    this._initPromise = null;
  }

  async start() {
    this._clearRestartTimer();

    if (this.child && this.child.exitCode === null && this.status === 'running') {
      return;
    }

    if (!this.command) {
      throw new Error('Cannot start StdioMcpProcess: command is empty');
    }

    this.stoppedIntentionally = false;
    this.initialized = false;
    this._initializeResult = null;
    this._stdoutBuf = '';
    this._stderrBuf = '';
    this.lastError = null;
    this._setStatus('starting');

    const env = buildSafeEnv(this.env);
    const { exe, spawnArgs, usedShell } = resolveSpawnSpec(this.command, this.args);
    this._usedShell = usedShell;

    this.pushLog('INFO', 'bridge', `Spawning stdio MCP: ${this.command} ${this.args.join(' ')}`.trim());

    const child = spawn(exe, spawnArgs, {
      cwd: this.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });

    this.child = child;

    await new Promise((resolve, reject) => {
      let settled = false;
      const onSpawn = () => {
        if (settled) return;
        settled = true;
        child.off('error', onEarlyError);
        this.pid = child.pid ?? null;
        this.startedAt = Date.now();
        this._setStatus('running');
        this.pushLog('INFO', 'bridge', `Process started (pid=${this.pid ?? 'unknown'})`);
        resolve();
      };
      const onEarlyError = (err) => {
        if (settled) return;
        settled = true;
        child.off('spawn', onSpawn);
        this.lastError = `Spawn failed: ${err.message}`;
        this.pid = null;
        this.child = null;
        this._setStatus('degraded');
        this.pushLog('ERROR', 'bridge', this.lastError);
        reject(new Error(this.lastError));
      };
      child.once('spawn', onSpawn);
      child.once('error', onEarlyError);
    });

    this._attachChildListeners(child);
  }

  _attachChildListeners(child) {
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk) => {
      this._handleStdoutChunk(chunk);
    });

    child.stderr.on('data', (chunk) => {
      this._handleStderrChunk(chunk);
    });

    child.stdin.on('error', (err) => {
      // EPIPE can occur when process exits mid-write; log without crashing agent
      this.pushLog('WARN', 'bridge', `stdin error: ${err.message}`);
    });

    child.on('error', (err) => {
      this.lastError = `Process error: ${err.message}`;
      this.pushLog('ERROR', 'bridge', this.lastError);
    });

    child.on('exit', (code, signal) => {
      // Ignore stale exits if a newer child already replaced this one
      if (this.child !== child) return;

      const ranMs = this.startedAt ? Date.now() - this.startedAt : 0;
      this.child = null;
      this.pid = null;
      this.initialized = false;
      this._initPromise = null;

      // Flush remaining buffered output lines
      if (this._stdoutBuf.trim()) {
        this._processStdoutLine(this._stdoutBuf.trim());
        this._stdoutBuf = '';
      }
      if (this._stderrBuf.trim()) {
        this.pushLog(inferStderrLevel(this._stderrBuf), 'stderr', this._stderrBuf);
        this._stderrBuf = '';
      }

      const exitDesc = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`;
      this._rejectAllPending(new Error(`MCP stdio process exited (${exitDesc})`));

      if (this.stoppedIntentionally) {
        this.pushLog('INFO', 'bridge', `Process stopped cleanly (${exitDesc})`);
        this._setStatus('stopped');
        return;
      }

      this.lastError = `Unexpected exit (${exitDesc})`;
      this.pushLog('ERROR', 'bridge', this.lastError);

      // Reset exponential backoff counter if process stayed healthy > 60s
      if (ranMs > 60_000) {
        this.restartCount = 0;
      }

      if (this.autoRestart && this.restartCount < this.maxConsecutiveRestarts) {
        const delayMs = Math.min(1000 * (2 ** Math.min(this.restartCount, 5)), this.maxRestartBackoffMs);
        this.restartCount += 1;
        this._setStatus('degraded');
        this.pushLog(
          'WARN',
          'bridge',
          `Scheduling auto-restart #${this.restartCount} in ${delayMs}ms`
        );
        this.restartTimer = setTimeout(async () => {
          this.restartTimer = null;
          if (this.stoppedIntentionally) return;
          try {
            await this.start();
            await this.initialize();
            await this.inspect();
            this.pushLog('INFO', 'bridge', `Auto-restart #${this.restartCount} recovered and initialized`);
          } catch (err) {
            this.lastError = `Auto-restart failed: ${err.message}`;
            this.pushLog('ERROR', 'bridge', this.lastError);
            this._setStatus('degraded');
          }
        }, delayMs);
        this.restartTimer.unref?.();
      } else {
        if (this.autoRestart && this.restartCount >= this.maxConsecutiveRestarts) {
          this.lastError = `Exceeded max consecutive auto-restarts (${this.maxConsecutiveRestarts})`;
          this.pushLog('ERROR', 'bridge', this.lastError);
        }
        this._setStatus(code === 0 ? 'stopped' : 'degraded');
      }
    });
  }

  _handleStdoutChunk(chunk) {
    if (!chunk.includes('\n') && this._stdoutBuf.length + chunk.length > MAX_STDOUT_BUF_CHARS) {
      const droppedLen = this._stdoutBuf.length + chunk.length;
      this._stdoutBuf = '';
      this.lastError = `Stdout buffer exceeded ${MAX_STDOUT_BUF_CHARS} bytes without newline; dropped buffer`;
      this.pushLog('ERROR', 'bridge', `${this.lastError} (${droppedLen} chars)`);
      return;
    }

    this._stdoutBuf += chunk;
    let newlineIdx;
    while ((newlineIdx = this._stdoutBuf.indexOf('\n')) !== -1) {
      const line = this._stdoutBuf.slice(0, newlineIdx).replace(/\r$/, '');
      this._stdoutBuf = this._stdoutBuf.slice(newlineIdx + 1);
      if (line.trim().length > 0) {
        this._processStdoutLine(line);
      }
    }

    if (this._stdoutBuf.length > MAX_STDOUT_BUF_CHARS) {
      const droppedLen = this._stdoutBuf.length;
      this._stdoutBuf = '';
      this.lastError = `Stdout buffer exceeded ${MAX_STDOUT_BUF_CHARS} bytes without newline; dropped buffer`;
      this.pushLog('ERROR', 'bridge', `${this.lastError} (${droppedLen} chars)`);
    }
  }

  _handleStderrChunk(chunk) {
    this._stderrBuf += chunk;
    let newlineIdx;
    while ((newlineIdx = this._stderrBuf.indexOf('\n')) !== -1) {
      const line = this._stderrBuf.slice(0, newlineIdx).replace(/\r$/, '');
      this._stderrBuf = this._stderrBuf.slice(newlineIdx + 1);
      if (line.trim().length > 0) {
        this.pushLog(inferStderrLevel(line), 'stderr', line);
      }
    }

    if (this._stderrBuf.length >= MAX_STDERR_BUF_CHARS) {
      const flushed = this._stderrBuf;
      this._stderrBuf = '';
      if (flushed.trim().length > 0) {
        this.pushLog(inferStderrLevel(flushed), 'stderr', flushed);
      }
    }
  }

  _processStdoutLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;

    // Gracefully log non-JSON diagnostic output without crashing JSON-RPC framing
    if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) {
      this.pushLog('INFO', 'stdout', trimmed);
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      this.pushLog('INFO', 'stdout', trimmed);
      return;
    }

    const messages = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of messages) {
      if (!msg || typeof msg !== 'object') {
        this.pushLog('INFO', 'stdout', trimmed);
        continue;
      }
      this._dispatchIncomingMessage(msg);
    }
  }

  _dispatchIncomingMessage(msg) {
    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined && msg.id !== null;
    const isResponse = hasId && (Object.prototype.hasOwnProperty.call(msg, 'result') || Object.prototype.hasOwnProperty.call(msg, 'error'));

    if (isResponse) {
      const key = String(msg.id);
      const pending = this._pending.get(key);
      if (!pending) {
        this.pushLog('WARN', 'bridge', `Received JSON-RPC response for unknown id=${key}`);
        return;
      }
      this._pending.delete(key);
      clearTimeout(pending.timer);

      const latencyMs = Date.now() - pending.startMs;
      this.recordRequestMetric(latencyMs);

      if (pending.rawMode) {
        if (msg.error) {
          // Resilience: if server doesn't implement ping, treat -32601 as valid empty ping result
          if (pending.method === 'ping' && msg.error.code === -32601) {
            pending.resolve({ jsonrpc: '2.0', id: pending.originalId, result: {} });
            return;
          }
          pending.resolve({
            jsonrpc: '2.0',
            id: pending.originalId,
            error: msg.error,
          });
        } else {
          pending.resolve({
            jsonrpc: '2.0',
            id: pending.originalId,
            result: msg.result,
          });
        }
        return;
      }

      if (msg.error) {
        const err = new Error(msg.error.message || `JSON-RPC error ${msg.error.code}`);
        err.code = msg.error.code;
        err.data = msg.error.data;
        pending.reject(err);
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // Server-initiated JSON-RPC request (e.g., ping or roots/list)
    if (hasId && typeof msg.method === 'string') {
      this._handleServerRequest(msg);
      return;
    }

    // Server notification (no id)
    if (typeof msg.method === 'string') {
      this.pushLog('INFO', 'mcp', `Notification: ${msg.method}`);
      if (this.onNotification) {
        try {
          this.onNotification(msg);
        } catch {
          // Ignore callback error
        }
      }
      return;
    }

    // Unrecognized JSON object on stdout: log safely
    this.pushLog('INFO', 'stdout', JSON.stringify(msg));
  }

  _handleServerRequest(msg) {
    if (msg.method === 'ping') {
      this._writeJson({ jsonrpc: '2.0', id: msg.id, result: {} });
      return;
    }
    if (msg.method === 'roots/list') {
      this._writeJson({ jsonrpc: '2.0', id: msg.id, result: { roots: [] } });
      return;
    }
    this.pushLog('WARN', 'mcp', `Unsupported server request "${msg.method}" (id=${msg.id})`);
    this._writeJson({
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32601,
        message: `Method "${msg.method}" is not supported by mcp-relay-agent bridge`,
      },
    });
  }

  _writeJson(payload) {
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed || !this.child.stdin.writable) {
      throw new Error('MCP stdio child process stdin is not writable');
    }
    const line = JSON.stringify(payload) + '\n';
    this.child.stdin.write(line, 'utf8');
  }

  _rejectAllPending(error) {
    for (const [key, pending] of this._pending.entries()) {
      clearTimeout(pending.timer);
      this._pending.delete(key);
      pending.reject(error);
    }
  }

  sendNotification(method, params) {
    const msg = { jsonrpc: '2.0', method };
    if (params !== undefined) {
      msg.params = params;
    }
    this._writeJson(msg);
  }

  sendRequest(method, params, timeoutMs = this.defaultTimeoutMs) {
    if (!this.child || this.child.exitCode !== null) {
      return Promise.reject(new Error('MCP stdio process is not running'));
    }

    const internalId = this._nextInternalId++;
    const key = String(internalId);
    const startMs = Date.now();
    const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : this.defaultTimeoutMs;

    const payload = { jsonrpc: '2.0', id: internalId, method };
    if (params !== undefined) {
      payload.params = params;
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this._pending.has(key)) {
          this._pending.delete(key);
          reject(new Error(`MCP request "${method}" timed out after ${timeout}ms`));
        }
      }, timeout);
      timer.unref?.();

      this._pending.set(key, {
        resolve,
        reject,
        timer,
        startMs,
        rawMode: false,
        originalId: internalId,
        method,
      });

      try {
        this._writeJson(payload);
      } catch (err) {
        clearTimeout(timer);
        this._pending.delete(key);
        reject(err);
      }
    });
  }

  /**
   * Forward an external raw JSON-RPC 2.0 request/notification (from /mcp/:slug or /mcp/:slug/messages)
   * safely multiplexing internal IDs so concurrent clients never collide.
   */
  async forwardRawJsonRpc(payload, timeoutMs = this.defaultTimeoutMs) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('Invalid JSON-RPC 2.0 payload');
    }

    const method = typeof payload.method === 'string' ? payload.method : '';
    const hasId =
      Object.prototype.hasOwnProperty.call(payload, 'id') &&
      payload.id !== undefined &&
      payload.id !== null &&
      !method.startsWith('notifications/');

    if (!this.child || this.child.exitCode !== null) {
      if (!hasId) return null;
      return {
        jsonrpc: '2.0',
        id: payload.id,
        error: { code: -32000, message: 'MCP process is not running' },
      };
    }

    // Many stdio MCP servers fail on duplicate initialize calls; serve cached negotiated init cleanly.
    if (method === 'initialize' && this.initialized && this._initializeResult) {
      const requestedVersion = payload.params?.protocolVersion;
      const negotiatedVersion =
        typeof requestedVersion === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
          ? requestedVersion
          : this.protocolVersion || this._initializeResult.protocolVersion || '2024-11-05';
      this.recordRequestMetric(1);
      return {
        jsonrpc: '2.0',
        id: payload.id,
        result: {
          ...this._initializeResult,
          protocolVersion: negotiatedVersion,
        },
      };
    }

    // Swallow duplicate notifications/initialized once stdio process is already initialized
    if (method === 'notifications/initialized' && this.initialized) {
      this.recordRequestMetric(1);
      return null;
    }

    // Notification (no id)
    if (!hasId) {
      this._writeJson({
        jsonrpc: '2.0',
        method,
        ...(payload.params !== undefined ? { params: payload.params } : {}),
      });
      this.recordRequestMetric(1);
      return null;
    }

    const originalId = payload.id;
    const internalId = this._nextInternalId++;
    const key = String(internalId);
    const startMs = Date.now();
    const timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : this.defaultTimeoutMs;

    const outbound = {
      jsonrpc: '2.0',
      id: internalId,
      method,
    };
    if (payload.params !== undefined) {
      outbound.params = payload.params;
    }

    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this._pending.has(key)) {
          this._pending.delete(key);
          resolve({
            jsonrpc: '2.0',
            id: originalId,
            error: {
              code: -32001,
              message: `Upstream MCP request "${method}" timed out after ${timeout}ms`,
            },
          });
        }
      }, timeout);
      timer.unref?.();

      this._pending.set(key, {
        resolve,
        reject,
        timer,
        startMs,
        rawMode: true,
        originalId,
        method,
      });

      try {
        this._writeJson(outbound);
      } catch (err) {
        clearTimeout(timer);
        this._pending.delete(key);
        reject(err);
      }
    });

    if (method === 'initialize' && response && response.result) {
      this._initializeResult = response.result;
      this.protocolVersion = response.result.protocolVersion || '2024-11-05';
      this.serverInfo = response.result.serverInfo || null;
      this.serverCapabilities = response.result.capabilities || {};
      this.initialized = true;
    }

    return response;
  }

  async initialize(timeoutMs = 15000) {
    if (this.initialized && this._initializeResult) {
      return this._initializeResult;
    }
    if (this._initPromise) {
      return this._initPromise;
    }

    this._initPromise = (async () => {
      if (!this.child || this.child.exitCode !== null) {
        await this.start();
      }

      let initResult = null;
      let lastErr = null;

      for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
        try {
          initResult = await this.sendRequest(
            'initialize',
            {
              protocolVersion: version,
              capabilities: {
                roots: { listChanged: false },
              },
              clientInfo: { ...AGENT_CLIENT_INFO },
            },
            timeoutMs
          );
          break;
        } catch (err) {
          lastErr = err;
          // Retry with older protocol version only if server rejected params/version
          const msg = String(err.message || '').toLowerCase();
          const shouldRetry =
            err.code === -32602 ||
            msg.includes('protocol') ||
            msg.includes('version');
          if (!shouldRetry) {
            throw err;
          }
          this.pushLog('WARN', 'bridge', `Initialize with ${version} rejected (${err.message}); trying fallback`);
        }
      }

      if (!initResult) {
        throw lastErr || new Error('MCP initialize failed');
      }

      this._initializeResult = initResult;
      this.protocolVersion = initResult.protocolVersion || '2024-11-05';
      this.serverInfo = initResult.serverInfo || null;
      this.serverCapabilities = initResult.capabilities || {};
      this.initialized = true;

      // Send mandatory MCP notifications/initialized follow-up
      this.sendNotification('notifications/initialized');
      this.pushLog(
        'INFO',
        'bridge',
        `MCP initialized (protocol=${this.protocolVersion}, server=${this.serverInfo?.name || 'unknown'} ${this.serverInfo?.version || ''})`.trim()
      );
      return initResult;
    })();

    try {
      return await this._initPromise;
    } finally {
      this._initPromise = null;
    }
  }

  async _listPaginated(method, fieldName, timeoutMs) {
    const items = [];
    let cursor = undefined;
    const maxPages = 10;

    for (let page = 0; page < maxPages; page++) {
      const params = cursor ? { cursor } : {};
      const res = await this.sendRequest(method, params, timeoutMs);
      if (res && Array.isArray(res[fieldName])) {
        items.push(...res[fieldName]);
      }
      if (res && res.nextCursor && res.nextCursor !== cursor) {
        cursor = res.nextCursor;
      } else {
        break;
      }
    }
    return items;
  }

  async inspect(timeoutMs = 15000) {
    if (!this.initialized) {
      await this.initialize(timeoutMs);
    }

    let tools = [];
    let resources = [];
    let prompts = [];

    try {
      tools = await this._listPaginated('tools/list', 'tools', timeoutMs);
    } catch (err) {
      if (isMethodNotFoundError(err)) {
        tools = [];
      } else {
        throw err;
      }
    }

    try {
      resources = await this._listPaginated('resources/list', 'resources', timeoutMs);
    } catch (err) {
      if (isMethodNotFoundError(err)) {
        resources = [];
      } else {
        this.pushLog('WARN', 'bridge', `resources/list warning: ${err.message}`);
        resources = [];
      }
    }

    try {
      prompts = await this._listPaginated('prompts/list', 'prompts', timeoutMs);
    } catch (err) {
      if (isMethodNotFoundError(err)) {
        prompts = [];
      } else {
        this.pushLog('WARN', 'bridge', `prompts/list warning: ${err.message}`);
        prompts = [];
      }
    }

    this.tools = tools;
    this.resources = resources;
    this.prompts = prompts;
    this.pushLog(
      'INFO',
      'bridge',
      `Inspect complete: ${tools.length} tools, ${resources.length} resources, ${prompts.length} prompts`
    );

    return {
      tools,
      resources,
      prompts,
      serverInfo: this.serverInfo,
      protocolVersion: this.protocolVersion,
      capabilities: this.serverCapabilities,
    };
  }

  async stop(gracefulMs = 3000) {
    this.stoppedIntentionally = true;
    this._clearRestartTimer();
    this._rejectAllPending(new Error('MCP process stopped'));

    const child = this.child;
    this.child = null;
    this.pid = null;
    this.initialized = false;
    this._initializeResult = null;
    this._initPromise = null;

    if (child) {
      await this._terminateChild(child, gracefulMs);
    }
    this._setStatus('stopped');
  }

  async restart() {
    await this.stop();
    this.restartCount = 0;
    await this.start();
    await this.initialize();
    await this.inspect();
  }
}

/**
 * Manages a native Streamable HTTP / SSE MCP child process listening on a local upstreamPort
 * and exposes the same lifecycle, inspect, call, and reverse-proxy interface.
 */
export class ManagedHttpMcpProcess extends ManagedProcessBase {
  constructor(options = {}) {
    super(options);
    this.upstreamPort = Number(options.upstreamPort) || 0;
    this.upstreamHost = options.upstreamHost || '127.0.0.1';
    this.upstreamPath = options.upstreamPath || '/mcp';
    this._sessionId = null;
    this._nextId = 1;
    this._stdoutBuf = '';
    this._stderrBuf = '';
  }

  async start() {
    this._clearRestartTimer();
    if (this.child && this.child.exitCode === null && this.status === 'running') {
      return;
    }

    this.stoppedIntentionally = false;
    this.initialized = false;
    this._sessionId = null;
    this.lastError = null;

    // Allow external pre-started upstream service if no command is supplied
    if (!this.command) {
      if (!this.upstreamPort) {
        throw new Error('Native HTTP/SSE MCP requires either command or upstreamPort');
      }
      this.startedAt = Date.now();
      this._setStatus('running');
      this.pushLog('INFO', 'bridge', `Attached passthrough upstream at http://${this.upstreamHost}:${this.upstreamPort}`);
      return;
    }

    this._setStatus('starting');
    const env = buildSafeEnv({
      ...(this.upstreamPort > 0 ? { PORT: String(this.upstreamPort) } : {}),
      ...this.env,
    });
    const { exe, spawnArgs, usedShell } = resolveSpawnSpec(this.command, this.args);
    this._usedShell = usedShell;

    this.pushLog(
      'INFO',
      'bridge',
      `Spawning HTTP/SSE MCP (upstream :${this.upstreamPort}): ${this.command} ${this.args.join(' ')}`.trim()
    );

    const child = spawn(exe, spawnArgs, {
      cwd: this.cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    this.child = child;

    await new Promise((resolve, reject) => {
      let settled = false;
      const onSpawn = () => {
        if (settled) return;
        settled = true;
        child.off('error', onEarlyError);
        this.pid = child.pid ?? null;
        this.startedAt = Date.now();
        this._setStatus('running');
        this.pushLog('INFO', 'bridge', `HTTP/SSE process started (pid=${this.pid ?? 'unknown'})`);
        resolve();
      };
      const onEarlyError = (err) => {
        if (settled) return;
        settled = true;
        child.off('spawn', onSpawn);
        this.lastError = `Spawn failed: ${err.message}`;
        this.pid = null;
        this.child = null;
        this._setStatus('degraded');
        this.pushLog('ERROR', 'bridge', this.lastError);
        reject(new Error(this.lastError));
      };
      child.once('spawn', onSpawn);
      child.once('error', onEarlyError);
    });

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => this._drainLines('_stdoutBuf', chunk, 'stdout', 'INFO'));
    child.stderr.on('data', (chunk) => this._drainLines('_stderrBuf', chunk, 'stderr', null));

    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      const ranMs = this.startedAt ? Date.now() - this.startedAt : 0;
      this.child = null;
      this.pid = null;
      this.initialized = false;

      if (this._stdoutBuf.trim()) {
        this.pushLog('INFO', 'stdout', this._stdoutBuf.trim());
        this._stdoutBuf = '';
      }
      if (this._stderrBuf.trim()) {
        this.pushLog(inferStderrLevel(this._stderrBuf), 'stderr', this._stderrBuf.trim());
        this._stderrBuf = '';
      }

      if (this.stoppedIntentionally) {
        this.pushLog('INFO', 'bridge', `HTTP/SSE process stopped (code=${code ?? 'null'})`);
        this._setStatus('stopped');
        return;
      }

      this.lastError = `Unexpected exit (${signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`})`;
      this.pushLog('ERROR', 'bridge', this.lastError);
      if (ranMs > 60_000) this.restartCount = 0;

      if (this.autoRestart && this.restartCount < this.maxConsecutiveRestarts) {
        const delayMs = Math.min(1000 * (2 ** Math.min(this.restartCount, 5)), this.maxRestartBackoffMs);
        this.restartCount += 1;
        this._setStatus('degraded');
        this.restartTimer = setTimeout(async () => {
          this.restartTimer = null;
          if (this.stoppedIntentionally) return;
          try {
            await this.start();
            await this.initialize();
          } catch (err) {
            this.lastError = `Auto-restart failed: ${err.message}`;
            this.pushLog('ERROR', 'bridge', this.lastError);
          }
        }, delayMs);
        this.restartTimer.unref?.();
      } else {
        this._setStatus('degraded');
      }
    });

    if (this.upstreamPort > 0) {
      await this._waitForPort(this.upstreamHost, this.upstreamPort, 5000);
    }
  }

  _drainLines(bufProp, chunk, source, fixedLevel) {
    if (bufProp === '_stdoutBuf' && !chunk.includes('\n') && this._stdoutBuf.length + chunk.length > MAX_STDOUT_BUF_CHARS) {
      const droppedLen = this._stdoutBuf.length + chunk.length;
      this._stdoutBuf = '';
      this.pushLog('ERROR', 'bridge', `HTTP MCP stdout buffer exceeded ${MAX_STDOUT_BUF_CHARS} bytes without newline; dropped (${droppedLen} chars)`);
      return;
    }

    this[bufProp] += chunk;
    let idx;
    while ((idx = this[bufProp].indexOf('\n')) !== -1) {
      const line = this[bufProp].slice(0, idx).replace(/\r$/, '');
      this[bufProp] = this[bufProp].slice(idx + 1);
      if (line.trim()) {
        this.pushLog(fixedLevel || inferStderrLevel(line), source, line);
      }
    }

    if (bufProp === '_stderrBuf' && this._stderrBuf.length >= MAX_STDERR_BUF_CHARS) {
      const flushed = this._stderrBuf;
      this._stderrBuf = '';
      if (flushed.trim()) {
        this.pushLog(fixedLevel || inferStderrLevel(flushed), source, flushed);
      }
    } else if (bufProp === '_stdoutBuf' && this._stdoutBuf.length > MAX_STDOUT_BUF_CHARS) {
      const droppedLen = this._stdoutBuf.length;
      this._stdoutBuf = '';
      this.pushLog('ERROR', 'bridge', `HTTP MCP stdout buffer exceeded ${MAX_STDOUT_BUF_CHARS} bytes without newline; dropped (${droppedLen} chars)`);
    }
  }

  async _waitForPort(host, port, maxWaitMs = 5000) {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (this.stoppedIntentionally || (this.child && this.child.exitCode !== null)) {
        return false;
      }
      const open = await new Promise((resolve) => {
        const sock = net.createConnection({ host, port });
        sock.setTimeout(300);
        sock.once('connect', () => {
          sock.destroy();
          resolve(true);
        });
        sock.once('error', () => {
          sock.destroy();
          resolve(false);
        });
        sock.once('timeout', () => {
          sock.destroy();
          resolve(false);
        });
      });
      if (open) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    this.pushLog('WARN', 'bridge', `Upstream ${host}:${port} did not open within ${maxWaitMs}ms`);
    return false;
  }

  _postUpstreamJson(reqPath, bodyObj, timeoutMs) {
    const startMs = Date.now();
    const payloadStr = JSON.stringify(bodyObj);

    return new Promise((resolve, reject) => {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Content-Length': Buffer.byteLength(payloadStr),
      };
      if (this._sessionId) {
        headers['Mcp-Session-Id'] = this._sessionId;
      }

      const req = http.request(
        {
          hostname: this.upstreamHost,
          port: this.upstreamPort,
          path: reqPath,
          method: 'POST',
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          const sid = res.headers['mcp-session-id'];
          if (typeof sid === 'string' && sid) {
            this._sessionId = sid;
          }

          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            const latencyMs = Date.now() - startMs;
            this.recordRequestMetric(latencyMs);

            if (res.statusCode === 202 || res.statusCode === 204 || !raw.trim()) {
              resolve({ statusCode: res.statusCode, data: null });
              return;
            }

            const ct = String(res.headers['content-type'] || '').toLowerCase();
            if (ct.includes('text/event-stream')) {
              // Extract last JSON-RPC message from SSE data lines
              const lines = raw.split(/\r?\n/);
              let parsed = null;
              for (const l of lines) {
                if (l.startsWith('data:')) {
                  const candidate = l.slice(5).trim();
                  if (candidate.startsWith('{')) {
                    try {
                      parsed = JSON.parse(candidate);
                    } catch {
                      // continue
                    }
                  }
                }
              }
              resolve({ statusCode: res.statusCode, data: parsed });
              return;
            }

            try {
              resolve({ statusCode: res.statusCode, data: JSON.parse(raw) });
            } catch {
              resolve({ statusCode: res.statusCode, data: raw });
            }
          });
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error(`Upstream HTTP request timed out after ${timeoutMs}ms`));
      });
      req.on('error', reject);
      req.write(payloadStr);
      req.end();
    });
  }

  async forwardRawJsonRpc(payload, timeoutMs = this.defaultTimeoutMs) {
    if (!this.upstreamPort) {
      throw new Error('Upstream port is not configured for HTTP/SSE MCP');
    }
    let res = await this._postUpstreamJson(this.upstreamPath, payload, timeoutMs);
    if (res.statusCode === 404 && this.upstreamPath !== '/') {
      const fallback = await this._postUpstreamJson('/', payload, timeoutMs);
      if (fallback.statusCode < 400) {
        this.upstreamPath = '/';
        res = fallback;
      }
    }
    if (res.statusCode >= 400) {
      return {
        jsonrpc: '2.0',
        id: payload.id ?? null,
        error: {
          code: -32000,
          message: `Upstream HTTP ${res.statusCode}: ${typeof res.data === 'string' ? res.data : JSON.stringify(res.data)}`,
        },
      };
    }
    return res.data;
  }

  async sendRequest(method, params, timeoutMs = this.defaultTimeoutMs) {
    const id = this._nextId++;
    const payload = { jsonrpc: '2.0', id, method };
    if (params !== undefined) payload.params = params;
    const rpc = await this.forwardRawJsonRpc(payload, timeoutMs);
    if (rpc && rpc.error) {
      const err = new Error(rpc.error.message || `JSON-RPC error ${rpc.error.code}`);
      err.code = rpc.error.code;
      err.data = rpc.error.data;
      throw err;
    }
    return rpc ? rpc.result : null;
  }

  async sendNotification(method, params) {
    const payload = { jsonrpc: '2.0', method };
    if (params !== undefined) payload.params = params;
    await this.forwardRawJsonRpc(payload, 5000);
  }

  async initialize(timeoutMs = 15000) {
    if (!this.upstreamPort) {
      this.initialized = true;
      return { protocolVersion: SUPPORTED_PROTOCOL_VERSIONS[0], serverInfo: { name: this.slug, version: '1.0.0' }, capabilities: {} };
    }
    let result = null;
    let lastErr = null;
    for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
      try {
        result = await this.sendRequest(
          'initialize',
          {
            protocolVersion: version,
            capabilities: {},
            clientInfo: { ...AGENT_CLIENT_INFO },
          },
          timeoutMs
        );
        break;
      } catch (err) {
        lastErr = err;
        const msg = String(err.message || '').toLowerCase();
        const shouldRetry =
          err.code === -32602 ||
          msg.includes('protocol') ||
          msg.includes('version');
        if (!shouldRetry) {
          throw err;
        }
      }
    }
    if (!result && lastErr) {
      throw lastErr;
    }
    this._initializeResult = result || {};
    this.protocolVersion = result?.protocolVersion || '2024-11-05';
    this.serverInfo = result?.serverInfo || null;
    this.serverCapabilities = result?.capabilities || {};
    this.initialized = true;
    try {
      await this.sendNotification('notifications/initialized');
    } catch {
      // Ignore notification rejection on some HTTP servers
    }
    return this._initializeResult;
  }

  async inspect(timeoutMs = 15000) {
    if (!this.initialized) {
      await this.initialize(timeoutMs);
    }
    let tools = [];
    let resources = [];
    let prompts = [];
    try {
      const res = await this.sendRequest('tools/list', {}, timeoutMs);
      tools = Array.isArray(res?.tools) ? res.tools : [];
    } catch (err) {
      if (!isMethodNotFoundError(err)) throw err;
    }
    try {
      const res = await this.sendRequest('resources/list', {}, timeoutMs);
      resources = Array.isArray(res?.resources) ? res.resources : [];
    } catch {
      resources = [];
    }
    try {
      const res = await this.sendRequest('prompts/list', {}, timeoutMs);
      prompts = Array.isArray(res?.prompts) ? res.prompts : [];
    } catch {
      prompts = [];
    }
    this.tools = tools;
    this.resources = resources;
    this.prompts = prompts;
    return {
      tools,
      resources,
      prompts,
      serverInfo: this.serverInfo,
      protocolVersion: this.protocolVersion,
      capabilities: this.serverCapabilities,
    };
  }

  /**
   * Reverse-proxy an incoming HTTP/SSE request directly to http://127.0.0.1:<upstreamPort><targetPath>.
   * Tees POST JSON bodies (up to 1 MB) to detect `tools/call` (single or batch) and record tool metrics + audit.
   */
  proxyHttpRequest(req, res, targetPath, corsHeaders = {}) {
    if (!this.upstreamPort) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders });
      res.end(JSON.stringify({ ok: false, error: 'Upstream port is not configured' }));
      return;
    }

    const startMs = Date.now();
    const isPost = (req.method || '').toUpperCase() === 'POST';
    const reqCt = String(req.headers['content-type'] || '').toLowerCase();
    const shouldInspectJson = isPost && (!reqCt || reqCt.includes('json'));

    const reqTeeChunks = [];
    let reqTeeBytes = 0;
    let reqTeeOverflow = false;
    let detectedToolCalls = [];
    let metricsFinalized = false;

    const extractToolCallsFromJson = (rawBuf) => {
      let parsed;
      try {
        parsed = JSON.parse(rawBuf.toString('utf8'));
      } catch {
        return [];
      }
      const calls = [];
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item && typeof item === 'object' && !Array.isArray(item) && item.method === 'tools/call') {
          calls.push({
            id: item.id !== undefined ? item.id : null,
            toolName: String(item.params?.name || 'unknown'),
          });
        }
      }
      return calls;
    };

    const resolveRpcObjectsFromResponse = (resCt, resChunks, resOverflow) => {
      if (resOverflow || resChunks.length === 0) return [];
      const raw = Buffer.concat(resChunks).toString('utf8').trim();
      if (!raw) return [];
      if (resCt.includes('text/event-stream')) {
        const objs = [];
        for (const line of raw.split(/\r?\n/)) {
          if (line.startsWith('data:')) {
            const candidate = line.slice(5).trim();
            if (candidate.startsWith('{') || candidate.startsWith('[')) {
              try {
                const p = JSON.parse(candidate);
                if (Array.isArray(p)) objs.push(...p);
                else if (p && typeof p === 'object') objs.push(p);
              } catch {
                // Ignore non-JSON SSE data frames
              }
            }
          }
        }
        return objs;
      }
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        return parsed && typeof parsed === 'object' ? [parsed] : [];
      } catch {
        return [];
      }
    };

    const finalizeToolCallMetrics = (latencyMs, httpStatus, resCt, resChunks, resOverflow, transportErrMsg = '') => {
      if (metricsFinalized) return;
      metricsFinalized = true;
      if (detectedToolCalls.length === 0) return;

      const rpcObjects = transportErrMsg
        ? []
        : resolveRpcObjectsFromResponse(resCt, resChunks, resOverflow);

      for (const tc of detectedToolCalls) {
        let status = 'ok';
        let detail = '';

        if (transportErrMsg) {
          status = 'error';
          detail = transportErrMsg;
        } else if (httpStatus >= 400) {
          status = 'error';
          detail = `HTTP ${httpStatus}`;
        } else if (rpcObjects.length > 0) {
          const matched =
            (tc.id !== null
              ? rpcObjects.find((o) => o && typeof o === 'object' && o.id === tc.id)
              : null) ||
            (detectedToolCalls.length === 1 && rpcObjects.length === 1 ? rpcObjects[0] : null);
          if (matched && typeof matched === 'object') {
            if (matched.error) {
              status = 'error';
              detail = String(matched.error.message || 'JSON-RPC error');
            } else if (matched.result && matched.result.isError) {
              status = 'warn';
            }
          }
        }

        this.recordToolCall(tc.toolName, latencyMs, status, detail);
        if (this.onToolCallAudit) {
          try {
            this.onToolCallAudit({
              slug: this.slug,
              toolName: tc.toolName,
              latencyMs,
              status,
              detail,
              req,
            });
          } catch {
            // Ignore audit observer errors
          }
        }
      }
    };

    const forwardHeaders = { ...req.headers };
    delete forwardHeaders.host;
    delete forwardHeaders.authorization;
    delete forwardHeaders['x-mcp-relay-token'];
    delete forwardHeaders.connection;
    forwardHeaders.host = `${this.upstreamHost}:${this.upstreamPort}`;

    const upstreamReq = http.request(
      {
        hostname: this.upstreamHost,
        port: this.upstreamPort,
        path: targetPath || this.upstreamPath,
        method: req.method,
        headers: forwardHeaders,
      },
      (upstreamRes) => {
        const httpStatus = upstreamRes.statusCode || 200;
        const resCt = String(upstreamRes.headers['content-type'] || '').toLowerCase();
        const resTeeChunks = [];
        let resTeeBytes = 0;
        let resTeeOverflow = false;

        const resHeaders = { ...upstreamRes.headers };
        for (const h of Object.keys(resHeaders)) {
          if (h.toLowerCase().startsWith('access-control-')) {
            delete resHeaders[h];
          }
        }
        Object.assign(resHeaders, corsHeaders);

        res.writeHead(httpStatus, resHeaders);
        upstreamRes.pipe(res);

        if (shouldInspectJson) {
          upstreamRes.on('data', (chunk) => {
            if (resTeeOverflow) return;
            resTeeBytes += chunk.length;
            if (resTeeBytes > MAX_PROXY_TEE_BYTES) {
              resTeeOverflow = true;
              resTeeChunks.length = 0;
              return;
            }
            resTeeChunks.push(chunk);
          });
        }

        upstreamRes.on('end', () => {
          const latencyMs = Math.max(1, Date.now() - startMs);
          this.recordRequestMetric(latencyMs);
          finalizeToolCallMetrics(latencyMs, httpStatus, resCt, resTeeChunks, resTeeOverflow, '');
          resTeeChunks.length = 0;
        });
      }
    );

    upstreamReq.on('error', (err) => {
      const latencyMs = Math.max(1, Date.now() - startMs);
      this.pushLog('ERROR', 'bridge', `Upstream proxy error: ${err.message}`);
      finalizeToolCallMetrics(latencyMs, 502, '', [], false, err.message);
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders });
        res.end(JSON.stringify({ ok: false, error: `Upstream proxy error: ${err.message}` }));
      } else {
        res.end();
      }
    });

    req.on('aborted', () => {
      if (!upstreamReq.destroyed) {
        upstreamReq.destroy();
      }
    });

    res.on('close', () => {
      if (!res.writableFinished && !upstreamReq.destroyed) {
        upstreamReq.destroy();
      }
    });

    req.pipe(upstreamReq);

    if (shouldInspectJson) {
      req.on('data', (chunk) => {
        if (reqTeeOverflow) return;
        reqTeeBytes += chunk.length;
        if (reqTeeBytes > MAX_PROXY_TEE_BYTES) {
          reqTeeOverflow = true;
          reqTeeChunks.length = 0;
          return;
        }
        reqTeeChunks.push(chunk);
      });
      req.on('end', () => {
        if (!reqTeeOverflow && reqTeeBytes > 0) {
          detectedToolCalls = extractToolCallsFromJson(Buffer.concat(reqTeeChunks));
        }
        reqTeeChunks.length = 0;
      });
    }
  }

  async stop(gracefulMs = 3000) {
    this.stoppedIntentionally = true;
    this._clearRestartTimer();
    const child = this.child;
    this.child = null;
    this.pid = null;
    this.initialized = false;
    if (child) {
      await this._terminateChild(child, gracefulMs);
    }
    this._setStatus('stopped');
  }

  async restart() {
    await this.stop();
    this.restartCount = 0;
    await this.start();
    try {
      await this.initialize();
      await this.inspect();
    } catch (err) {
      this.pushLog('WARN', 'bridge', `Post-restart handshake warning: ${err.message}`);
    }
  }
}
