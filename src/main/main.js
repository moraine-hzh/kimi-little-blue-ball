'use strict';

const path = require('node:path');
const fs = require('node:fs');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const {
  app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen, shell,
  globalShortcut, Notification, dialog, protocol, nativeTheme, net,
} = require('electron');
const { SettingsStore, decideStartupBubble, resolveDefaultLanguage } = require('./settings');
const { rotateLogIfNeeded, decideRendererReload } = require('./resilience');
const { LineLibrary, LINE_PACKS_EN } = require('./lines');
const { FocusTimer } = require('./focus-timer');
const { registerPrivilegedScheme, installProtocolHandler } = require('./protocol');
const { Win32Bridge } = require('./win32-bridge');
const { SystemThemeController } = require('./system-theme');
const { DragTracker } = require('./drag-tracker');
const {
  TOP_AREA, MIN_SIZE, MAX_SIZE, outerSizeFor, windowMetrics, defaultPosition,
  clampPosition, clampChaseWindowPosition, ballCenter, computeWindowShape, gazeDirection,
  chaseStopDistance, chaseSpeedFor,
} = require('./geometry');
const {
  resolveKimiCodeHome, installHooks, uninstallHooks,
  HOOK_SCRIPT_FILENAME, BRIDGE_FILE_NAME, HOOK_EVENTS,
} = require('./kimi-code-hooks');
const { KimiQuotaService } = require('./quota-reader');

const TEST_MODE = process.env.KIMI_PET_TEST === '1';
registerPrivilegedScheme(protocol);

let mainWindow = null;
let tray = null;
let store = null;
let lines = null;
let focusTimer = null;
let bridge = null;
let themeController = null;
let lastBuiltMenu = null;
let logicalBounds = null;
let lastBubbleRect = null;
let lastShapeJson = '';
let shapeApplied = false;
let isQuitting = false;
let rendererReady = false;
let rendererReloadTimer = null;
let rendererReloadHistory = [];
let menuOpen = false;
let menuOpenedAt = 0;
let chaseLastCursor = null;
let chaseCursorMovedAt = Date.now();
let currentThemeMode = 'light';
let themeSwitchBusy = false;

let dragTracker = null;
let dragTimer = null;
let dragStartedAt = 0;
let inertiaTimer = null;
let roamTimer = null;
let roamAnimTimer = null;
let chaseTimer = null;
let chaseWasMoving = false;
let chaseMovingUntil = 0;
let chaseLastRealCheckAt = 0;
let chaseTickCount = 0;
let chaseLastSkip = 'init';
let savePositionTimer = null;
let cursorTimer = null;
let cursorOverride = null;
let cursorTrackTimer = null;
let themePollTimer = null;
let themeNotifyTimer = null;
let lastGazeDirection = null;
let lastGazeAt = 0;
let lastCursorPos = null;
let lastCursorMoveAt = Date.now();
let lastInteractionAt = Date.now();
let positionSubmitCount = 0;
const shortcutStatus = {};

// Wheel resize coalescing / transient settings persistence
let wheelTargetSize = null;
let wheelTimer = null;
let settingsSaveTimer = null;
let resizeMenuTimer = null;
let lastSizeMoodAt = 0;
let chaseActive = false;
let chaseLastTickAt = 0;

// Kimi Code work mode ("蓝球工位") state
let quotaService = null;
let quotaPollTimer = null;
let lastQuotaFetchAt = 0;
let quotaHookDebounceTimer = null;
let lowQuotaAlertKey = null;
let hookServer = null; // dgram UDP socket (udp4 on 127.0.0.1)
let hookSocketBound = false;
let hookToken = null;
let hookPort = 0;
let workModeOpSeq = 0;
let workIdleWatchTimer = null;
let lastManualQuotaFetchAt = 0;
const workingSessions = new Map();
let kimiWorkState = 'idle';
let kimiLastHookAt = 0;
let kimiLastEvent = null;
let kimiHookCount = 0;
let lastWorkBubbleAt = 0;
let lastDoneCelebrationAt = 0;
const TERMINAL_PROCESSES = new Set(['windowsterminal', 'wt', 'cmd', 'powershell', 'pwsh', 'conhost', 'wezterm-gui', 'wezterm', 'alacritty', 'mintty', 'kitty', 'kimi', 'kimi-code']);

function userDataRoot() {
  return process.env.KIMI_PET_USER_DATA || path.join(app.getPath('appData'), 'KimiBallPet');
}

function setTestCursorPosition(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const nx = Math.round(x);
  const ny = Math.round(y);
  if (!cursorOverride || cursorOverride.x !== nx || cursorOverride.y !== ny) lastCursorMoveAt = Date.now();
  cursorOverride = { x: nx, y: ny };
}

function readCursorDip() {
  return cursorOverride ? { ...cursorOverride } : screen.getCursorScreenPoint();
}

function workAreas() {
  return screen.getAllDisplays().map((display) => display.workArea);
}

function useNativePositionBackend() {
  return process.platform === 'win32' && bridge && bridge.koffiLoaded && process.env.KIMI_PET_DRAG_FALLBACK !== '1';
}

function sendCommand(type, payload = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:command', { type, ...payload });
  }
}

function logEvent(message) {
  try {
    fs.mkdirSync(userDataRoot(), { recursive: true });
    const logPath = path.join(userDataRoot(), 'pet.log');
    rotateLogIfNeeded(fs, logPath, 2 * 1024 * 1024);
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {}
}

function settingsPayload() {
  return { ...store.get(), metrics: windowMetrics(store.get().petSize), lines: lines ? lines.pools() : null };
}

function currentLang() {
  try { return store && store.get().language === 'en' ? 'en' : 'zh'; } catch { return 'zh'; }
}

function bt(zh, en) {
  return currentLang() === 'en' ? en : zh;
}

function quotaWindowLabel(w) {
  if (currentLang() !== 'en') return w.label;
  if (w.id === 'weekly') return '7d';
  if (w.id === 'month_total') return 'mo';
  return w.label;
}

function applyWindowShape() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const rects = computeWindowShape(store.get().petSize, lastBubbleRect);
  const serialized = JSON.stringify(rects);
  if (serialized === lastShapeJson) return;
  try {
    mainWindow.setShape(rects);
    lastShapeJson = serialized;
    shapeApplied = true;
  } catch (error) {
    shapeApplied = false;
    logEvent(`setShape unavailable: ${error.message}`);
  }
}

/**
 * Position-only move with main-owned DIP bounds. No win.setBounds on release,
 * no repeated writes when coordinates are unchanged, and logical bounds stay authoritative.
 */
function applyLogicalPosition(x, y, force = false) {
  if (!mainWindow || mainWindow.isDestroyed() || !logicalBounds) return false;
  const nx = Math.round(x);
  const ny = Math.round(y);
  if (!force && logicalBounds.x === nx && logicalBounds.y === ny) return false;

  logicalBounds.x = nx;
  logicalBounds.y = ny;
  positionSubmitCount += 1;

  if (useNativePositionBackend()) {
    try {
      const phys = screen.dipToScreenPoint({ x: nx, y: ny });
      bridge.moveWindowPhysical(mainWindow.getNativeWindowHandle(), phys.x, phys.y);
      return true;
    } catch (error) {
      logEvent(`Native SetWindowPos failed, falling back to Electron: ${error.message}`);
    }
  }
  mainWindow.setPosition(nx, ny);
  return true;
}

function setLogicalBounds(nextBounds, useBoundsAPI = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  logicalBounds = { ...nextBounds };
  if (useBoundsAPI) mainWindow.setBounds({ ...nextBounds }, false);
  else applyLogicalPosition(nextBounds.x, nextBounds.y, true);
  applyWindowShape();
}

function safeBoundsOnScreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const s = store.get();
  const b = logicalBounds || mainWindow.getBounds();
  const pos = clampPosition(b.x, b.y, s.petSize, workAreas());
  setLogicalBounds({ x: pos.x, y: pos.y, width: b.width, height: b.height });
  return logicalBounds ? { ...logicalBounds } : null;
}

function applyWindowSettings(previous = {}) {
  const s = store.get();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (previous.alwaysOnTop !== s.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(s.alwaysOnTop, s.alwaysOnTop ? 'floating' : 'normal');
  }
  if (previous.clickThrough !== s.clickThrough) {
    mainWindow.setIgnoreMouseEvents(s.clickThrough, s.clickThrough ? { forward: true } : undefined);
  }
  mainWindow.webContents.send('pet:settings', settingsPayload());
  applyWindowShape();
  syncBackgroundLoops();
  syncChaseHighFps();
  refreshMenu();
}

function updateSettings(patch) {
  const cleanPatch = { ...patch };
  if (cleanPatch.chaseCursor === true) cleanPatch.freeRoam = false;
  if (cleanPatch.freeRoam === true) cleanPatch.chaseCursor = false;
  const previous = store.get();
  const next = store.update(cleanPatch);
  lines?.setSettings(next);
  applyWindowSettings(previous);
  if (next.clickThrough && !previous.clickThrough) {
    sendCommand('force-bubble', { text: bt('鼠标已穿透，按 Ctrl+Shift+K 恢复', 'Click-through is on. Press Ctrl+Shift+K to bring me back'), duration: 4200 });
  }
  return next;
}

function resizeStep(currentSize, direction) {
  const magnitude = currentSize < 120 ? 8 : currentSize > 360 ? 16 : 12;
  return currentSize + (direction > 0 ? magnitude : -magnitude);
}

// Single atomic resize step: update settings memory -> one setBounds + one shape ->
// one synchronous pet:settings push. Persistence and menu rebuild are debounced.
function applyPetSizeOnce(nextSize) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const clampedSize = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(nextSize)));
  const previousSize = store.get().petSize;
  if (clampedSize === previousSize) return false;
  stopInertia();

  const oldCenter = logicalBounds ? ballCenter(logicalBounds, previousSize) : ballCenter(mainWindow.getBounds(), previousSize);
  const nextDims = outerSizeFor(clampedSize);
  const pos = clampPosition(
    oldCenter.x - nextDims.width / 2,
    oldCenter.y - TOP_AREA - clampedSize / 2,
    clampedSize,
    workAreas(),
  );
  const nextBounds = { x: pos.x, y: pos.y, width: nextDims.width, height: nextDims.height };

  store.update({ petSize: clampedSize }, { save: false });
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => { if (store?.dirty) store.save(); }, 350);

  setLogicalBounds(nextBounds, true); // single setBounds + single applyWindowShape
  mainWindow.webContents.send('pet:settings', settingsPayload());
  lastInteractionAt = Date.now();

  clearTimeout(resizeMenuTimer);
  resizeMenuTimer = setTimeout(() => refreshMenu(), 180);

  if ((previousSize >= 100 && clampedSize < 100) || (clampedSize > 370 && previousSize <= 370)) {
    if (Date.now() - lastSizeMoodAt > 4000) {
      lastSizeMoodAt = Date.now();
      sendCommand('size-mood', { kind: clampedSize < 100 ? 'tiny' : 'huge', size: clampedSize });
    }
  }
  return true;
}

function resizePet(nextSize) {
  applyPetSizeOnce(nextSize);
}

// Leading-edge immediate response + 45ms throttle trailing flush of latest target.
function requestWheelResize(delta) {
  const direction = delta < 0 ? 1 : -1;
  const base = wheelTargetSize !== null ? wheelTargetSize : store.get().petSize;
  wheelTargetSize = Math.max(MIN_SIZE, Math.min(MAX_SIZE, resizeStep(base, direction)));
  if (!wheelTimer) {
    flushWheelResize();
    wheelTimer = setInterval(() => {
      if (wheelTargetSize === null) {
        clearInterval(wheelTimer);
        wheelTimer = null;
        return;
      }
      flushWheelResize();
    }, 45);
  }
}

function flushWheelResize() {
  const target = wheelTargetSize;
  wheelTargetSize = null;
  if (target !== null) applyPetSizeOnce(target);
}

function stopInertia(saveAfter = false) {
  if (inertiaTimer) clearInterval(inertiaTimer);
  inertiaTimer = null;
  if (saveAfter) saveLogicalPosition();
}

function saveLogicalPosition() {
  if (!logicalBounds || !store) return;
  const pos = clampPosition(logicalBounds.x, logicalBounds.y, store.get().petSize, workAreas());
  store.update({ position: pos });
}

function startInertia(velocity) {
  stopInertia();
  const settings = store.get();
  let vx = velocity.vx;
  let vy = velocity.vy;
  if (!settings.inertia || settings.reducedMotion || Math.hypot(vx, vy) < 0.12) {
    saveLogicalPosition();
    return;
  }
  vx = Math.max(-2.4, Math.min(2.4, vx));
  vy = Math.max(-2.4, Math.min(2.4, vy));
  const pos = { x: logicalBounds.x, y: logicalBounds.y };
  const startedAt = Date.now();
  let lastTick = startedAt;

  inertiaTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || dragTracker) {
      stopInertia(true);
      return;
    }
    const now = Date.now();
    const dt = Math.min(32, Math.max(4, now - lastTick));
    lastTick = now;
    let nx = pos.x + vx * dt;
    let ny = pos.y + vy * dt;
    const area = screen.getDisplayMatching(logicalBounds).workArea;
    if (nx < area.x) { nx = area.x; vx = Math.abs(vx) * 0.5; }
    if (nx + logicalBounds.width > area.x + area.width) { nx = area.x + area.width - logicalBounds.width; vx = -Math.abs(vx) * 0.5; }
    if (ny < area.y) { ny = area.y; vy = Math.abs(vy) * 0.5; }
    if (ny + logicalBounds.height > area.y + area.height) { ny = area.y + area.height - logicalBounds.height; vy = -Math.abs(vy) * 0.5; }
    pos.x = nx;
    pos.y = ny;
    applyLogicalPosition(nx, ny);
    const decay = Math.pow(0.91, dt / 16);
    vx *= decay;
    vy *= decay;
    if (now - startedAt > 1700 || (now - startedAt > 200 && Math.hypot(vx, vy) * 16 < 0.35)) {
      stopInertia(true);
    }
  }, 16);
}

function stopDragTimers() {
  if (dragTimer) clearInterval(dragTimer);
  dragTimer = null;
}

function beginDrag() {
  if (!mainWindow || mainWindow.isDestroyed() || store.get().clickThrough) return;
  stopInertia();
  stopRoamAnimation();
  clearTimeout(savePositionTimer);
  menuOpen = false;
  if (dragTracker) return;
  const realBounds = mainWindow.getBounds();
  logicalBounds = { ...realBounds };
  const cursor = readCursorDip();
  dragTracker = new DragTracker(cursor, { ...logicalBounds }, Date.now());
  dragStartedAt = Date.now();
  lastInteractionAt = Date.now();

  // Main samples OS cursor at 100 Hz; renderer sends zero per-frame move IPC.
  dragTimer = setInterval(() => {
    if (!dragTracker) return stopDragTimers();
    if (process.platform === 'win32' && bridge && bridge.koffiLoaded && Date.now() - dragStartedAt > 100) {
      try {
        if (!bridge.isLeftButtonDown()) {
          finishDrag();
          sendCommand('external-drag-release', {});
          return;
        }
      } catch {}
    }
    const cursorNow = readCursorDip();
    const result = dragTracker.sample(cursorNow, Date.now());
    if (result.submitted) applyLogicalPosition(result.x, result.y);
  }, 10);
}

function finishDrag() {
  if (!dragTracker) return false;
  stopDragTimers();
  const tracker = dragTracker;
  dragTracker = null;
  const result = tracker.finish(readCursorDip(), Date.now());
  if (result.moved) startInertia(result.velocity);
  return result.moved;
}

function scheduleSavePosition(delay = 350) {
  clearTimeout(savePositionTimer);
  savePositionTimer = setTimeout(() => saveLogicalPosition(), delay);
}

function stopRoamAnimation() {
  if (roamAnimTimer) clearInterval(roamAnimTimer);
  roamAnimTimer = null;
}

function scheduleRoam() {
  clearTimeout(roamTimer);
  roamTimer = setTimeout(() => {
    maybeRoam();
    scheduleRoam();
  }, 48000 + Math.random() * 36000);
}

function maybeRoam() {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || !logicalBounds) return;
  const s = store.get();
  if (!s.freeRoam || s.quietMode || s.reducedMotion || dragTracker || menuOpen || Date.now() - lastInteractionAt < 18000) return;
  const b = { ...logicalBounds };
  const area = screen.getDisplayMatching(b).workArea;
  const dx = (Math.random() < 0.5 ? -1 : 1) * (70 + Math.random() * 100);
  const dy = (Math.random() - 0.5) * 50;
  const target = clampPosition(b.x + dx, b.y + dy, s.petSize, [area]);
  const t0 = Date.now();
  stopRoamAnimation();
  sendCommand('roam', { direction: gazeDirection(target.x - b.x, 0) });
  roamAnimTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || dragTracker) {
      stopRoamAnimation();
      return;
    }
    const p = Math.min(1, (Date.now() - t0) / 1250);
    const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    applyLogicalPosition(b.x + (target.x - b.x) * eased, b.y + (target.y - b.y) * eased);
    if (p >= 1) {
      stopRoamAnimation();
      saveLogicalPosition();
    }
  }, 24);
}

function syncBackgroundLoops() {
  const s = store.get();
  // Explicit 追着光标玩 toggle is an intentional user command: quietMode and
  // reducedMotion suppress passive/idle behaviors, NOT an explicit chase.
  if (s.chaseCursor && !chaseTimer) {
    if (mainWindow && !mainWindow.isDestroyed() && logicalBounds) {
      const real = mainWindow.getBounds();
      logicalBounds.x = real.x;
      logicalBounds.y = real.y;
    }
    const now0 = Date.now();
    chaseLastTickAt = now0;
    chaseCursorMovedAt = now0;
    chaseLastCursor = readCursorDip();
    chaseActive = false;
    chaseWasMoving = false;
    let chaseNextDueAt = 0;
    let chaseFloatX = logicalBounds.x;
    let chaseFloatY = logicalBounds.y;
    let chaseAppliedX = logicalBounds.x;
    let chaseAppliedY = logicalBounds.y;

    const chaseHz = () => {
      try {
        const hz = Number(screen.getDisplayMatching(logicalBounds).refreshRate);
        if (Number.isFinite(hz) && hz >= 30 && hz <= 500) return hz;
      } catch {}
      return 60;
    };

    const scheduleChase = (delayMs) => {
      if (!store.get().chaseCursor) { chaseTimer = null; return; }
      chaseTimer = setTimeout(runChaseTick, Math.max(1, delayMs));
    };

    const runChaseTick = () => {
      chaseTimer = null; // timeout consumed
      const nowMs = Date.now();
      chaseTickCount += 1;
      let nextMode = 'idle-poll'; // 'fast' (refresh-rate) | 'idle-poll' (20Hz low-power check) | 'slow' (hidden/blocked)
      try {
        const dtSec = Math.max(0.001, Math.min(0.1, (nowMs - chaseLastTickAt) / 1000));
        chaseLastTickAt = nowMs;
        if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || !logicalBounds) {
          chaseLastSkip = 'window-hidden';
          chaseFloatX = logicalBounds ? logicalBounds.x : chaseFloatX;
          chaseFloatY = logicalBounds ? logicalBounds.y : chaseFloatY;
          chaseAppliedX = chaseFloatX;
          chaseAppliedY = chaseFloatY;
          chaseWasMoving = false;
          nextMode = 'slow';
          return;
        }
        // Always start from current real window position: re-anchor float accumulator if anything
        // outside chase moved logicalBounds, or whenever chase is starting from rest.
        if (!chaseWasMoving || Math.abs(logicalBounds.x - chaseAppliedX) > 1 || Math.abs(logicalBounds.y - chaseAppliedY) > 1) {
          chaseFloatX = logicalBounds.x;
          chaseFloatY = logicalBounds.y;
          chaseAppliedX = logicalBounds.x;
          chaseAppliedY = logicalBounds.y;
        }
        const current = store.get();
        const menuBlocking = menuOpen && (nowMs - menuOpenedAt < 60000);
        if (!current.chaseCursor || dragTracker || inertiaTimer || roamAnimTimer || menuBlocking) {
          chaseActive = false;
          chaseWasMoving = false;
          chaseFloatX = logicalBounds.x;
          chaseFloatY = logicalBounds.y;
          chaseAppliedX = logicalBounds.x;
          chaseAppliedY = logicalBounds.y;
          nextMode = 'slow';
          chaseLastSkip = `blocked:${current.chaseCursor}:${menuBlocking ? 'menu' : 'busy'}`;
          return;
        }
        if (nowMs - lastInteractionAt < 1200) {
          chaseActive = false;
          chaseWasMoving = false;
          chaseFloatX = logicalBounds.x;
          chaseFloatY = logicalBounds.y;
          chaseAppliedX = logicalBounds.x;
          chaseAppliedY = logicalBounds.y;
          chaseLastSkip = 'interaction-cooldown';
          nextMode = 'idle-poll';
          return;
        }
        const cursor = readCursorDip();
        if (!chaseLastCursor || cursor.x !== chaseLastCursor.x || cursor.y !== chaseLastCursor.y) {
          chaseLastCursor = { x: cursor.x, y: cursor.y };
          chaseCursorMovedAt = nowMs;
        }
        const center = ballCenter({ x: chaseFloatX, y: chaseFloatY, width: logicalBounds.width, height: logicalBounds.height }, current.petSize);
        const dx = cursor.x - center.x;
        const dy = cursor.y - center.y;
        const distance = Math.hypot(dx, dy);
        const stopDist = chaseStopDistance(current.petSize);
        const maxSpeed = chaseSpeedFor(current.petSize);
        const activeCursor = nowMs - chaseCursorMovedAt < 8000;

        if (!chaseActive && distance > stopDist + 12 && distance < 6000 && activeCursor) chaseActive = true;
        if (chaseActive && distance <= stopDist + 2) chaseActive = false;

        if (chaseActive && distance > 0.5) {
          // dt-normalized proportional gain + px/s speed floor: identical physics on 60/120/144/240Hz.
          const gain = 1 - Math.exp(-dtSec * 15.8);
          const desired = (distance - stopDist) * gain;
          const step = Math.min(maxSpeed * dtSec, Math.max(75 * dtSec, desired));
          const allBounds = screen.getAllDisplays().map((d) => d.bounds);
          const pos = clampChaseWindowPosition(chaseFloatX + (dx / distance) * step, chaseFloatY + (dy / distance) * step, current.petSize, allBounds, { x: chaseFloatX, y: chaseFloatY });
          chaseFloatX = pos.x;
          chaseFloatY = pos.y;
          if (applyLogicalPosition(pos.x, pos.y)) {
            chaseAppliedX = logicalBounds.x;
            chaseAppliedY = logicalBounds.y;
            chaseLastRealCheckAt = nowMs;
            chaseWasMoving = true;
            chaseMovingUntil = nowMs + 150;
            chaseLastSkip = `chasing:${Math.round(distance)}`;
            const dir = gazeDirection(dx, dy);
            if (dir && nowMs - lastGazeAt > 650) {
              lastGazeAt = nowMs;
              mainWindow.webContents.send('pet:gaze', { direction: dir });
            }
          }
          nextMode = 'fast';
        } else if (chaseWasMoving) {
          chaseWasMoving = false;
          chaseFloatX = logicalBounds.x;
          chaseFloatY = logicalBounds.y;
          chaseAppliedX = logicalBounds.x;
          chaseAppliedY = logicalBounds.y;
          chaseLastSkip = `stopped-after-moving:${Math.round(distance)}`;
          saveLogicalPosition();
          nextMode = 'fast';
        } else {
          chaseFloatX = logicalBounds.x;
          chaseFloatY = logicalBounds.y;
          chaseAppliedX = logicalBounds.x;
          chaseAppliedY = logicalBounds.y;
          chaseLastSkip = `distance-idle:${Math.round(distance)}`;
          nextMode = (nowMs - chaseCursorMovedAt < 600) ? 'fast' : 'idle-poll';
          if (nowMs - chaseLastRealCheckAt > 2000) {
            chaseLastRealCheckAt = nowMs;
            const real = mainWindow.getBounds();
            if (Math.abs(real.x - logicalBounds.x) > 3 || Math.abs(real.y - logicalBounds.y) > 3) {
              logicalBounds.x = real.x;
              logicalBounds.y = real.y;
            }
          }
        }
      } finally {
        const nowEnd = Date.now();
        const periodMs = 1000 / chaseHz();
        let delayMs;
        if (nextMode === 'slow') {
          chaseNextDueAt = 0;
          delayMs = 120;
        } else if (nextMode === 'fast') {
          chaseNextDueAt = chaseNextDueAt > nowMs - periodMs ? chaseNextDueAt + periodMs : nowMs + periodMs;
          delayMs = Math.max(1, chaseNextDueAt - nowEnd);
        } else {
          chaseNextDueAt = 0;
          delayMs = 50; // 20Hz low-power check when neither ball nor cursor moves -> fewer timer wakeups on high-Hz screens
        }
        scheduleChase(delayMs);
      }
    };
    scheduleChase(0);
  } else if (!s.chaseCursor && chaseTimer) {
    clearTimeout(chaseTimer);
    chaseTimer = null;
    chaseWasMoving = false;
    chaseActive = false;
  }
}

function applyThemeToPet(mode) {
  currentThemeMode = mode === 'dark' ? 'dark' : 'light';
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:theme', { mode: currentThemeMode });
  refreshMenu();
}

async function switchTheme(mode) {
  if (themeSwitchBusy) return { ok: false, mode: currentThemeMode, busy: true };
  themeSwitchBusy = true;
  const targetName = mode === 'dark' ? bt('月之暗面', 'Dark Side') : bt('月之亮面', 'Moonlit');
  sendCommand('force-bubble', { text: bt(`正在切换到${targetName}…`, `Switching to ${targetName}…`), duration: 1400 });
  let result;
  try {
    result = await themeController.setMode(mode);
  } catch (error) {
    result = { ok: false, mode: currentThemeMode, error: String(error.message || error) };
  }
  themeSwitchBusy = false;
  applyThemeToPet(result.mode);

  if (result.ok) {
    const text = result.systemApplied
      ? lines.pick(result.mode === 'dark' ? 'themeDark' : 'themeLight')
      : bt(result.mode === 'dark' ? '月之暗面预览（Win11 同步改系统）' : '月之亮面预览（Win11 同步改系统）', result.mode === 'dark' ? 'Dark Side preview (system sync skipped)' : 'Moonlit preview (system sync skipped)');
    sendCommand('theme-changed', { mode: result.mode, text });
  } else {
    sendCommand('force-bubble', { text: bt('系统主题没切成功，可能被策略锁定了', 'System theme switch failed — it may be locked by policy'), duration: 3600 });
  }
  refreshMenu();
  return result;
}

function showPet() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (store.get().clickThrough) updateSettings({ clickThrough: false });
  safeBoundsOnScreen();
  mainWindow.showInactive();
  sendCommand('window-visibility', { visible: true });
  syncChaseHighFps();
  refreshMenu();
}

function hidePet() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  sendCommand('window-visibility', { visible: false });
  mainWindow.hide();
  syncChaseHighFps();
  refreshMenu();
}

function pokeFromMenu() {
  showPet();
  lastInteractionAt = Date.now();
  sendCommand('pat', { text: lines.pick('pat'), forceBubble: true });
}

function jumpFromMenu() {
  showPet();
  lastInteractionAt = Date.now();
  sendCommand('jump', { text: lines.pick('jump') });
}

function napFromMenu() {
  showPet();
  lastInteractionAt = Date.now();
  sendCommand('nap', {});
}

function bridgeFilePath() {
  return path.join(userDataRoot(), BRIDGE_FILE_NAME);
}

function hookScriptPath() {
  return path.join(userDataRoot(), HOOK_SCRIPT_FILENAME);
}

function currentKimiCodeHome() {
  return resolveKimiCodeHome(process.env);
}

// Whitelist enforced again on the receiver side (defense in depth): prompt,
// response_text, tool input etc. can never enter pet memory even if spoofed.
const HOOK_RECEIVE_WHITELIST = [
  'notification_type', 'finish_reason', 'stop_hook_active', 'severity',
  'is_steer', 'session_id', 'hook_event_name', 'reason', 'tool_name',
];
const WORK_SESSION_TTL_MS = 200000; // >3 missed 60s SessionHeartbeats; long builds with heartbeats never expire

function sanitizeHookData(raw) {
  const safe = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return safe;
  for (const key of HOOK_RECEIVE_WHITELIST) {
    const value = raw[key];
    if (typeof value === 'string') safe[key] = value.slice(0, 80);
    else if (typeof value === 'boolean') safe[key] = value;
  }
  return safe;
}

function safeEqualToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !b.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch { return false; }
}

function startHookServer() {
  if (hookServer && hookSocketBound) return Promise.resolve(true);
  stopHookServer();
  hookToken = crypto.randomBytes(24).toString('hex');
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4' });
    let settled = false;
    const fail = () => {
      if (!settled) { settled = true; try { socket.close(); } catch {} resolve(false); }
      hookSocketBound = false;
      if (hookServer === socket) { hookServer = null; hookPort = 0; }
    };
    socket.on('error', (err) => {
      logEvent(`Hook UDP socket error: ${err.message}`);
      fail();
    });
    socket.on('message', (msg, rinfo) => {
      try {
        if (rinfo && rinfo.address && rinfo.address !== '127.0.0.1' && rinfo.address !== '::ffff:127.0.0.1') return;
        if (!msg || msg.length < 16 || msg.length > 16384) return;
        const parsed = JSON.parse(msg.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || !safeEqualToken(parsed.token, hookToken)) return;
        if (typeof parsed.event !== 'string' || !HOOK_EVENTS.includes(parsed.event)) return;
        handleKimiHook({ event: parsed.event, data: sanitizeHookData(parsed.data) });
      } catch {}
    });
    socket.once('listening', () => {
      if (settled) return;
      settled = true;
      hookServer = socket;
      hookSocketBound = true;
      hookPort = socket.address().port;
      try {
        fs.writeFileSync(bridgeFilePath(), JSON.stringify({
          port: hookPort, token: hookToken, pid: process.pid, transport: 'udp', updatedAt: Date.now(),
        }), { mode: 0o600 });
      } catch (err) { logEvent(`Bridge file write failed: ${err.message}`); }
      resolve(true);
    });
    try { socket.bind(0, '127.0.0.1'); } catch { fail(); }
  });
}

function stopHookServer() {
  const sock = hookServer;
  const wasBound = hookSocketBound;
  hookServer = null;
  hookSocketBound = false;
  hookPort = 0;
  hookToken = null;
  if (sock) {
    try {
      sock.removeAllListeners('message');
      if (wasBound) sock.close(() => {});
    } catch {}
  }
  try { fs.rmSync(bridgeFilePath(), { force: true }); } catch {}
}

function ensureWorkWatchdog() {
  if (workIdleWatchTimer) return;
  workIdleWatchTimer = setInterval(() => pruneStaleWorkSessions(Date.now()), 15000);
  if (typeof workIdleWatchTimer.unref === 'function') workIdleWatchTimer.unref();
}

function stopWorkWatchdog() {
  if (workIdleWatchTimer) clearInterval(workIdleWatchTimer);
  workIdleWatchTimer = null;
}

function clearWorkSessions(nextState = 'idle') {
  workingSessions.clear();
  stopWorkWatchdog();
  if (nextState) {
    kimiWorkState = nextState;
    sendCommand('work-state', { state: nextState });
  }
}

function pruneStaleWorkSessions(now) {
  if (!workingSessions.size) { stopWorkWatchdog(); return false; }
  for (const [sid, ts] of workingSessions) {
    if (now - ts > WORK_SESSION_TTL_MS) workingSessions.delete(sid);
  }
  if (!workingSessions.size) {
    stopWorkWatchdog();
    if (kimiWorkState === 'working') {
      kimiWorkState = 'idle';
      sendCommand('work-state', { state: 'idle' });
      sendQuotaToRenderer();
    }
    return true;
  }
  return false;
}

function sendQuotaToRenderer(snapshot) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const snap = snapshot || (quotaService ? quotaService.getSnapshot() : { status: 'idle', windows: [] });
  mainWindow.webContents.send('pet:quota', {
    ...snap,
    hooksLastSeenAt: kimiLastHookAt,
    kimiWorkState,
  });
}

function buildQuotaBubbleText(snapshot, { cooldownSkipped = false } = {}) {
  const en = currentLang() === 'en';
  if (cooldownSkipped) return en ? 'Just checked — try again in 3s.' : '刚查过啦，歇 3 秒再刷，省得被接口限流';
  if (!snapshot) return en ? 'Not read yet — try again shortly.' : '额度还没读出来，稍后再点我试试';
  const err = snapshot.error || '';
  const parts = (snapshot.windows || []).slice(0, 2).map((w) => `${quotaWindowLabel(w)} ${Math.round(w.remainingPct)}%`);
  if (parts.length && snapshot.status === 'ok') {
    const t = new Date(snapshot.updatedAt || Date.now());
    const hhmm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    return en ? `${parts.join(' · ')} | updated ${hhmm}` : `${parts.join(' · ')}｜${hhmm}更新`;
  }
  if (en) {
    if (snapshot.status === 'rate_limited') return 'Rate-limited — try again in 1 minute.';
    if (snapshot.status === 'network_error') return err === 'timeout' ? 'Quota timed out — check network/proxy.' : 'No link to quota server — check network.';
    if (err === 'token-revoked') return 'Token revoked — run /login in Kimi Code.';
    if (snapshot.status === 'token-expired' || snapshot.status === 'rejected') return 'Token expired — send a msg in Kimi Code.';
    if (snapshot.status === 'no-credential') return err === 'no-config' ? 'No Kimi Code config — install & sign in.' : 'Not logged in — run kimi login first.';
    if (err === 'unsupported-storage') return 'Token in OS keychain — file reader only.';
    if (err === 'unsupported-base-url' || err === 'region-slot-mismatch') return 'Custom URL — token kept local for safety.';
    if (err === 'redirect-refused') return 'Redirect refused — token kept safe.';
    if (err === 'invalid-json' || err === 'schema-invalid' || err === 'response-too-large') return 'Quota format changed — try later.';
    if (err === 'http-404') return 'Plan API closed — check web console.';
    if (err && /^http-5\d\d$/.test(err)) return 'Quota server hiccup — try later.';
    if (snapshot.status === 'empty') return 'No plan quota data for this account.';
    if (parts.length) return `${parts.join(' · ')} (cached)`;
    return 'Not synced — run Kimi Code once first.';
  }
  if (snapshot.status === 'rate_limited') return '查额度太频繁被限流啦，过 1 分钟再点我';
  if (snapshot.status === 'network_error') return err === 'timeout' ? '查额度超时了，看看网络或代理通不通' : '网络连不上额度接口，检查网络后再试';
  if (err === 'token-revoked') return '登录令牌已注销，去 Kimi Code 用 /login 重新登录';
  if (snapshot.status === 'token-expired' || snapshot.status === 'rejected') return '令牌过期，去 Kimi Code 发句话就能刷新';
  if (snapshot.status === 'no-credential') {
    return err === 'no-config' ? '没找到 Kimi Code 配置，先装并登录 Kimi Code' : '没找到登录凭据，先在终端登录 Kimi Code';
  }
  if (err === 'unsupported-storage') return '令牌存在系统钥匙串里，小蓝球只读文件凭据';
  if (err === 'unsupported-base-url' || err === 'region-slot-mismatch') return '自定义接口地址不发令牌，为保护账号只查官方额度';
  if (err === 'redirect-refused') return '接口返回了跳转地址，为保护令牌已拒绝跟随';
  if (err === 'invalid-json' || err === 'schema-invalid' || err === 'response-too-large') return '额度接口返回格式变了，稍后再试试';
  if (err === 'http-404') return '当前账号暂未开放套餐额度接口，去控制台看';
  if (err && /^http-5\d\d$/.test(err)) return 'Kimi 额度服务器开小差了，过会儿再点我';
  if (snapshot.status === 'empty') return '这个账号暂未返回套餐额度记录';
  if (parts.length) return `${parts.join(' · ')}（上次缓存）`;
  return '额度暂时没同步上，去 Kimi Code 跑一轮试试';
}

function refreshQuota({ manual = false, minIntervalMs = 0 } = {}) {
  if (!quotaService) return Promise.resolve(null);
  const now = Date.now();
  if (manual) {
    if (now - lastManualQuotaFetchAt < 3000 && !quotaService.inFlight) {
      return Promise.resolve({ snapshot: quotaService.getSnapshot(), cooldownSkipped: true, ...quotaService.getSnapshot() });
    }
    lastManualQuotaFetchAt = now;
  } else if (now - lastQuotaFetchAt < minIntervalMs) {
    return Promise.resolve(quotaService.getSnapshot());
  }
  lastQuotaFetchAt = now;
  return quotaService.fetchNow({ force: manual }).then((snap) => {
    sendQuotaToRenderer(snap);
    checkLowQuotaAlert(snap);
    return snap;
  }).catch(() => quotaService.getSnapshot());
}

function checkLowQuotaAlert(snapshot) {
  if (!snapshot || snapshot.status !== 'ok' || !snapshot.windows || !snapshot.windows.length) return;
  if (!store.get().workMode || store.get().quietMode) return;
  const primary = snapshot.windows.find((w) => w.id === 'five_hour') || snapshot.windows[0];
  if (!primary) return;
  if (primary.remainingPct >= 20) { lowQuotaAlertKey = null; return; }
  if (primary.remainingPct < 15) {
    const key = `${primary.id}:${primary.resetAt || 'cycle'}`;
    if (lowQuotaAlertKey !== key) {
      lowQuotaAlertKey = key;
      sendCommand('force-bubble', { text: bt(`${primary.label} 额度只剩 ${Math.round(primary.remainingPct)}% 啦，省着点用～`, `${quotaWindowLabel(primary)} quota is down to ${Math.round(primary.remainingPct)}% — pace yourself~`), duration: 4000 });
    }
  }
}

function scheduleHookQuotaRefresh() {
  clearTimeout(quotaHookDebounceTimer);
  quotaHookDebounceTimer = setTimeout(() => {
    refreshQuota({ minIntervalMs: 20000 }).catch(() => {});
  }, 900);
}

function isWatchingKimiTerminal() {
  const fg = bridge ? bridge.getForegroundProcessName() : null;
  return Boolean(fg && TERMINAL_PROCESSES.has(fg));
}

function celebrateKimiDone(now, quiet, sourceState = 'done') {
  if (now - lastDoneCelebrationAt <= 1500) {
    if (kimiWorkState === 'working') {
      kimiWorkState = 'idle';
      sendCommand('work-state', { state: 'idle' });
    }
    return;
  }
  lastDoneCelebrationAt = now;
  kimiWorkState = sourceState;
  const watching = isWatchingKimiTerminal();
  const showText = !quiet && !watching && now - lastWorkBubbleAt > 5000;
  if (showText) lastWorkBubbleAt = now;
  sendCommand('work-state', { state: sourceState, text: lines.pick('workDone'), showText });
}

let lastChaseHighFpsSent = null;

function syncChaseHighFps() {
  const highFps = Boolean(store && store.get().chaseCursor && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  if (highFps !== lastChaseHighFpsSent) {
    lastChaseHighFpsSent = highFps;
    sendCommand('chase-fps-mode', { highFps });
  }
}

function hasKimiCodeCredentialFile() {
  try {
    const dir = path.join(currentKimiCodeHome(), 'credentials');
    return fs.readdirSync(dir).some((name) => name.endsWith('.json'));
  } catch {
    return false;
  }
}

function handleKimiHook({ event, data = {} }) {
  if (event === 'SessionHeartbeat') {
    // Liveness-only signal: refresh tracked active turn timestamps without quota fetch, bubble or state churn.
    kimiLastHookAt = Date.now();
    const rawSidHb = typeof data.session_id === 'string' ? data.session_id.trim() : '';
    const sidHb = rawSidHb ? rawSidHb.slice(0, 80) : 'default';
    if (workingSessions.has(sidHb)) {
      workingSessions.set(sidHb, kimiLastHookAt);
      ensureWorkWatchdog();
    }
    return { ok: true, event, heartbeat: true };
  }
  kimiLastHookAt = Date.now();
  kimiLastEvent = event;
  kimiHookCount += 1;
  const now = kimiLastHookAt;
  const quiet = store.get().quietMode;
  const rawSid = typeof data.session_id === 'string' ? data.session_id.trim() : '';
  const sid = rawSid ? rawSid.slice(0, 80) : 'default';
  scheduleHookQuotaRefresh();

  if (event === 'UserPromptSubmit') {
    workingSessions.set(sid, now);
    ensureWorkWatchdog();
    kimiWorkState = 'working';
    sendCommand('work-state', { state: 'working' });
  } else if (event === 'SessionStart') {
    // A new session opening must NOT clear other sessions that are already running.
    if (workingSessions.size === 0 && kimiWorkState !== 'working') {
      kimiWorkState = 'idle';
      sendCommand('work-state', { state: 'idle' });
    }
    if (!quiet && now - lastWorkBubbleAt > 20000) {
      lastWorkBubbleAt = now;
      sendCommand('force-bubble', { text: lines.pick('workStart'), duration: 2600 });
    }
  } else if (event === 'Stop') {
    workingSessions.delete(sid);
    if (workingSessions.size > 0) {
      ensureWorkWatchdog();
      kimiWorkState = 'working';
      sendCommand('work-state', { state: 'working' });
    } else {
      stopWorkWatchdog();
      celebrateKimiDone(now, quiet, 'done');
    }
  } else if (event === 'SessionEnd') {
    workingSessions.delete(sid);
    if (workingSessions.size === 0) {
      stopWorkWatchdog();
      kimiWorkState = 'idle';
      sendCommand('work-state', { state: 'idle' });
    }
  } else if (event === 'StopFailure') {
    // Official StopFailure replaces Stop when a turn fails with an error.
    workingSessions.delete(sid);
    if (workingSessions.size > 0) {
      ensureWorkWatchdog();
      kimiWorkState = 'working';
      sendCommand('work-state', { state: 'working' });
    } else {
      stopWorkWatchdog();
      kimiWorkState = 'alert';
      const showText = !quiet && now - lastWorkBubbleAt > 5000;
      if (showText) lastWorkBubbleAt = now;
      sendCommand('work-state', { state: 'alert', text: lines.pick('workAlert'), showText });
    }
  } else if (event === 'Interrupt') {
    // Official Interrupt replaces Stop when user presses Esc/cancels: no celebration, no stuck 'working'.
    workingSessions.delete(sid);
    if (workingSessions.size > 0) {
      ensureWorkWatchdog();
      kimiWorkState = 'working';
      sendCommand('work-state', { state: 'working' });
    } else {
      stopWorkWatchdog();
      kimiWorkState = 'idle';
      sendCommand('work-state', { state: 'idle' });
    }
  } else if (event === 'PermissionRequest') {
    // Non-blocking fire-and-forget in official 2.11.1: user must approve a tool permission.
    if (workingSessions.has(sid)) workingSessions.set(sid, now);
    kimiWorkState = 'alert';
    const showText = !quiet && now - lastWorkBubbleAt > 5000;
    if (showText) lastWorkBubbleAt = now;
    const tool = typeof data.tool_name === 'string' && data.tool_name ? bt(`（${data.tool_name.slice(0, 16)}）`, ` (${data.tool_name.slice(0, 16)})`) : '';
    sendCommand('work-state', { state: 'alert', text: bt(`Kimi Code 在等你确认权限${tool}`, `Kimi Code needs your OK on a permission${tool}`), showText });
  } else if (event === 'PermissionResult') {
    if (workingSessions.has(sid)) {
      workingSessions.set(sid, now);
      ensureWorkWatchdog();
      if (kimiWorkState === 'alert') {
        kimiWorkState = 'working';
        sendCommand('work-state', { state: 'working' });
      }
    }
  } else if (event === 'Notification') {
    if (workingSessions.has(sid)) workingSessions.set(sid, now);
    const ntype = String(data.notification_type || '');
    const sev = String(data.severity || '').toLowerCase();
    if (ntype.includes('completed')) {
      if (workingSessions.size === 0) celebrateKimiDone(now, quiet, 'done');
    } else if (sev === 'error' || /error|fail|permission|input|approval/i.test(ntype)) {
      kimiWorkState = 'alert';
      const showText = !quiet && now - lastWorkBubbleAt > 6000;
      if (showText) lastWorkBubbleAt = now;
      sendCommand('work-state', { state: 'alert', text: lines.pick('workAlert'), showText });
    }
  }
  sendQuotaToRenderer();
  return { ok: true, event };
}

async function setWorkMode(enabled, options = {}) {
  const next = Boolean(enabled);
  const myOp = ++workModeOpSeq;
  updateSettings({ workMode: next });
  if (next) {
    const serverOk = await startHookServer();
    // Concurrent toggle guard: user switched work mode again while socket was binding.
    if (myOp !== workModeOpSeq || !store.get().workMode) {
      if (!store.get().workMode) {
        try { uninstallHooks({ codeHome: currentKimiCodeHome() }); } catch {}
        stopHookServer();
      }
      return { ok: false, cancelled: true, serverOk, hookResult: { ok: false, reason: 'cancelled' } };
    }
    let hookResult = { ok: false };
    try {
      hookResult = installHooks({
        codeHome: currentKimiCodeHome(),
        execPath: process.execPath,
        scriptPath: hookScriptPath(),
        bridgeFilePath: bridgeFilePath(),
      });
    } catch (err) {
      hookResult = { ok: false, reason: err.message };
      logEvent(`Install hooks failed: ${err.message}`);
    }
    sendCommand('work-state', { state: kimiWorkState === 'working' ? 'working' : 'idle' });
    refreshQuota({ manual: true }).catch(() => {});
    if (!options.silent) {
      const text = hookResult.ok && serverOk
        ? bt(
            hasKimiCodeCredentialFile() ? '蓝球工位开张！CLI 若已开着，输入 /reload 接入状态' : '工位已开启；Kimi Code 登录后自动读额度，CLI 先 /reload',
            hasKimiCodeCredentialFile() ? 'Desk open! In CLI type /reload.' : 'Desk on! Log in for quota; CLI /reload.'
          )
        : hookResult.reason === 'unsupported-hooks-format'
          ? bt('检测到非标准 hooks 配置，未改动；额度胶囊照常可用', 'Hooks untouched; quota chip still on.')
          : bt('额度胶囊已开启；Hook 写入失败，可看菜单排查', 'Quota chip on; hook failed — see menu.');
      sendCommand('force-bubble', { text, duration: 4200 });
    }
    refreshMenu();
    return { ok: Boolean(hookResult.ok && serverOk), hookResult, serverOk, bridgeFile: bridgeFilePath() };
  }

  try { uninstallHooks({ codeHome: currentKimiCodeHome() }); } catch (err) { logEvent(`Uninstall hooks failed: ${err.message}`); }
  stopHookServer();
  clearTimeout(quotaHookDebounceTimer);
  clearWorkSessions('idle');
  refreshMenu();
  return { ok: true, removedHooks: true };
}

function launchKimiCodeInTerminal() {
  if (process.platform !== 'win32') {
    sendCommand('force-bubble', { text: bt('在 Windows 终端里输入 kimi 就能启动我搭档～', 'Type kimi in a Windows terminal to launch my coding partner~'), duration: 3200 });
    return;
  }
  try {
    const child = spawn('cmd.exe', ['/c', 'start', 'Kimi Code', 'cmd.exe', '/k', 'kimi'], { detached: true, stdio: 'ignore' });
    child.on('error', () => sendCommand('force-bubble', { text: bt('没找到终端，手动输入 kimi 启动吧', "Couldn't find a terminal — launch it manually with kimi"), duration: 3200 }));
    child.unref();
    sendCommand('force-bubble', { text: bt('正在拉起终端 Kimi Code…', 'Opening Kimi Code in a terminal…'), duration: 2400 });
  } catch {
    sendCommand('force-bubble', { text: bt('启动终端失败，手动输入 kimi 吧', 'Failed to open terminal — please run kimi manually'), duration: 3200 });
  }
}

function startQuotaLoop() {
  if (quotaPollTimer) clearInterval(quotaPollTimer);
  quotaPollTimer = setInterval(() => {
    if (!store.get().workMode) return;
    refreshQuota({ minIntervalMs: 5 * 60 * 1000 }).catch(() => {});
  }, 60 * 1000);
}

function switchLanguage(nextLang) {
  const lang = nextLang === 'en' || nextLang === 'zh' ? nextLang : (store.get().language === 'en' ? 'zh' : 'en');
  updateSettings({ language: lang });
  sendCommand('force-bubble', {
    text: lang === 'en' ? 'Switched to English!' : '已切回中文啦，接着陪你～',
    duration: 2800,
  });
  return lang;
}

function buildAboutOptions() {
  if (currentLang() === 'en') {
    return {
      type: 'info',
      title: 'About Kimi Little Blue Ball',
      message: `Kimi Little Blue Ball v${app.getVersion()} (Unofficial)`,
      detail: 'Click upper half to pat, lower half to poke; double-click to jump; hold and drag to move; mouse wheel to resize (64–440); right-click for the menu.\n\nHighlights: smooth native SetWindowPos dragging; gaze following; Blue Ball Desk (Kimi Code status sync & quota chip); staged impatience / anger / cool-down reactions; Moonlit and Dark Side themes that can also switch Windows light/dark mode.\n\nShortcuts: Ctrl+Shift+K exits click-through; Ctrl+Shift+H shows/hides the pet. Space to jump, Esc to hide the bubble.\n\nThis is an unofficial personal desktop pet, not endorsed by, sponsored by, or affiliated with Moonshot AI. The blue ball animation asset comes from MoonshotAI\'s open-source kimi-code repository (MIT License).',
      buttons: ['Got it'],
      noLink: true,
    };
  }
  return {
    type: 'info',
    title: '关于 Kimi小蓝球',
    message: `Kimi小蓝球 v${app.getVersion()}`,
    detail: '左键点上半部分摸头、下半部分戳身体；双击跳跃；按住拖拽；滚轮调大小（64～440）；右键菜单。\n\n亮点：原生 SetWindowPos 平滑拖拽；视线跟随；蓝球工位（Kimi Code 状态联动与额度胶囊）；耐心分阶段的不耐烦/生气/回怼/消气；月之亮面与月之暗面可切换 Windows 系统深浅色。\n\n快捷键：Ctrl+Shift+K 关闭鼠标穿透；Ctrl+Shift+H 显示/隐藏。空格跳跃，Esc 收起气泡。\n\n本桌宠为个人非官方作品，与月之暗面无官方背书或赞助关系。动态形象来自 MoonshotAI 开源仓库 kimi-code（MIT）。',
    buttons: ['知道啦'],
    noLink: true,
  };
}

function openAbout() {
  const options = buildAboutOptions();
  if (mainWindow && mainWindow.isVisible()) dialog.showMessageBox(mainWindow, options);
  else dialog.showMessageBox(options);
}

function menuTemplate() {
  const s = store.get();
  const en = s.language === 'en';
  const focus = focusTimer.getState();
  const presets = en
    ? [
        { size: 80, label: 'Tiny (80)' },
        { size: 130, label: 'Compact (130)' },
        { size: 210, label: 'Standard (210)' },
        { size: 300, label: 'Large (300)' },
        { size: 420, label: 'Huge (420)' },
      ]
    : [
        { size: 80, label: '迷你（80）' },
        { size: 130, label: '小巧（130）' },
        { size: 210, label: '标准（210）' },
        { size: 300, label: '大号（300）' },
        { size: 420, label: '超大（420）' },
      ];
  const remainingText = `${String(Math.floor(focus.remainingSec / 60)).padStart(2, '0')}:${String(focus.remainingSec % 60).padStart(2, '0')}`;
  const packRadios = en
    ? [['gentle', LINE_PACKS_EN.gentle.label], ['work', LINE_PACKS_EN.work.label], ['study', LINE_PACKS_EN.study.label], ['sassy', LINE_PACKS_EN.sassy.label]]
    : [['gentle', '温柔陪伴'], ['work', '打工人互助'], ['study', '学习搭子'], ['sassy', '嘴硬损友']];

  return [
    { label: 'Kimi小蓝球', enabled: false },
    { label: en ? (mainWindow?.isVisible() ? 'Hide to tray' : 'Bring to desktop (Ctrl+Shift+H)') : (mainWindow?.isVisible() ? '藏进托盘' : '叫回桌面（Ctrl+Shift+H）'), click: () => (mainWindow?.isVisible() ? hidePet() : showPet()) },
    { type: 'separator' },
    {
      label: en ? 'Play' : '一起玩',
      submenu: [
        { label: en ? 'Pat head' : '摸摸头', click: pokeFromMenu },
        { label: en ? 'Jump' : '跳一下', click: jumpFromMenu },
        { label: en ? 'Nap a bit' : '小憩一下', click: napFromMenu },
      ],
    },
    { label: en ? 'Chase the cursor' : '追着光标玩', type: 'checkbox', checked: s.chaseCursor, click: (item) => { updateSettings({ chaseCursor: item.checked }); if (item.checked) sendCommand('force-bubble', { text: bt('光标去哪儿我就去哪儿，来抓我呀！', 'Catch me if you can — cursor where?!'), duration: 2600 }); } },
    { label: en ? 'Open Kimi on the web' : '打开 Kimi 网页版', click: () => { shell.openExternal('https://www.kimi.com/'); } },
    { type: 'separator' },
    {
      label: en ? `Theme: ${currentThemeMode === 'dark' ? 'Dark Side' : 'Moonlit'}` : `外观：${currentThemeMode === 'dark' ? '月之暗面' : '月之亮面'}`,
      submenu: [
        { label: en ? 'Moonlit' : '月之亮面', type: 'radio', checked: currentThemeMode === 'light', click: () => switchTheme('light') },
        { label: en ? 'Dark Side' : '月之暗面', type: 'radio', checked: currentThemeMode === 'dark', click: () => switchTheme('dark') },
        { type: 'separator' },
        { label: en ? 'Also syncs Windows dark/light mode and bubble theme' : '同步切换 Windows 深浅色与气泡主题', enabled: false },
      ],
    },
    {
      label: en ? `Size (wheel 64–440): ${s.petSize}` : `大小（滚轮 64～440）：${s.petSize}`,
      submenu: [
        ...presets.map(({ size, label }) => ({
          label,
          click: () => resizePet(size),
        })),
        { label: en ? 'Grow a bit' : '放大一点', click: () => resizePet(resizeStep(store.get().petSize, 1)) },
        { label: en ? 'Shrink a bit' : '缩小一点', click: () => resizePet(resizeStep(store.get().petSize, -1)) },
      ],
    },
    { label: en ? 'Always on top' : '始终置顶', type: 'checkbox', checked: s.alwaysOnTop, click: (item) => updateSettings({ alwaysOnTop: item.checked }) },
    { label: en ? 'Click-through (Ctrl+Shift+K to recover)' : '鼠标穿透（Ctrl+Shift+K 恢复）', type: 'checkbox', checked: s.clickThrough, click: (item) => updateSettings({ clickThrough: item.checked }) },
    {
      label: en ? 'More settings' : '更多设置',
      submenu: [
        { label: en ? 'Gaze follows cursor' : '视线跟随光标', type: 'checkbox', checked: s.gazeFollow, click: (item) => updateSettings({ gazeFollow: item.checked }) },
        { label: en ? 'Speech bubbles' : '说话气泡', type: 'checkbox', checked: s.speechBubbles, click: (item) => updateSettings({ speechBubbles: item.checked }) },
        { label: en ? 'Inertia glide on release' : '松手惯性滑动', type: 'checkbox', checked: s.inertia, click: (item) => updateSettings({ inertia: item.checked }) },
        { label: en ? 'Quiet mode (fewer interruptions)' : '安静模式（少主动打扰）', type: 'checkbox', checked: s.quietMode, click: (item) => updateSettings({ quietMode: item.checked }) },
        { label: en ? 'Free desktop roaming' : '桌面自由漂浮', type: 'checkbox', checked: s.freeRoam, click: (item) => updateSettings({ freeRoam: item.checked }) },
        { label: en ? 'Reduced motion' : '减少动态效果', type: 'checkbox', checked: s.reducedMotion, click: (item) => updateSettings({ reducedMotion: item.checked }) },
        { type: 'separator' },
        { label: en ? 'Reset position to bottom-right' : '重置位置到右下角', click: () => {
          stopInertia();
          const wa = screen.getPrimaryDisplay().workArea;
          const pos = defaultPosition(wa, store.get().petSize);
          const dims = outerSizeFor(store.get().petSize);
          setLogicalBounds({ x: pos.x, y: pos.y, width: dims.width, height: dims.height }, true);
          store.update({ position: pos });
          showPet();
        } },
        { label: en ? 'Launch at Windows startup' : '开机自动启动', type: 'checkbox', checked: s.openAtLogin, enabled: process.platform === 'win32', click: (item) => {
          updateSettings({ openAtLogin: item.checked });
          try {
            app.setLoginItemSettings({ openAtLogin: item.checked, path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
          } catch (error) { logEvent(`Login item failed: ${error.message}`); }
        } },
      ],
    },
    {
      label: en ? 'Line style' : '台词风格',
      submenu: [
        ...packRadios.map(([key, label]) => ({
          label,
          type: 'radio',
          checked: s.linePack === key,
          click: () => updateSettings({ linePack: key }),
        })),
        { type: 'separator' },
        { label: en ? 'Use custom lines' : '启用自定义台词', type: 'checkbox', checked: s.useCustomLines, click: (item) => { lines.reload(); updateSettings({ useCustomLines: item.checked }); } },
        { label: en ? `Open custom lines file (${lines.customLines.length} lines)` : `打开自定义台词文件（${lines.customLines.length} 句）`, click: () => { lines.ensureFile(); shell.openPath(lines.filePath); } },
        { label: en ? 'Reload custom lines file' : '重新加载台词文件', click: () => { lines.reload(); mainWindow?.webContents.send('pet:settings', settingsPayload()); refreshMenu(); sendCommand('force-bubble', { text: bt('新台词已经记住了', 'Got it — new lines memorized!'), duration: 2200 }); } },
      ],
    },
    {
      label: en ? (focus.active ? `Focusing: ${remainingText}` : 'Focus timer') : (focus.active ? `专注计时中：${remainingText}` : '专注陪伴'),
      submenu: [
        { label: en ? 'Focus for 25 minutes' : '开始专注 25 分钟', click: () => startFocus(25, 'focus') },
        { label: en ? 'Focus for 45 minutes' : '开始专注 45 分钟', click: () => startFocus(45, 'focus') },
        { label: en ? 'Take a 5-minute break' : '休息 5 分钟', click: () => startFocus(5, 'break') },
        { label: en ? 'Cancel timer' : '取消当前计时', enabled: focus.active, click: () => { focusTimer.stop(); sendCommand('force-bubble', { text: bt('计时取消啦', 'Timer cancelled.'), duration: 1800 }); } },
      ],
    },
    {
      label: en ? (s.workMode ? 'Blue Ball Desk (On)' : 'Blue Ball Desk (Kimi Code)') : (s.workMode ? '蓝球工位（已开启）' : '蓝球工位（Kimi Code）'),
      submenu: [
        { label: en ? 'Enable Blue Ball Desk mode' : '开启蓝球工位模式', type: 'checkbox', checked: s.workMode, click: (item) => setWorkMode(item.checked) },
        { label: en ? 'Refresh quota now' : '立即刷新额度', click: () => { refreshQuota({ manual: true }).then((snap) => sendCommand('force-bubble', { text: buildQuotaBubbleText(snap, { cooldownSkipped: Boolean(snap && snap.cooldownSkipped) }), duration: 3600 })); } },
        { type: 'separator' },
        { label: en ? 'Re-sync status hooks' : '重新同步状态 Hook', enabled: s.workMode, click: () => { setWorkMode(true).then((r) => sendCommand('force-bubble', { text: r.ok ? bt('Hook 已重写；CLI 开着请输入 /reload 生效', 'Hooks updated — type /reload in CLI.') : bt('Hook 写入失败，请检查 config.toml 格式', 'Hook failed — check config.toml.'), duration: 3800 })); } },
        { label: en ? 'Launch Kimi Code in terminal' : '终端启动 Kimi Code', click: launchKimiCodeInTerminal },
        { label: en ? 'Open Kimi Code console (usage)' : '打开 Kimi Code 控制台（查额度）', click: () => { shell.openExternal('https://www.kimi.com/code/console'); } },
        { label: en ? 'Open Kimi Code config folder' : '打开 Kimi Code 配置目录', click: () => { const dir = currentKimiCodeHome(); fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); } },
      ],
    },
    { type: 'separator' },
    { label: en ? '语言 Language: English → 中文' : '语言 Language: 中文 → English', click: () => switchLanguage() },
    { label: en ? 'About & shortcuts' : '关于与快捷键', click: openAbout },
    { label: en ? 'Quit little blue ball' : '退出小蓝球', click: () => { isQuitting = true; saveLogicalPosition(); app.quit(); } },
  ];
}

function buildMenu() {
  const template = menuTemplate();
  const wrapClicks = (items) => {
    for (const item of items) {
      if (typeof item.click === 'function') {
        const original = item.click;
        item.click = (...args) => {
          menuOpen = false; // any real menu item click guarantees menu-close flag reset
          lastInteractionAt = Date.now();
          return original(...args);
        };
      }
      if (item.submenu) wrapClicks(item.submenu);
    }
  };
  wrapClicks(template);
  lastBuiltMenu = Menu.buildFromTemplate(template);
  return lastBuiltMenu;
}

function refreshMenu() {
  if (!tray || !focusTimer) return;
  const menu = buildMenu();
  lastBuiltMenu = menu;
  tray.setContextMenu(menu);
}

function createTray() {
  const iconPath = path.join(__dirname, '../../assets/icon.png');
  const baseImage = nativeImage.createFromPath(iconPath);
  const multiIcon = nativeImage.createEmpty();
  for (const size of [16, 20, 24, 28, 32, 40, 48]) {
    const resized = baseImage.resize({ width: size, height: size, quality: 'best' });
    multiIcon.addRepresentation({ scaleFactor: size / 16, dataURL: resized.toDataURL() });
  }
  tray = new Tray(multiIcon.isEmpty() ? baseImage : multiIcon);
  tray.setToolTip('Kimi小蓝球 · Kimi Little Blue Ball');
  tray.on('double-click', () => { showPet(); sendCommand('force-bubble', { text: bt('我回来啦', "I'm back!"), duration: 2000 }); });
  refreshMenu();
}

function createMainWindow() {
  const s = store.get();
  const dims = outerSizeFor(s.petSize);
  const pos = s.position
    ? clampPosition(s.position.x, s.position.y, s.petSize, workAreas())
    : defaultPosition(screen.getPrimaryDisplay().workArea, s.petSize);
  logicalBounds = { x: pos.x, y: pos.y, width: dims.width, height: dims.height };

  mainWindow = new BrowserWindow({
    width: dims.width,
    height: dims.height,
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: s.alwaysOnTop,
    skipTaskbar: true,
    hasShadow: false,
    focusable: true,
    thickFrame: false,
    roundedCorners: false,
    icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      additionalArguments: TEST_MODE ? ['--kimi-pet-test=1'] : [],
    },
  });

  Menu.setApplicationMenu(null);
  if (mainWindow.isAlwaysOnTop()) mainWindow.setAlwaysOnTop(true, 'floating');
  applyWindowShape();

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('kimi-pet://pet/')) event.preventDefault();
  });
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    logEvent(`Renderer gone: ${JSON.stringify(details)}`);
    const decision = decideRendererReload(details && details.reason, rendererReloadHistory, Date.now());
    rendererReloadHistory = decision.history;
    if (!decision.allow || isQuitting) return;
    clearTimeout(rendererReloadTimer);
    rendererReloadTimer = setTimeout(() => {
      rendererReloadTimer = null;
      if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
        logEvent('Reloading renderer after crash');
        mainWindow.webContents.reload();
      }
    }, 2000);
  });

  mainWindow.on('moved', () => {
    // Never query or re-schedule save timers during high-frequency position-only motion.
    if (dragTracker || inertiaTimer || roamAnimTimer || Date.now() < chaseMovingUntil) return;
    const b = mainWindow.getBounds();
    if (logicalBounds) { logicalBounds.x = b.x; logicalBounds.y = b.y; }
    scheduleSavePosition(400);
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hidePet();
    }
  });

  mainWindow.loadURL('kimi-pet://pet/index.html');
}

function startFocus(minutes, kind) {
  showPet();
  focusTimer.start(minutes, kind);
  refreshMenu();
  sendCommand('focus-start', { kind, text: kind === 'break' ? bt('休息五分钟，放松一下吧', '5-min break — stretch a little~') : bt(`开始专注 ${minutes} 分钟，我陪你`, `Focusing for ${minutes} minutes — right here with you`) });
}

function showContextMenu() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopInertia(true);
  stopRoamAnimation();
  menuOpen = true;
  menuOpenedAt = Date.now();
  lastInteractionAt = Date.now();
  const menu = buildMenu();
  lastBuiltMenu = menu;
  menu.popup({
    window: mainWindow,
    callback: () => {
      menuOpen = false;
      lastInteractionAt = Date.now();
    },
  });
}

function registerShortcuts() {
  shortcutStatus.restore = globalShortcut.register('CommandOrControl+Shift+K', () => {
    updateSettings({ clickThrough: false });
    showPet();
    sendCommand('force-bubble', { text: bt('鼠标穿透已关闭，我又能被戳啦', "Click-through off — you can poke me again!"), duration: 2600 });
  });
  shortcutStatus.visibility = globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (mainWindow?.isVisible()) hidePet();
    else showPet();
  });
}

function startCursorTracking() {
  cursorTimer = setInterval(() => {
    const cursor = readCursorDip();
    if (!lastCursorPos || lastCursorPos.x !== cursor.x || lastCursorPos.y !== cursor.y) {
      lastCursorPos = { x: cursor.x, y: cursor.y };
      lastCursorMoveAt = Date.now();
    }
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || !logicalBounds) return;
    const s = store.get();
    if (!s.gazeFollow || dragTracker || menuOpen) return;
    const center = ballCenter(logicalBounds, s.petSize);
    const dx = cursor.x - center.x;
    const dy = cursor.y - center.y;
    if (Math.hypot(dx, dy) < s.petSize * 0.44) return;
    const direction = gazeDirection(dx, dy);
    const now = Date.now();
    if (direction && (direction !== lastGazeDirection || now - lastGazeAt > 3200)) {
      lastGazeDirection = direction;
      lastGazeAt = now;
      mainWindow.webContents.send('pet:gaze', { direction });
    }
  }, 130);
}

function startThemeSync() {
  nativeTheme.on('updated', () => {
    clearTimeout(themeNotifyTimer);
    themeNotifyTimer = setTimeout(async () => {
      try {
        if (process.platform === 'win32') {
          applyThemeToPet(await themeController.readMode(true));
        } else {
          applyThemeToPet(nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
        }
      } catch {}
    }, 180);
  });
  if (process.platform === 'win32') {
    themePollTimer = setInterval(async () => {
      try {
        const mode = await themeController.readMode(true);
        if (mode !== currentThemeMode) applyThemeToPet(mode);
      } catch {}
    }, 30000);
  }
}

function flattenMenuLabels(items, out = []) {
  for (const item of items) {
    if (item.label) out.push(item.label);
    if (item.submenu) {
      if (Array.isArray(item.submenu)) flattenMenuLabels(item.submenu, out);
      else if (Array.isArray(item.submenu.items)) flattenMenuLabels(item.submenu.items.map((mi) => ({ label: mi.label, submenu: mi.submenu?.items ? { items: mi.submenu.items } : null })), out);
    }
  }
  return out;
}

function packTestMenuItem(item) {
  return {
    label: item.label || null,
    type: item.type || 'normal',
    checked: item.type === 'radio' || item.type === 'checkbox' ? Boolean(item.checked) : null,
    enabled: item.enabled !== false,
    submenu: Array.isArray(item.submenu) ? item.submenu.map(packTestMenuItem) : null,
  };
}

function createTestHost() {
  return {
    menuTemplate: () => menuTemplate().map(packTestMenuItem),
    netFetchProbe: async (url, headers) => {
      try {
        const r = await net.fetch(String(url), {
          method: 'GET',
          headers: headers || {},
          redirect: 'error',
          signal: AbortSignal.timeout(3000),
        });
        const body = await r.text();
        return { ok: true, status: r.status, body };
      } catch (err) {
        return { ok: false, name: err && err.name, message: String(err && err.message || err) };
      }
    },
    quotaBubblePreview: (payload) => buildQuotaBubbleText(payload.snap, { cooldownSkipped: Boolean(payload.cooldownSkipped) }),
    setLanguage: (lang) => updateSettings({ language: lang }),
    defaultLanguage: () => (store ? store.defaultLanguage : 'zh'),
    switchLanguage: (lang) => switchLanguage(lang),
    aboutPreview: () => buildAboutOptions(),
    pickLine: (kind) => lines.pick(kind),
    clickMenuItem: async (label, checked) => {
      const menu = buildMenu();
      const findItem = (items) => {
        for (const item of items) {
          if (item.label === label) return item;
          const children = item.submenu?.items;
          if (children) { const found = findItem(children); if (found) return found; }
        }
        return null;
      };
      const item = findItem(menu.items);
      if (!item) throw new Error(`Menu item not found: ${label}`);
      if (item.type === 'checkbox' && typeof checked === 'boolean') item.checked = !checked;
      if (typeof item.click === 'function') {
        const maybePromise = item.click(item, mainWindow, {});
        if (maybePromise && typeof maybePromise.then === 'function') await maybePromise;
      }
      return true;
    },
    switchTheme: (mode) => switchTheme(mode),
    showPet: () => { showPet(); return true; },
    hidePet: () => { hidePet(); return true; },
    focusShort: (seconds) => { focusTimer.start(seconds / 60, 'focus'); return focusTimer.getState(); },
    setCursor: (x, y) => {
      if (x === null || x === undefined) { cursorOverride = null; return true; }
      setTestCursorPosition(Number(x), Number(y));
      return true;
    },
    playCursorPath: (points, stepMsIn) => {
      if (cursorTrackTimer) clearInterval(cursorTrackTimer);
      const list = Array.isArray(points) ? points.slice(0, 400) : [];
      const stepMs = Math.max(8, Math.min(80, Number(stepMsIn) || 12));
      if (!list.length) return Promise.resolve(false);
      setTestCursorPosition(list[0].x, list[0].y);
      let index = 1;
      return new Promise((resolve) => {
        cursorTrackTimer = setInterval(() => {
          if (index >= list.length) {
            clearInterval(cursorTrackTimer);
            cursorTrackTimer = null;
            resolve(true);
            return;
          }
          setTestCursorPosition(list[index].x, list[index].y);
          index += 1;
        }, stepMs);
      });
    },
    resetInteractionFlags: () => { menuOpen = false; lastInteractionAt = Date.now() - 2000; return true; },
    setMenuOpen: (open) => {
      menuOpen = Boolean(open);
      if (menuOpen) menuOpenedAt = Date.now();
      else lastInteractionAt = Date.now();
      return true;
    },
    forceBubble: (text, duration) => { sendCommand('force-bubble', { text, duration }); return true; },
    simulateStaleMenuFlag: (ageMs) => { menuOpen = true; menuOpenedAt = Date.now() - ageMs; return true; },
    setPosition: (x, y) => {
      const dims = logicalBounds ? { ...logicalBounds } : { ...mainWindow.getBounds() };
      setLogicalBounds({ ...dims, x: Math.round(x), y: Math.round(y) }, true);
      return true;
    },
    setWorkMode: (enabled, silent) => setWorkMode(Boolean(enabled), { silent: Boolean(silent) }),
    simulateHook: (event, data) => handleKimiHook({ event, data: sanitizeHookData(data) }),
    pruneWorkSessions: (advanceMs) => pruneStaleWorkSessions(Date.now() + advanceMs),
    resetWorkBubbleCooldown: () => { lastWorkBubbleAt = 0; return true; },
    resetQuotaCooldown: () => {
      lastManualQuotaFetchAt = 0;
      lastQuotaFetchAt = 0;
      if (quotaService) quotaService.retryAfterAt = 0;
      return true;
    },
    refreshQuota: () => refreshQuota({ manual: true }),
    setQuotaState: (payload) => {
      if (!quotaService) return false;
      const ws = Array.isArray(payload.windows) ? payload.windows.map((w) => ({ id: String(w.id || ''), label: String(w.label || ''), remainingPct: Number(w.remainingPct), resetAt: w.resetAt || null })) : [];
      quotaService.state = {
        status: String(payload.status || 'ok'),
        windows: ws,
        updatedAt: Number(payload.updatedAt) || Date.now(),
        stale: Boolean(payload.stale),
        error: payload.error || null,
      };
      quotaService.retryAfterAt = 0;
      lastQuotaFetchAt = Date.now();
      sendQuotaToRenderer(quotaService.getSnapshot());
      if (payload.runAlert) checkLowQuotaAlert(quotaService.getSnapshot());
      return true;
    },
    bridgeSecret: () => ({ port: hookPort, token: hookToken, bridgeFile: bridgeFilePath(), scriptPath: hookScriptPath() }),
  };
}

function setupIpc() {
  ipcMain.on('menu:show', showContextMenu);
  ipcMain.on('pet:renderer-ready', () => {
    rendererReady = true;
    mainWindow?.webContents.send('pet:settings', settingsPayload());
    mainWindow?.webContents.send('pet:focus', focusTimer.getState());
    mainWindow?.webContents.send('pet:theme', { mode: currentThemeMode });
    sendQuotaToRenderer();
    mainWindow?.showInactive();
    lastChaseHighFpsSent = null;
    syncChaseHighFps();
    const curVersion = app.getVersion();
    const startupBubble = decideStartupBubble(store.get().lastSeenVersion, curVersion, store.get().language);
    if (store.get().lastSeenVersion !== curVersion) store.update({ lastSeenVersion: curVersion });
    if (startupBubble) sendCommand('bubble', startupBubble); // normal bubble: respects speechBubbles setting
  });
  ipcMain.on('pet:interaction', () => { lastInteractionAt = Date.now(); });

  ipcMain.on('pet:drag-start', beginDrag);
  ipcMain.on('pet:drag-end', () => { finishDrag(); });

  ipcMain.on('pet:bubble-rect', (_event, rect) => {
    if (rect === null || rect === undefined) {
      lastBubbleRect = null;
    } else if (typeof rect === 'object' && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(rect[k]))) {
      lastBubbleRect = {
        x: Math.max(0, Math.min(500, rect.x)),
        y: Math.max(0, Math.min(200, rect.y)),
        width: Math.max(0, Math.min(500, rect.width)),
        height: Math.max(0, Math.min(120, rect.height)),
      };
    }
    applyWindowShape();
  });

  ipcMain.on('pet:wheel-resize', (_event, payload) => {
    if (!mainWindow || store.get().clickThrough) return;
    const delta = Number(payload?.delta) || 0;
    if (delta) requestWheelResize(delta);
  });

  ipcMain.on('pet:quota-click', () => {
    if (!store.get().workMode) return;
    refreshQuota({ manual: true }).then((snap) => {
      sendCommand('force-bubble', { text: buildQuotaBubbleText(snap, { cooldownSkipped: Boolean(snap && snap.cooldownSkipped) }), duration: 3600 });
    });
  });

  ipcMain.on('pet:renderer-error', (_event, message) => logEvent(`Renderer error: ${message}`));

  if (TEST_MODE) {
    ipcMain.handle('test:state', () => {

        if (!TEST_MODE) throw new Error('Test mode disabled');
        return {
          settings: store.get(),
          linePools: lines ? lines.pools() : null,
          bounds: logicalBounds ? { ...logicalBounds } : null,
          nativeBounds: mainWindow?.getBounds() || null,
          visible: mainWindow?.isVisible() || false,
          focus: focusTimer.getState(),
          labels: flattenMenuLabels(menuTemplate()),
          shortcuts: { ...shortcutStatus },
          rendererReady,
          dragActive: Boolean(dragTracker),
          inertiaActive: Boolean(inertiaTimer),
          chaseTimerActive: Boolean(chaseTimer),
          chaseTickCount,
          chaseLastSkip,
          liveCursor: readCursorDip(),
          positionSubmitCount,
          positionSaveCount: store.saveCount,
          themeMode: currentThemeMode,
          themeSwitchBusy,
          shapeApplied,
          shapeCount: lastShapeJson ? JSON.parse(lastShapeJson).length : 0,
          bridgeKoffiLoaded: bridge?.koffiLoaded || false,
          bridgeKoffiVersion: bridge?.koffiLoaded ? bridge.koffi.version : null,
          moveBackend: useNativePositionBackend() ? 'win32-set-window-pos' : 'electron-position',
          menuOpen,
          topLabels: menuTemplate().filter((it) => it.label).map((it) => it.label),
          kimiWorkState,
          kimiLastHookAt,
          kimiHookCount,
          kimiLastEvent,
          workingSessionCount: workingSessions.size,
          workIdleWatchActive: Boolean(workIdleWatchTimer),
          workModeOpSeq,
          quota: quotaService ? quotaService.getSnapshot() : null,
          hooksCountInConfig: (() => {
            try {
              const cfg = path.join(currentKimiCodeHome(), 'config.toml');
              if (!fs.existsSync(cfg)) return 0;
              const text = fs.readFileSync(cfg, 'utf8');
              return (text.match(/--kimi-ball-pet-hook/g) || []).length;
            } catch { return -1; }
          })(),
          kimiCodeHome: currentKimiCodeHome(),
          hookPort,
        };
    });

    const { runTestAction } = require('./test-actions');
    ipcMain.handle('test:action', (_event, action, payload = {}) => runTestAction(createTestHost(), action, payload));
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showPet();
    sendCommand('jump', { text: bt('我已经在桌面啦，不用开两个我', "I'm already on your desktop — one of me is plenty!") });
  });

  app.whenReady().then(async () => {
    app.setName('Kimi小蓝球桌宠');
    nativeTheme.themeSource = 'system';
    fs.mkdirSync(userDataRoot(), { recursive: true });

    bridge = new Win32Bridge();
    // First-install default language follows Windows preferred system language (zh* -> zh, else en);
    // once settings.json exists with a valid language, saved user choice always wins on later boots/upgrades.
    const envDefaultLang = process.env.KIMI_PET_DEFAULT_LANG;
    const defaultLanguage = envDefaultLang === 'en' || envDefaultLang === 'zh'
      ? envDefaultLang
      : resolveDefaultLanguage(typeof app.getPreferredSystemLanguages === 'function' ? app.getPreferredSystemLanguages() : [], app.getLocale());
    store = new SettingsStore(path.join(userDataRoot(), 'settings.json'), { defaultLanguage });
    store.load();
    lines = new LineLibrary(path.join(userDataRoot(), '自定义台词.txt'));
    lines.setSettings(store.get());

    quotaService = new KimiQuotaService({
      codeHome: currentKimiCodeHome(),
      cacheFilePath: path.join(userDataRoot(), 'quota-cache.json'),
      // Chromium network stack via Electron net.fetch: respects Windows system proxy/VPN & cert store.
      fetchImpl: (url, init) => net.fetch(url, init),
      onUpdate: (snap) => sendQuotaToRenderer(snap),
    });

    themeController = new SystemThemeController({ platform: process.platform, nativeTheme, bridge });
    try { currentThemeMode = await themeController.readMode(true); } catch { currentThemeMode = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'; }

    if (process.platform === 'win32' && app.isPackaged) {
      try {
        const osOpenAtLogin = app.getLoginItemSettings().openAtLogin;
        if (osOpenAtLogin !== store.get().openAtLogin) store.update({ openAtLogin: osOpenAtLogin });
      } catch {}
    }

    lines.watch((count) => {
      mainWindow?.webContents.send('pet:settings', settingsPayload());
      sendCommand('force-bubble', { text: bt(count ? `已更新 ${count} 句自定义台词` : '台词文件暂时没有有效句子', count ? `Loaded ${count} custom lines` : 'No valid lines found in the custom lines file yet'), duration: 2200 });
    });

    focusTimer = new FocusTimer({
      onUpdate: (state) => {
        mainWindow?.webContents.send('pet:focus', state);
        if (!state.active || state.remainingSec % 5 === 0) refreshMenu();
      },
      onComplete: ({ kind }) => {
        refreshMenu();
        const text = kind === 'break' ? bt('休息结束，慢慢回来吧', 'Break over — ease back in~') : bt('专注完成！起来活动一下吧', 'Focus done! Stand up & stretch~');
        sendCommand('focus-done', { kind, text });
        try {
          if (Notification.isSupported()) new Notification({ title: bt('小蓝球专注计时', 'Blue Ball Focus Timer'), body: text, icon: nativeImage.createFromPath(path.join(__dirname, '../../assets/icon.png')) }).show();
        } catch {}
      },
    });

    installProtocolHandler(protocol, path.join(__dirname, '..', 'renderer'));
    setupIpc();
    createMainWindow();
    createTray();
    registerShortcuts();
    startCursorTracking();
    startThemeSync();
    startQuotaLoop();
    syncBackgroundLoops();
    scheduleRoam();
    if (store.get().workMode) setWorkMode(true, { silent: true }).catch(() => {});

    screen.on('display-removed', safeBoundsOnScreen);
    screen.on('display-metrics-changed', () => safeBoundsOnScreen());
  });
}

app.on('before-quit', () => {
  isQuitting = true;
  if (store && logicalBounds) saveLogicalPosition();
  if (store?.dirty) store.save();
  clearTimeout(settingsSaveTimer);
  clearTimeout(savePositionTimer);
  clearInterval(wheelTimer);
  clearTimeout(resizeMenuTimer);
  clearInterval(quotaPollTimer);
  clearTimeout(quotaHookDebounceTimer);
  clearWorkSessions(null);
  workModeOpSeq += 1;
  stopHookServer();
  if (dragTracker) saveLogicalPosition();
  else if (inertiaTimer || chaseTimer) saveLogicalPosition();
  stopInertia();
  stopDragTimers();
  stopRoamAnimation();
  clearTimeout(roamTimer);
  clearTimeout(chaseTimer);
  clearInterval(cursorTimer);
  if (cursorTrackTimer) clearInterval(cursorTrackTimer);
  clearInterval(themePollTimer);
  clearTimeout(themeNotifyTimer);
  clearTimeout(rendererReloadTimer);
  clearTimeout(savePositionTimer);
  globalShortcut.unregisterAll();
  focusTimer?.dispose();
  lines?.dispose();
  if (tray && !tray.isDestroyed()) tray.destroy();
});

app.on('window-all-closed', (event) => {
  event.preventDefault?.();
});

process.on('uncaughtException', (error) => {
  logEvent(`Uncaught exception: ${error.stack || error.message}`);
});
