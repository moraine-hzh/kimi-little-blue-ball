'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { MIN_SIZE, MAX_SIZE } = require('./geometry');

const LINE_PACK_NAMES = ['gentle', 'work', 'study', 'sassy'];

const DEFAULT_SETTINGS = Object.freeze({
  petSize: 210,
  alwaysOnTop: true,
  clickThrough: false,
  gazeFollow: true,
  speechBubbles: true,
  inertia: true,
  freeRoam: false,
  chaseCursor: false,
  quietMode: false,
  reducedMotion: false,
  openAtLogin: false,
  linePack: 'gentle',
  language: 'zh',
  useCustomLines: false,
  workMode: false,
  lastSeenVersion: '',
  position: null,
});

function resolveDefaultLanguage(preferredLanguages, fallbackLocale = 'zh-CN') {
  const list = Array.isArray(preferredLanguages) ? preferredLanguages.filter((x) => typeof x === 'string' && x.trim()) : [];
  const primary = (list[0] || fallbackLocale || 'zh-CN').trim().toLowerCase();
  return primary.startsWith('zh') ? 'zh' : 'en';
}

function normalizeSettings(raw = {}, defaultLanguage = 'zh') {
  const fallbackLang = defaultLanguage === 'en' ? 'en' : 'zh';
  const out = { ...DEFAULT_SETTINGS, language: fallbackLang };
  const clampInt = (value, fallback, min, max) =>
    Number.isFinite(Number(value)) ? Math.round(Math.max(min, Math.min(max, Number(value)))) : fallback;

  out.petSize = clampInt(raw.petSize, out.petSize, MIN_SIZE, MAX_SIZE);
  for (const key of ['alwaysOnTop', 'clickThrough', 'gazeFollow', 'speechBubbles', 'inertia', 'freeRoam', 'chaseCursor', 'quietMode', 'reducedMotion', 'openAtLogin', 'useCustomLines', 'workMode']) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  if (LINE_PACK_NAMES.includes(raw.linePack)) out.linePack = raw.linePack;
  if (raw.language === 'en' || raw.language === 'zh') out.language = raw.language;
  else out.language = fallbackLang;
  if (typeof raw.lastSeenVersion === 'string') out.lastSeenVersion = raw.lastSeenVersion.slice(0, 40);
  if (raw.position && Number.isFinite(raw.position.x) && Number.isFinite(raw.position.y)) {
    out.position = { x: Math.round(raw.position.x), y: Math.round(raw.position.y) };
  }
  if (out.chaseCursor && out.freeRoam) out.freeRoam = false;
  return out;
}

class SettingsStore {
  constructor(filePath, options = {}) {
    this.filePath = filePath;
    this.defaultLanguage = options.defaultLanguage === 'en' ? 'en' : 'zh';
    this.value = normalizeSettings({}, this.defaultLanguage);
    this.saveCount = 0;
    this.dirty = false;
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.value = normalizeSettings(raw, this.defaultLanguage);
    } catch {
      this.value = normalizeSettings({}, this.defaultLanguage);
    }
    this.dirty = false;
    return this.value;
  }

  get() {
    return { ...this.value, position: this.value.position ? { ...this.value.position } : null };
  }

  update(patch, options = {}) {
    this.value = normalizeSettings({ ...this.value, ...patch }, this.defaultLanguage);
    this.dirty = true;
    if (options.save !== false) this.save();
    return this.get();
  }

  save() {
    this.dirty = false;
    this.saveCount += 1;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      try { fs.unlinkSync(tmp); } catch {}
      fs.writeFileSync(this.filePath, JSON.stringify(this.value, null, 2), 'utf8');
    }
  }
}

// Startup bubble policy: first install greets once, version change celebrates update, same-version restart stays quiet.
function decideStartupBubble(prevVersion, currentVersion, language = 'zh') {
  const prev = typeof prevVersion === 'string' ? prevVersion : '';
  const cur = String(currentVersion || '2.2.0');
  if (language === 'en') {
    if (!prev) return { text: "Hi there! I'm your little blue ball — nice to meet you~", duration: 3000 };
    if (prev !== cur) return { text: `Updated to v${cur} — shiny and new!`, duration: 3200 };
    return null;
  }
  if (!prev) return { text: '初次见面，我是 Kimi 小蓝球～', duration: 3000 };
  if (prev !== cur) return { text: `升级啦！现在是 v${cur}`, duration: 3200 };
  return null;
}

module.exports = { DEFAULT_SETTINGS, LINE_PACK_NAMES, SettingsStore, normalizeSettings, decideStartupBubble, resolveDefaultLanguage };
