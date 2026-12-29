'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Ownership marker lives INSIDE the command string, because Kimi Code may rewrite
// config.toml and strip TOML comments.
const HOOK_MARKER = '--kimi-ball-pet-hook';
const HOOK_SCRIPT_FILENAME = 'kimi-ball-pet-hook.cjs';
const BRIDGE_FILE_NAME = 'kimi-code-bridge.json';
// Verified in official Kimi Code 2.11.1 dist/main.mjs:
// - UserPromptSubmit (trigger), Stop (triggerBlock) are blockable; our script exits 0 with empty stdout in <200ms.
// - StopFailure, Interrupt, PermissionRequest, PermissionResult, SessionEnd, SessionStart all dispatch.
// - In 2.11.1, Stop is SKIPPED on interrupt/cancel (fires Interrupt) and on error (fires StopFailure),
//   and 'Notification' appears ONLY in HOOK_EVENT_TYPES enum arrays (never emitted by runtime), so we do not install it.
// Also SessionHeartbeat: official 2.11.1 fires it every 60s ONLY when installed (hasHooksFor check),
// via non-blocking fireAndForgetTrigger, with unref timer. Keeps long-running turns (>180s of no turn
// hooks, e.g. a 10-minute build) from falsely expiring via the TTL watchdog; sessionTitle is never forwarded.
const HOOK_EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'Stop', 'StopFailure',
  'Interrupt', 'PermissionRequest', 'PermissionResult', 'SessionEnd',
  'SessionHeartbeat',
];

function resolveKimiCodeHome(env = process.env) {
  return env.KIMI_CODE_HOME || path.join(os.homedir(), '.kimi-code');
}

function tomlBasicString(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
}

function buildHookCommand({ execPath, scriptPath, event, platform = process.platform }) {
  const exe = `"${execPath}"`;
  const script = `"${scriptPath}"`;
  const args = `${HOOK_MARKER} ${event}`;
  // Official runHook uses spawn(command, [], { shell: true }) -> cmd.exe on Windows.
  if (platform === 'win32') {
    return `set "ELECTRON_RUN_AS_NODE=1" && ${exe} ${script} ${args}`;
  }
  return `ELECTRON_RUN_AS_NODE=1 ${exe} ${script} ${args}`;
}

function isTableHeaderLine(line) {
  return /^\s*\[\[?[^\]]+\]\]?/.test(line);
}

function splitHookSegments(text) {
  const rawLines = String(text || '').match(/[^\n]*\n|[^\n]+$/g) || [];
  const segments = [];
  let current = null;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (/^\[\[hooks\]\]$/.test(trimmed)) {
      current = { type: 'hooks', text: line };
      segments.push(current);
    } else if (isTableHeaderLine(line)) {
      current = { type: 'section', text: line };
      segments.push(current);
    } else if (current) {
      current.text += line;
    } else {
      current = { type: 'preamble', text: line };
      segments.push(current);
    }
  }
  return segments;
}

function hasUnsupportedHooksSyntax(text) {
  let inSection = false;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (/^\[hooks\]$/.test(line)) return true;
    if (/^\[/.test(line)) { inSection = true; continue; }
    if (!inSection && /^hooks\s*=/.test(line)) return true;
  }
  return false;
}

function removeOwnedHooksFromText(text) {
  const segments = splitHookSegments(text);
  const kept = [];
  let removed = 0;

  for (const seg of segments) {
    if (seg.type === 'hooks' && seg.text.includes(HOOK_MARKER)) {
      removed += 1;
      continue;
    }
    kept.push(seg.text);
  }

  let out = kept.join('');
  if (removed > 0 || out.includes('kimi-ball-pet managed hooks')) {
    // Strip our managed-block banner/footer comments too so repeated install/uninstall cycles
    // never accumulate orphaned comment lines in user config.toml.
    out = out.replace(/^[ \t]*# (?:>>>|<<<) kimi-ball-pet managed hooks[^\r\n]*(?:\r?\n)?/gm, '');
    out = out.replace(/(?:[ \t]*\r?\n){3,}/g, (m) => (m.includes('\r\n') ? '\r\n\r\n' : '\n\n'));
    if (removed > 0) out = out.replace(/^(?:[ \t]*\r?\n)+/, '');
  }
  return { text: out, removed };
}

function countOwnedHooks(text) {
  return splitHookSegments(text).filter((seg) => seg.type === 'hooks' && seg.text.includes(HOOK_MARKER)).length;
}

function installHooksInText(text, commandForEvent, timeoutSeconds = 3) {
  const clean = String(text || '');
  if (hasUnsupportedHooksSyntax(clean)) {
    return { ok: false, reason: 'unsupported-hooks-format', text: clean };
  }
  const removedResult = removeOwnedHooksFromText(clean);
  const eol = clean.includes('\r\n') ? '\r\n' : '\n';
  const base = removedResult.text.replace(/[\r\n \t]+$/, '');
  let out = base ? base + eol + eol : '';

  const block = [
    '# >>> kimi-ball-pet managed hooks (auto-managed; safe to remove via desktop pet) >>>',
  ];
  for (const event of HOOK_EVENTS) {
    block.push('[[hooks]]');
    block.push(`event = ${tomlBasicString(event)}`);
    block.push(`command = ${tomlBasicString(commandForEvent(event))}`);
    block.push(`timeout = ${Math.max(1, Math.min(10, Math.round(timeoutSeconds)))}`);
    block.push('');
  }
  block.push('# <<< kimi-ball-pet managed hooks <<<');
  out += block.join(eol) + eol;
  return { ok: true, text: out, added: HOOK_EVENTS.length, removed: removedResult.removed };
}

// UDP fire-and-forget bridge: tiny datagram (<1KB), no TCP handshake/TIME_WAIT churn,
// exits in <60ms typically and hard-stops at 200ms. Reads ALL stdin (no 64KB truncation)
// so large prompts never drop the event. Only whitelisted fields leave this script.
function buildHookScriptSource(bridgeFilePath) {
  const bridgeFile = JSON.stringify(bridgeFilePath);
  return `'use strict';
// Managed by Kimi小蓝球 desktop pet. UDP loopback status ping; empty stdout; exit 0 in <=200ms.
const fs = require('node:fs');
const dgram = require('node:dgram');
const BRIDGE_FILE = ${bridgeFile};
const WHITELIST = ['notification_type', 'finish_reason', 'stop_hook_active', 'severity', 'is_steer', 'session_id', 'hook_event_name', 'reason', 'tool_name'];
const MAX_STDIN = 8 * 1024 * 1024;

let finished = false;
let sent = false;
let raw = '';

function done() {
  if (finished) return;
  finished = true;
  try { process.stdout.write = () => true; } catch (_) {}
  process.exit(0);
}

const hardTimer = setTimeout(done, 200); // ref'd on purpose: never let hook hang CLI

function sendFromRaw() {
  if (sent || finished) return;
  let parsed;
  try {
    parsed = raw.trim() ? JSON.parse(raw) : {};
  } catch (_) {
    return false; // incomplete JSON -> caller may retry on end; hard timer still guarantees exit
  }
  sent = true;
  let sock = null;
  try {
    const bridge = JSON.parse(fs.readFileSync(BRIDGE_FILE, 'utf8'));
    if (!bridge || typeof bridge.port !== 'number' || bridge.port < 1024 || bridge.port > 65535 || typeof bridge.token !== 'string' || bridge.token.length < 16) {
      return done();
    }
    // Skip network entirely when the pet process recorded in bridge file is gone.
    if (typeof bridge.pid === 'number' && bridge.pid > 0) {
      try {
        process.kill(bridge.pid, 0);
      } catch (err) {
        // Only ESRCH proves the process is gone; EPERM/other platform quirks must NOT drop status events.
        if (err && err.code === 'ESRCH') return done();
      }
    }
    const safe = {};
    for (const key of WHITELIST) {
      const value = parsed[key];
      if (typeof value === 'string') safe[key] = value.slice(0, 80);
      else if (typeof value === 'boolean') safe[key] = value;
    }
    const argv = process.argv;
    const mIdx = argv.indexOf('${HOOK_MARKER}');
    const event = String((mIdx >= 0 && argv[mIdx + 1]) || safe.hook_event_name || argv[argv.length - 1] || '').slice(0, 40);
    const packet = Buffer.from(JSON.stringify({ token: bridge.token, event, data: safe }), 'utf8');
    if (packet.length > 8192) return done();
    sock = dgram.createSocket('udp4');
    sock.on('error', () => { try { sock.close(); } catch (_) {} done(); });
    sock.send(packet, bridge.port, '127.0.0.1', () => {
      try { sock.close(); } catch (_) {}
      done();
    });
  } catch (_) {
    try { if (sock) sock.close(); } catch (_) {}
    done();
  }
  return true;
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  if (raw.length < MAX_STDIN) raw += chunk;
});
process.stdin.on('error', done);
process.stdin.on('end', () => { if (!sendFromRaw()) done(); });
process.stdin.resume();
setTimeout(() => { sendFromRaw(); }, 110).unref(); // only fires early if JSON already complete
`;
}

const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

function defaultSyncSleep(ms) {
  try {
    const buf = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(buf, 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* fallback spin for a few ms */ }
  }
}

function writeTextAtomic(filePath, text, renameImpl = fs.renameSync, sleepImpl = defaultSyncSleep) {
  const tmp = `${filePath}.kimi-ball-tmp-${process.pid}-${Math.random().toString(16).slice(2, 8)}`;
  fs.writeFileSync(tmp, text, 'utf8');
  let lastErr = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    try {
      renameImpl(tmp, filePath);
      return;
    } catch (err) {
      lastErr = err;
      if (!err || !RETRY_CODES.has(err.code)) break;
      sleepImpl(10); // match Kimi Code's 10ms Windows replace retry cadence
    }
  }
  try { fs.unlinkSync(tmp); } catch {}
  throw lastErr || new Error('Atomic rename failed');
}

function installHooks({ codeHome, execPath, scriptPath, bridgeFilePath }) {
  fs.mkdirSync(codeHome, { recursive: true });
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  try {
    writeTextAtomic(scriptPath, buildHookScriptSource(bridgeFilePath));
  } catch (err) {
    return { ok: false, reason: `script-write-failed:${err.code || err.message}`, configPath: path.join(codeHome, 'config.toml') };
  }

  const configPath = path.join(codeHome, 'config.toml');
  const existed = fs.existsSync(configPath);
  const current = existed ? fs.readFileSync(configPath, 'utf8') : '';
  const result = installHooksInText(current, (event) =>
    buildHookCommand({ execPath, scriptPath, event, platform: process.platform }), 3);

  if (!result.ok) return { ok: false, reason: result.reason, configPath };
  if (existed && !fs.existsSync(`${configPath}.kimi-ball-backup`)) {
    try { fs.copyFileSync(configPath, `${configPath}.kimi-ball-backup`); } catch (_) {}
  }
  try {
    writeTextAtomic(configPath, result.text);
  } catch (err) {
    return { ok: false, reason: `write-failed:${err.code || err.message}`, configPath };
  }
  return { ok: true, configPath, added: result.added };
}

function uninstallHooks({ codeHome }) {
  const configPath = path.join(codeHome, 'config.toml');
  if (!fs.existsSync(configPath)) return { ok: true, removed: 0 };
  const current = fs.readFileSync(configPath, 'utf8');
  const { text, removed } = removeOwnedHooksFromText(current);
  if (removed > 0) {
    try {
      writeTextAtomic(configPath, text);
    } catch (err) {
      return { ok: false, reason: `write-failed:${err.code || err.message}`, removed: 0 };
    }
  }
  return { ok: true, removed };
}

module.exports = {
  HOOK_MARKER,
  HOOK_EVENTS,
  HOOK_SCRIPT_FILENAME,
  BRIDGE_FILE_NAME,
  resolveKimiCodeHome,
  buildHookCommand,
  installHooksInText,
  removeOwnedHooksFromText,
  countOwnedHooks,
  buildHookScriptSource,
  writeTextAtomic,
  installHooks,
  uninstallHooks,
};
