'use strict';

const { execFile } = require('node:child_process');

const REG_PATH = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';

function parseRegDword(output, valueName) {
  if (typeof output !== 'string') return null;
  const escaped = valueName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = output.match(new RegExp(`${escaped}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i'));
  return match ? parseInt(match[1], 16) : null;
}

function runProcess(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 6000, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}

function regAddArgs(valueName, value) {
  return ['add', REG_PATH, '/v', valueName, '/t', 'REG_DWORD', '/d', String(value), '/f'];
}

class SystemThemeController {
  constructor(options = {}) {
    this.platform = options.platform || process.platform;
    this.nativeTheme = options.nativeTheme;
    this.bridge = options.bridge || null;
    this.exec = options.exec || runProcess;
    this.cachedMode = null;
  }

  // Single `reg.exe query` for the whole key (one process spawn instead of two),
  // falling back to per-value queries only if a value line is missing.
  async queryThemeValues() {
    try {
      const all = await this.exec('reg.exe', ['query', REG_PATH]);
      let apps = parseRegDword(all.stdout, 'AppsUseLightTheme');
      let sys = parseRegDword(all.stdout, 'SystemUsesLightTheme');
      if (apps === null) {
        const r = await this.exec('reg.exe', ['query', REG_PATH, '/v', 'AppsUseLightTheme']);
        apps = parseRegDword(r.stdout, 'AppsUseLightTheme');
      }
      if (sys === null) {
        const r = await this.exec('reg.exe', ['query', REG_PATH, '/v', 'SystemUsesLightTheme']);
        sys = parseRegDword(r.stdout, 'SystemUsesLightTheme');
      }
      return { apps, sys };
    } catch {
      const [appsResult, sysResult] = await Promise.all([
        this.exec('reg.exe', ['query', REG_PATH, '/v', 'AppsUseLightTheme']),
        this.exec('reg.exe', ['query', REG_PATH, '/v', 'SystemUsesLightTheme']),
      ]);
      return {
        apps: parseRegDword(appsResult.stdout, 'AppsUseLightTheme'),
        sys: parseRegDword(sysResult.stdout, 'SystemUsesLightTheme'),
      };
    }
  }

  async readMode(force = false) {
    if (this.platform !== 'win32') {
      const mode = this.nativeTheme && this.nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
      this.cachedMode = mode;
      return mode;
    }
    if (!force && this.cachedMode) return this.cachedMode;
    const { apps, sys } = await this.queryThemeValues();
    const effective = sys !== null ? sys : apps;
    const mode = effective === 0 ? 'dark' : 'light';
    this.cachedMode = mode;
    return mode;
  }

  /**
   * Writes Apps first, then System, optionally ColorPrevalence=0 for light, and
   * broadcasts WM_SETTINGCHANGE("ImmersiveColorSet") + WM_THEMECHANGED exactly once
   * after all registry values are committed. Never restarts Explorer.
   */
  async setMode(mode) {
    if (mode !== 'light' && mode !== 'dark') throw new Error(`Invalid theme mode: ${mode}`);

    if (this.platform !== 'win32') {
      if (this.nativeTheme) this.nativeTheme.themeSource = mode;
      this.cachedMode = mode;
      return { ok: true, mode, systemApplied: false };
    }

    const value = mode === 'light' ? 1 : 0;
    try {
      await this.exec('reg.exe', regAddArgs('AppsUseLightTheme', value));
      await this.exec('reg.exe', regAddArgs('SystemUsesLightTheme', value));
      if (mode === 'light') {
        await this.exec('reg.exe', regAddArgs('ColorPrevalence', 0));
      }
      if (this.bridge && typeof this.bridge.broadcastThemeChange === 'function') {
        this.bridge.broadcastThemeChange();
      } else {
        throw new Error('Native theme broadcast bridge unavailable');
      }
      this.cachedMode = null;
      const { apps, sys } = await this.queryThemeValues();
      const actual = sys !== null ? sys : apps;
      const actualMode = actual === 0 ? 'dark' : 'light';
      this.cachedMode = actualMode;
      if (apps !== value || sys !== value) {
        return { ok: false, mode: actualMode, systemApplied: true, error: 'Apps and System theme values diverged' };
      }
      return { ok: true, mode: actualMode, systemApplied: true };
    } catch (error) {
      let fallbackMode = this.cachedMode || (this.nativeTheme?.shouldUseDarkColors ? 'dark' : 'light');
      try { fallbackMode = await this.readMode(true); } catch {}
      return { ok: false, mode: fallbackMode, systemApplied: true, error: String(error.message || error) };
    }
  }
}

module.exports = { SystemThemeController, parseRegDword, regAddArgs, REG_PATH };
