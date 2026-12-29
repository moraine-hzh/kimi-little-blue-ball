'use strict';

// Pure/testable resilience helpers: bounded log size and rate-limited renderer recovery.

const RELOADABLE_REASONS = new Set(['crashed', 'abnormal-exit', 'oom']);

function rotateLogIfNeeded(fsImpl, logPath, maxBytes = 2 * 1024 * 1024) {
  try {
    if (!fsImpl.existsSync(logPath)) return false;
    const st = fsImpl.statSync(logPath);
    if (!st.isFile() || st.size <= maxBytes) return false;
    const oldPath = `${logPath}.old`;
    try { fsImpl.rmSync(oldPath, { force: true }); } catch {}
    fsImpl.renameSync(logPath, oldPath);
    return true;
  } catch {
    return false;
  }
}

function decideRendererReload(reason, history, nowMs, options = {}) {
  const windowMs = options.windowMs || 60000;
  const maxReloads = options.maxReloads || 2;
  const pruned = (Array.isArray(history) ? history : []).filter((t) => Number.isFinite(t) && nowMs - t < windowMs && nowMs >= t);
  if (!RELOADABLE_REASONS.has(String(reason || ''))) return { allow: false, history: pruned };
  if (pruned.length >= maxReloads) return { allow: false, history: pruned };
  return { allow: true, history: [...pruned, nowMs] };
}

module.exports = { RELOADABLE_REASONS, rotateLogIfNeeded, decideRendererReload };
