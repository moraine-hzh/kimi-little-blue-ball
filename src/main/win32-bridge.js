'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Position-only movement flags validated for transparent layered windows:
// NOSIZE (0x0001) | NOZORDER (0x0004) | NOACTIVATE (0x0010) | NOOWNERZORDER (0x0200)
// | NOSENDCHANGING (0x0400) | DEFERERASE (0x2000).
// Deliberately excludes NOCOPYBITS (0x0100) so DWM keeps the existing surface.
const DRAG_MOVE_FLAGS = 0x0001 | 0x0004 | 0x0010 | 0x0200 | 0x0400 | 0x2000;
const VK_LBUTTON = 0x01;
const HWND_BROADCAST = 0xffff;
const WM_SETTINGCHANGE = 0x001a;
const WM_THEMECHANGED = 0x001b;
const SMTO_ABORTIFHUNG = 0x0002;

function resolveKoffiPath() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'native-runtime', 'node_modules', 'koffi'));
  candidates.push(path.resolve(__dirname, '../../native-runtime/node_modules/koffi'));
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.cjs'))) return candidate;
  }
  return null;
}

function loadVendoredKoffi() {
  const entry = resolveKoffiPath();
  if (!entry) throw new Error('Vendored Koffi runtime not found');
  return require(entry);
}

/**
 * Native Win32 bridge. user32 is loaded lazily only when a Win32 capability is used.
 * Function bindings can be injected for unit tests without touching real user32.
 */
class Win32Bridge {
  constructor(options = {}) {
    this.platform = options.platform || process.platform;
    this.koffi = options.koffi || null;
    this.koffiLoaded = false;
    this.error = null;
    this.user32 = options.user32 || null;
    this.injectResult = null;

    if (!this.user32) {
      try {
        this.koffi = this.koffi || loadVendoredKoffi();
        this.koffiLoaded = true;
      } catch (error) {
        this.error = String(error.message || error);
      }
    } else {
      this.koffiLoaded = true;
    }
  }

  ensureUser32() {
    if (this.user32) return this.user32;
    if (this.platform !== 'win32') throw new Error('user32 bridge only binds user32.dll on Windows');
    if (!this.koffi) throw new Error(this.error || 'Koffi unavailable');
    const lib = this.koffi.load('user32.dll');
    this.user32 = {
      SetWindowPos: lib.func('__stdcall', 'SetWindowPos', 'int32', ['void *', 'void *', 'int32', 'int32', 'int32', 'int32', 'uint32']),
      GetAsyncKeyState: lib.func('__stdcall', 'GetAsyncKeyState', 'int16', ['int32']),
      SendMessageTimeoutW: lib.func('__stdcall', 'SendMessageTimeoutW', 'uintptr_t', ['void *', 'uint32', 'uintptr_t', 'str16', 'uint32', 'uint32', 'void *']),
      GetForegroundWindow: lib.func('__stdcall', 'GetForegroundWindow', 'void *', []),
      GetWindowThreadProcessId: lib.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', ['void *', 'void *']),
    };
    return this.user32;
  }

  moveWindowPhysical(hwndBuffer, physX, physY) {
    const api = this.ensureUser32();
    const result = api.SetWindowPos(hwndBuffer, null, Math.round(physX), Math.round(physY), 0, 0, DRAG_MOVE_FLAGS);
    if (!result) throw new Error('SetWindowPos returned 0');
    return true;
  }

  isLeftButtonDown() {
    const api = this.ensureUser32();
    return (api.GetAsyncKeyState(VK_LBUTTON) & 0x8000) !== 0;
  }

  // Returns lowercase executable basename of foreground process (no ".exe"), or null.
  // Uses only process ID + image path — never reads window text or contents.
  getForegroundProcessName() {
    if (this.platform !== 'win32' || !this.koffiLoaded || !this.koffi) return null;
    try {
      if (!this.foregroundApi) {
        const user32 = this.ensureUser32();
        const k32 = this.koffi.load('kernel32.dll');
        if (!user32.GetForegroundWindow || !user32.GetWindowThreadProcessId) return null;
        this.foregroundApi = {
          GetForegroundWindow: user32.GetForegroundWindow,
          GetWindowThreadProcessId: user32.GetWindowThreadProcessId,
          OpenProcess: k32.func('__stdcall', 'OpenProcess', 'void *', ['uint32', 'int32', 'uint32']),
          QueryFullProcessImageNameW: k32.func('__stdcall', 'QueryFullProcessImageNameW', 'int32', ['void *', 'uint32', 'void *', 'void *']),
          CloseHandle: k32.func('__stdcall', 'CloseHandle', 'int32', ['void *']),
        };
      }
      const api = this.foregroundApi;
      const hwnd = api.GetForegroundWindow();
      if (!hwnd) return null;
      const pidBuf = Buffer.alloc(4);
      api.GetWindowThreadProcessId(hwnd, pidBuf);
      const pid = pidBuf.readUInt32LE(0);
      if (!pid) return null;
      const proc = api.OpenProcess(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
      if (!proc) return null;
      try {
        const img = Buffer.alloc(1024);
        const size = Buffer.alloc(4);
        size.writeUInt32LE(512, 0);
        const ok = api.QueryFullProcessImageNameW(proc, 0, img, size);
        if (!ok) return null;
        const full = img.toString('utf16le', 0, Math.min(512, size.readUInt32LE(0)) * 2);
        const base = full.split('\\').pop() || '';
        return base.toLowerCase().replace(/\.exe$/, '') || null;
      } finally {
        api.CloseHandle(proc);
      }
    } catch {
      return null;
    }
  }

  broadcastThemeChange() {
    const api = this.ensureUser32();
    const resultBuffer = Buffer.alloc(8);
    api.SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, 'ImmersiveColorSet', SMTO_ABORTIFHUNG, 1500, resultBuffer);
    api.SendMessageTimeoutW(HWND_BROADCAST, WM_THEMECHANGED, 0, '', SMTO_ABORTIFHUNG, 1500, resultBuffer);
    return true;
  }
}

module.exports = {
  Win32Bridge,
  DRAG_MOVE_FLAGS,
  VK_LBUTTON,
  WM_SETTINGCHANGE,
  WM_THEMECHANGED,
};
