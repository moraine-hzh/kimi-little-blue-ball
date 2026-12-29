'use strict';

const APP_VERSION = require('../../package.json').version;

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CN_BASE = 'https://api.kimi.com/coding/v1';
const GLOBAL_BASE = 'https://api.kimi.ai/coding/v1';
const ALLOWED_BASE_URLS = new Set([CN_BASE, GLOBAL_BASE]);
const DEFAULT_OAUTH_KEY = 'oauth/kimi-code';
const DEFAULT_CREDENTIAL_NAME = 'kimi-code';
const MAX_CREDENTIAL_BYTES = 64 * 1024;
const MAX_CONFIG_BYTES = 256 * 1024;
const MAX_RESPONSE_BYTES = 262144;
const MIN_TOKEN_FRESHNESS_MS = 45 * 1000;
const FIVE_HOURS_SECONDS = 5 * 3600;
const DURATION_MULTIPLIERS = {
  TIME_UNIT_SECOND: 1,
  TIME_UNIT_MINUTE: 60,
  TIME_UNIT_HOUR: 3600,
  TIME_UNIT_DAY: 86400,
};

function stripTomlComment(line) {
  let inBasic = false;
  let inLiteral = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inBasic && ch === '\\') { i += 1; continue; }
    if (!inLiteral && ch === '"') inBasic = !inBasic;
    else if (!inBasic && ch === "'") inLiteral = !inLiteral;
    else if (!inBasic && !inLiteral && ch === '#') return line.slice(0, i);
  }
  return line;
}

function splitTomlKeyPath(raw) {
  const parts = [];
  let cur = '';
  let inBasic = false;
  let inLiteral = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inBasic && ch === '\\' && i + 1 < raw.length) { cur += raw[i + 1]; i += 1; continue; }
    if (!inLiteral && ch === '"') { inBasic = !inBasic; continue; }
    if (!inBasic && ch === "'") { inLiteral = !inLiteral; continue; }
    if (!inBasic && !inLiteral && ch === '.') { parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseTomlScalar(value) {
  const v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

function normalizeEndpoint(value) {
  return String(value).trim().replace(/\/+$/, '');
}

// Exact mirror of official 2.11.1 resolveKimiCodeOAuthKey + resolveKimiTokenStorageName:
// default key 'oauth/kimi-code' only for (auth.kimi.com + api.kimi.com/coding/v1);
// otherwise scoped 'oauth/kimi-code-env-<sha256({oauthHost,baseUrl}) first 16 hex>'.
function expectedOAuthKey(baseUrl, oauthHost) {
  const host = normalizeEndpoint(oauthHost || 'https://auth.kimi.com');
  const base = normalizeEndpoint(baseUrl || CN_BASE);
  if (host === 'https://auth.kimi.com' && base === CN_BASE) return DEFAULT_OAUTH_KEY;
  const digest = crypto.createHash('sha256').update(JSON.stringify({ oauthHost: host, baseUrl: base })).digest('hex').slice(0, 16);
  return `oauth/kimi-code-env-${digest}`;
}

function resolveTokenStorageName(key) {
  const k = String(key || '');
  if (k === 'kimi-code' || k === DEFAULT_OAUTH_KEY) return DEFAULT_CREDENTIAL_NAME;
  if (k.startsWith('oauth/') && k.length > 6) return k.slice(6);
  if (!k.includes('/') && !k.startsWith('.')) return k;
  return null;
}

function resolveKimiEnvironment(configText, env = {}) {
  let baseUrl = null;
  let oauthStorage = null;
  let oauthKey = null;
  let oauthHost = null;
  let section = [];
  let inArrayTable = false;

  for (const rawLine of String(configText || '').split(/\r?\n/)) {
    const clean = stripTomlComment(rawLine).trim();
    if (!clean) continue;
    if (clean.startsWith('[')) {
      const double = clean.startsWith('[[');
      const inner = clean.replace(/^\[+/, '').replace(/\]+$/, '');
      section = splitTomlKeyPath(inner);
      inArrayTable = double;
      continue;
    }
    const eq = clean.indexOf('=');
    if (eq <= 0) continue;
    const keyParts = splitTomlKeyPath(clean.slice(0, eq).trim());
    const fullPath = keyParts.length > 1 ? keyParts : [...section, ...keyParts];
    const pathStr = fullPath.join('.');
    const valueRaw = clean.slice(eq + 1).trim();
    const value = parseTomlScalar(valueRaw);

    if (inArrayTable) continue;
    if (pathStr === 'providers.managed:kimi-code.base_url') baseUrl = normalizeEndpoint(value);
    if (pathStr === 'providers.managed:kimi-code.oauth.storage') oauthStorage = String(value).trim();
    if (pathStr === 'providers.managed:kimi-code.oauth.key') oauthKey = String(value).trim();
    if (pathStr === 'providers.managed:kimi-code.oauth.oauth_host' || pathStr === 'providers.managed:kimi-code.oauth.oauthHost') {
      oauthHost = normalizeEndpoint(value);
    }
    if (pathStr === 'providers.managed:kimi-code.oauth' && valueRaw.startsWith('{')) {
      const km = valueRaw.match(/\bkey\s*=\s*["']([^"']+)["']/);
      const sm = valueRaw.match(/\bstorage\s*=\s*["']([^"']+)["']/);
      const hm = valueRaw.match(/\boauth_?host\s*=\s*["']([^"']+)["']/i);
      if (km) oauthKey = km[1];
      if (sm) oauthStorage = sm[1];
      if (hm) oauthHost = normalizeEndpoint(hm[1]);
    }
  }

  let resolvedBase = baseUrl || CN_BASE;
  if (env && typeof env.KIMI_CODE_BASE_URL === 'string' && env.KIMI_CODE_BASE_URL.trim()) {
    resolvedBase = normalizeEndpoint(env.KIMI_CODE_BASE_URL);
  }
  if (!ALLOWED_BASE_URLS.has(resolvedBase)) {
    return { ok: false, reason: 'unsupported-base-url' };
  }
  if (oauthStorage && oauthStorage !== 'file') {
    return { ok: false, reason: 'unsupported-storage' };
  }

  let effectiveHost = oauthHost;
  if (env && typeof env.KIMI_CODE_OAUTH_HOST === 'string' && env.KIMI_CODE_OAUTH_HOST.trim()) {
    effectiveHost = normalizeEndpoint(env.KIMI_CODE_OAUTH_HOST);
  }
  const key = oauthKey || expectedOAuthKey(resolvedBase, effectiveHost);
  const name = resolveTokenStorageName(key);
  if (!name || path.basename(name) !== name || name.startsWith('.')) {
    return { ok: false, reason: 'invalid-credential-key' };
  }

  return {
    ok: true,
    oauthKey: key,
    credentialFileName: name,
    usageUrl: `${resolvedBase}/usages`,
    baseUrl: resolvedBase,
  };
}

// Mirrors official KIMI_CODE_CUSTOM_HEADERS (newline-separated "Name: value"),
// forbidding overrides of auth/host/framing headers.
function parseSafeCustomHeaders(env = {}) {
  const raw = env && typeof env.KIMI_CODE_CUSTOM_HEADERS === 'string' ? env.KIMI_CODE_CUSTOM_HEADERS.trim() : '';
  const out = {};
  if (!raw) return out;
  const forbidden = new Set(['authorization', 'host', 'content-length', 'connection']);
  for (const line of raw.split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!name || forbidden.has(name.toLowerCase()) || /[\r\n]/.test(value)) continue;
    out[name] = value;
  }
  return out;
}

function numericScalar(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const t = value.trim();
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

function nonnegativeScalar(value) {
  const n = numericScalar(value);
  return n !== undefined && n >= 0 ? n : undefined;
}

function clampPct(value) {
  return Math.min(100, Math.max(0, value));
}

// Extracts ONLY access_token + expires_at. Never touches refresh_token or other fields.
function extractAccessToken(jsonText) {
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch { return { ok: false, reason: 'invalid-json' }; }
  if (!parsed || typeof parsed !== 'object') return { ok: false, reason: 'invalid-json' };
  if (typeof parsed.revoked_reason_code === 'string' && parsed.revoked_reason_code.trim()) {
    return { ok: false, reason: 'token-revoked' };
  }
  const token = typeof parsed.access_token === 'string' ? parsed.access_token.trim() : '';
  const rawExpiry = numericScalar(parsed.expires_at);
  if (!token || rawExpiry === undefined || rawExpiry <= 0) return { ok: false, reason: 'no-access-token' };
  const expiresAtMs = rawExpiry > 1e11 ? rawExpiry : rawExpiry * 1000;
  return { ok: true, accessToken: token, expiresAtMs };
}

function normalizedResetMs(detail) {
  for (const key of ['resetTime', 'resetAt', 'reset_time', 'reset_at']) {
    const v = detail[key];
    if (typeof v === 'string' && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
    const n = numericScalar(v);
    if (n && n > 1e9) return new Date(n > 1e11 ? n : n * 1000).toISOString();
  }
  return null;
}

function normalizeRatioDetail(value) {
  if (!value || typeof value !== 'object') return null;
  const ratio = nonnegativeScalar(value.used_ratio);
  if (ratio === undefined) return null;
  const used = clampPct(ratio * 100);
  return { used, resetAt: normalizedResetMs(value) };
}

function normalizeDetail(value) {
  if (!value || typeof value !== 'object') return null;
  const limit = numericScalar(value.limit);
  if (limit === undefined || limit <= 0) return null;
  const explicitUsed = nonnegativeScalar(value.used);
  const remaining = nonnegativeScalar(value.remaining);
  const used = explicitUsed !== undefined ? explicitUsed : (remaining !== undefined ? Math.max(0, limit - remaining) : undefined);
  if (used === undefined) return null;
  return { used: clampPct((used / limit) * 100), resetAt: normalizedResetMs(value) };
}

function normalizeWindowSeconds(value) {
  if (!value || typeof value !== 'object' || typeof value.timeUnit !== 'string') return undefined;
  const duration = numericScalar(value.duration);
  const mult = DURATION_MULTIPLIERS[value.timeUnit];
  if (!duration || duration <= 0 || !mult) return undefined;
  return duration * mult;
}

const MAP_SPECS = [
  { key: 'limit_5h', id: 'five_hour', label: '5h' },
  { key: 'limit_7d', id: 'weekly', label: '周' },
  { key: 'limit_month_total', id: 'month_total', label: '月' },
];

// Merges `usages` map + legacy `usage`/`limits[]`, taking the MORE-USED figure per
// window so server zero-ratio anomalies never overstate remaining quota.
function normalizeKimiUsages(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, reason: 'schema' };
  const byId = new Map();

  const mergeIn = (id, label, d) => {
    if (!d) return;
    const prev = byId.get(id);
    if (!prev || d.used > prev.used) byId.set(id, { id, label, used: d.used, resetAt: d.resetAt || (prev && prev.resetAt) || null });
    else if (!prev.resetAt && d.resetAt) prev.resetAt = d.resetAt;
  };

  const usages = payload.usages && typeof payload.usages === 'object' ? payload.usages : {};
  for (const spec of MAP_SPECS) {
    if (Object.prototype.hasOwnProperty.call(usages, spec.key)) {
      mergeIn(spec.id, spec.label, normalizeRatioDetail(usages[spec.key]));
    }
  }

  const principal = normalizeDetail(payload.usage);
  if (principal) mergeIn('weekly', '周', principal);

  if (Array.isArray(payload.limits)) {
    let fiveHourSeen = false;
    for (const entry of payload.limits) {
      if (!entry || typeof entry !== 'object') continue;
      const detail = normalizeDetail(entry.detail);
      if (!detail) continue;
      const secs = normalizeWindowSeconds(entry.window);
      if (secs === FIVE_HOURS_SECONDS && !fiveHourSeen) {
        fiveHourSeen = true;
        mergeIn('five_hour', '5h', detail);
      }
    }
  }

  const order = ['five_hour', 'weekly', 'month_total'];
  const windows = order.filter((id) => byId.has(id)).map((id) => {
    const w = byId.get(id);
    return { id, label: w.label, remainingPct: Math.round((100 - w.used) * 10) / 10, resetAt: w.resetAt };
  });

  if (windows.length > 0) return { ok: true, windows, empty: false };

  const uEmpty = !payload.usages || (typeof payload.usages === 'object' && Object.keys(payload.usages).length === 0);
  const lEmpty = !payload.limits || (Array.isArray(payload.limits) && payload.limits.length === 0);
  if (uEmpty && lEmpty && (payload.usage === undefined || payload.usage === null)) {
    return { ok: true, windows: [], empty: true };
  }
  return { ok: false, reason: 'schema' };
}

class KimiQuotaService {
  constructor(options = {}) {
    this.codeHome = options.codeHome;
    this.cacheFilePath = options.cacheFilePath || null;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.env = options.env || process.env;
    this.now = options.now || (() => Date.now());
    this.inFlight = null;
    this.retryAfterAt = 0;
    this.state = {
      status: 'idle',
      windows: [],
      updatedAt: 0,
      stale: false,
      error: null,
    };
    this.loadCache();
  }

  loadCache() {
    if (!this.cacheFilePath || !fs.existsSync(this.cacheFilePath)) return;
    try {
      const c = JSON.parse(fs.readFileSync(this.cacheFilePath, 'utf8'));
      if (Array.isArray(c.windows) && c.windows.length && typeof c.updatedAt === 'number') {
        this.state.windows = c.windows;
        this.state.updatedAt = c.updatedAt;
        this.state.status = 'cached';
        this.state.stale = true;
      }
    } catch {}
  }

  saveCache() {
    if (!this.cacheFilePath || !this.state.windows.length) return;
    try {
      fs.writeFileSync(this.cacheFilePath, JSON.stringify({ windows: this.state.windows, updatedAt: this.state.updatedAt }), 'utf8');
    } catch {}
  }

  getSnapshot() {
    return {
      status: this.state.status,
      windows: this.state.windows.map((w) => ({ ...w })),
      updatedAt: this.state.updatedAt,
      stale: this.state.stale,
      error: this.state.error,
    };
  }

  setStatus(status, error = null) {
    this.state.status = status;
    this.state.stale = status !== 'ok';
    this.state.error = error;
  }

  async fetchNow(options = {}) {
    if (this.inFlight) return this.inFlight;
    if (!options.force && this.retryAfterAt > this.now()) {
      this.state.stale = this.state.status !== 'ok';
      return Promise.resolve(this.getSnapshot());
    }
    this.inFlight = this._doFetch().finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  buildRequestHeaders(accessToken) {
    const headers = {
      ...parseSafeCustomHeaders(this.env),
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': `KimiBallPet/${APP_VERSION} (unofficial desktop-pet quota reader)`,
    };
    // Read-only: reuse CLI's existing device_id (never create or write files in .kimi-code)
    // so gateway rate-limit buckets stay consistent with the user's Kimi Code sessions.
    try {
      const didPath = path.join(this.codeHome, 'device_id');
      const st = fs.statSync(didPath);
      if (st.isFile() && st.size > 0 && st.size <= 128) {
        const did = fs.readFileSync(didPath, 'utf8').trim();
        if (/^[A-Za-z0-9-]{8,80}$/.test(did)) headers['X-Msh-Device-Id'] = did;
      }
    } catch {}
    return headers;
  }

  async _doFetch() {
    const configPath = path.join(this.codeHome, 'config.toml');
    let configText = '';
    try {
      const st = fs.statSync(configPath);
      if (st.size > MAX_CONFIG_BYTES) { this.state.windows = []; this.setStatus('no-credential', 'config-too-large'); return this.getSnapshot(); }
      configText = fs.readFileSync(configPath, 'utf8');
    } catch {
      this.state.windows = [];
      this.setStatus('no-credential', 'no-config');
      return this.getSnapshot();
    }

    const env = resolveKimiEnvironment(configText, this.env);
    if (!env.ok) {
      this.state.windows = []; // never show cached quota from a different/unverified endpoint
      this.setStatus('unavailable', env.reason);
      return this.getSnapshot();
    }

    const credPath = path.join(this.codeHome, 'credentials', `${env.credentialFileName}.json`);
    let credText = '';
    try {
      const st = fs.statSync(credPath);
      if (st.size > MAX_CREDENTIAL_BYTES) { this.state.windows = []; this.setStatus('unavailable', 'credential-too-large'); return this.getSnapshot(); }
      credText = fs.readFileSync(credPath, 'utf8');
    } catch {
      this.state.windows = []; // no logged-in credential file: never show a previous account's cached numbers
      this.setStatus('no-credential', 'missing-credential-file');
      return this.getSnapshot();
    }

    const token = extractAccessToken(credText);
    if (!token.ok) {
      this.state.windows = [];
      if (token.reason === 'token-revoked') this.setStatus('rejected', 'token-revoked');
      else this.setStatus('no-credential', token.reason);
      return this.getSnapshot();
    }
    // Never send an expired/near-expired token, and NEVER refresh tokens ourselves.
    if (token.expiresAtMs <= this.now() + MIN_TOKEN_FRESHNESS_MS) {
      this.setStatus('token-expired', 'token-expired');
      return this.getSnapshot();
    }

    try {
      const res = await this.fetchImpl(env.usageUrl, {
        method: 'GET',
        headers: this.buildRequestHeaders(token.accessToken),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (!res || !res.ok) {
        const code = res ? res.status : 0;
        if (code === 429) {
          this.retryAfterAt = this.now() + 60_000; // back off 60s on rate limit
          this.setStatus('rate_limited', 'http-429');
        } else {
          this.setStatus(code === 401 || code === 403 ? 'rejected' : 'http_error', `http-${code}`);
        }
        return this.getSnapshot();
      }
      const text = await res.text();
      if (text.length > MAX_RESPONSE_BYTES) {
        this.setStatus('unavailable', 'response-too-large');
        return this.getSnapshot();
      }
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        this.setStatus('unavailable', 'invalid-json');
        return this.getSnapshot();
      }
      const norm = normalizeKimiUsages(payload);
      if (!norm.ok) {
        this.setStatus('unavailable', 'schema-invalid');
        return this.getSnapshot();
      }
      this.retryAfterAt = 0;
      this.state.windows = norm.windows;
      this.state.updatedAt = this.now();
      if (norm.empty) {
        this.setStatus('empty');
        this.state.windows = [];
      } else {
        this.setStatus('ok');
        this.saveCache();
      }
      return this.getSnapshot();
    } catch (err) {
      const msg = String(err && err.message || '');
      if (/redirect policy/i.test(msg)) {
        this.retryAfterAt = this.now() + 30_000;
        this.setStatus('unavailable', 'redirect-refused');
      } else {
        this.retryAfterAt = this.now() + 20_000; // brief cooldown on offline/timeout errors
        this.setStatus('network_error', err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'network');
      }
      return this.getSnapshot();
    }
  }
}

module.exports = {
  CN_BASE,
  GLOBAL_BASE,
  KimiQuotaService,
  resolveKimiEnvironment,
  expectedOAuthKey,
  parseSafeCustomHeaders,
  extractAccessToken,
  normalizeKimiUsages,
};
