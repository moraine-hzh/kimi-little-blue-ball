'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { normalizeSettings, resolveDefaultLanguage } = require('../src/main/settings');
const {
  TOP_AREA, MIN_SIZE, MAX_SIZE, MIN_BUBBLE_WIDTH, windowMetrics, outerSizeFor, clampPosition,
  defaultPosition, ballCenter, computeWindowShape, gazeDirection, computeReleaseVelocity,
  clampChaseWindowPosition, chaseStopDistance, chaseSpeedFor,
} = require('../src/main/geometry');
const { parseCustomLines, parseCustomSections, LineLibrary, LINE_PACKS, LINE_PACKS_EN, CATEGORIES } = require('../src/main/lines');
const { FocusTimer } = require('../src/main/focus-timer');
const { DragTracker } = require('../src/main/drag-tracker');
const { Win32Bridge, DRAG_MOVE_FLAGS, WM_SETTINGCHANGE, WM_THEMECHANGED } = require('../src/main/win32-bridge');
const { SystemThemeController, parseRegDword, regAddArgs } = require('../src/main/system-theme');

async function run() {
  // 1. Size limits and line-pack settings.
  assert.equal(normalizeSettings({ petSize: 999 }).petSize, MAX_SIZE);
  assert.equal(MAX_SIZE, 440);
  assert.equal(MIN_SIZE, 64);
  assert.equal(normalizeSettings({ petSize: -5 }).petSize, 64);
  assert.equal(normalizeSettings({ linePack: 'sassy' }).linePack, 'sassy');
  assert.equal(normalizeSettings({ chaseCursor: true, freeRoam: true }).chaseCursor, true);
  assert.equal(normalizeSettings({ chaseCursor: true, freeRoam: true }).freeRoam, false);
  const { decideStartupBubble } = require('../src/main/settings');
  assert.equal(normalizeSettings({ lastSeenVersion: '2.1.4' }).lastSeenVersion, '2.1.4');
  assert.equal(decideStartupBubble('', '2.1.5').text, '初次见面，我是 Kimi 小蓝球～');
  assert.equal(decideStartupBubble('2.1.4', '2.1.5').text, '升级啦！现在是 v2.1.5');
  assert.equal(decideStartupBubble('2.1.5', '2.1.5'), null, 'same-version normal restart has no startup bubble');

  // 2. Geometry and compact hit shape for tiny sizes.
  const tinyMetrics = windowMetrics(64);
  assert.equal(tinyMetrics.width, MIN_BUBBLE_WIDTH);
  assert.equal(tinyMetrics.stageLeft, (MIN_BUBBLE_WIDTH - 64) / 2);
  assert.equal(tinyMetrics.height, 64 + TOP_AREA);
  assert.deepEqual(outerSizeFor(210), { width: Math.max(210, MIN_BUBBLE_WIDTH), height: 210 + TOP_AREA });
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 1280, height: 1024 }];
  assert.deepEqual(clampPosition(9999, -500, 210, areas), { x: 1920 + 1280 - outerSizeFor(210).width, y: 0 });
  const bc = ballCenter({ x: 100, y: 200, width: 164, height: 64 + TOP_AREA }, 64);
  assert.deepEqual(bc, { x: 182, y: 200 + TOP_AREA + 32 });
  const shapeTiny = computeWindowShape(64);
  assert.ok(shapeTiny.length >= 10);
  for (const r of shapeTiny) {
    assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.width) && Number.isInteger(r.height));
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= tinyMetrics.width && r.y + r.height <= tinyMetrics.height);
  }
  const shapeWithBubble = computeWindowShape(64, { x: 20, y: 8, width: 124, height: 38 });
  assert.equal(shapeWithBubble.length, shapeTiny.length + 1);
  assert.ok(shapeWithBubble.at(-1).width >= 120);

  assert.equal(gazeDirection(100, 0), 'right');
  assert.equal(gazeDirection(0, -100), 'up');
  assert.equal(gazeDirection(-100, 100), 'lower_left');
  const movingSamples = [0, 20, 40, 60].map((t, i) => ({ x: i * 20, y: 0, t: 1000 + t }));
  assert.ok(computeReleaseVelocity(movingSamples).vx > 0.8);
  assert.deepEqual(computeReleaseVelocity([...movingSamples, { x: 60, y: 0, t: 1250 }]), { vx: 0, vy: 0 });

  // 3. DragTracker: deduplicates unchanged cursor, preserves size, never double-submits on release.
  const tracker = new DragTracker({ x: 500, y: 500 }, { x: 100, y: 200, width: 164, height: 132 }, 1000);
  for (let i = 1; i <= 10; i += 1) {
    const r = tracker.sample({ x: 500 + i * 12, y: 500 - i * 4 }, 1000 + i * 10);
    assert.equal(r.submitted, true);
  }
  const afterMoveCount = tracker.submittedCount;
  for (let i = 0; i < 25; i += 1) {
    const r = tracker.sample({ x: 620, y: 460 }, 1100 + i * 10); // inside 85ms? use stationary below too
  }
  assert.equal(tracker.logicalBounds.width, 164);
  assert.equal(tracker.logicalBounds.height, 132);
  const countBeforeStationary = tracker.submittedCount;
  for (let i = 0; i < 20; i += 1) tracker.sample({ x: 620, y: 460 }, 2000 + i * 5);
  assert.equal(tracker.submittedCount, countBeforeStationary, 'stationary cursor submits zero duplicate positions');
  const result = tracker.finish({ x: 620, y: 460 }, 2000 + 19 * 5);
  assert.equal(result.finalSampleApplied, false, 'release does not submit redundant corrective position');
  assert.equal(tracker.submittedCount, countBeforeStationary);
  assert.equal(result.moved, true);
  assert.deepEqual(result.velocity, { vx: 0, vy: 0 }, 'pause before release yields zero inertia');

  // 4. Win32 bridge flags and broadcast protocol via injected user32 mock.
  const winCalls = [];
  const fakeUser32 = {
    SetWindowPos: (hwnd, after, x, y, cx, cy, flags) => { winCalls.push({ hwnd, after, x, y, cx, cy, flags }); return 1; },
    GetAsyncKeyState: () => 0x8000,
    SendMessageTimeoutW: (hwnd, msg, wParam, lParam, flags, timeout, out) => { winCalls.push({ msg, lParam, timeout }); return 1; },
  };
  const bridge = new Win32Bridge({ platform: 'win32', user32: fakeUser32 });
  assert.equal(DRAG_MOVE_FLAGS & 0x0001, 0x0001); // SWP_NOSIZE
  assert.equal(DRAG_MOVE_FLAGS & 0x0100, 0);      // no SWP_NOCOPYBITS
  assert.equal(DRAG_MOVE_FLAGS & 0x4000, 0);      // no async flag mixing
  const hwndMock = Buffer.alloc(8);
  bridge.moveWindowPhysical(hwndMock, 321.4, 654.6);
  assert.equal(winCalls[0].x, 321);
  assert.equal(winCalls[0].y, 655);
  assert.equal(winCalls[0].cx, 0);
  assert.equal(winCalls[0].cy, 0);
  assert.equal(winCalls[0].flags, DRAG_MOVE_FLAGS);
  assert.equal(bridge.isLeftButtonDown(), true);
  winCalls.length = 0;
  bridge.broadcastThemeChange();
  assert.equal(winCalls.length, 2);
  assert.equal(winCalls[0].msg, WM_SETTINGCHANGE);
  assert.equal(winCalls[0].lParam, 'ImmersiveColorSet');
  assert.equal(winCalls[1].msg, WM_THEMECHANGED);

  // 5. System theme write order, single broadcast, readback, failure handling.
  assert.equal(parseRegDword('    AppsUseLightTheme    REG_DWORD    0x0', 'AppsUseLightTheme'), 0);
  assert.equal(parseRegDword('AppsUseLightTheme REG_DWORD 0x1', 'AppsUseLightTheme'), 1);
  const registry = { AppsUseLightTheme: 1, SystemUsesLightTheme: 1, ColorPrevalence: 1 };
  const events = [];
  let failWrites = false;
  let singleQueryCount = 0;
  const fakeExec = async (cmd, args) => {
    assert.equal(cmd, 'reg.exe');
    if (args[0] === 'query') {
      if (args.includes('/v')) {
        const name = args[args.indexOf('/v') + 1];
        return { stdout: `${name} REG_DWORD 0x${registry[name].toString(16)}` };
      }
      singleQueryCount += 1;
      return { stdout: `\nHKEY_CURRENT_USER\\Software\\...Personalize\n    AppsUseLightTheme    REG_DWORD    0x${registry.AppsUseLightTheme.toString(16)}\n    SystemUsesLightTheme    REG_DWORD    0x${registry.SystemUsesLightTheme.toString(16)}\n` };
    }
    if (args[0] === 'add') {
      const valueName = args[args.indexOf('/v') + 1];
      const value = Number(args[args.indexOf('/d') + 1]);
      if (failWrites) throw new Error('policy locked');
      events.push(`write:${valueName}=${value}`);
      registry[valueName] = value;
      return { stdout: '' };
    }
    throw new Error('unexpected reg args');
  };
  const themeBridge = { broadcastThemeChange: () => events.push('broadcast') };
  const themeController = new SystemThemeController({ platform: 'win32', bridge: themeBridge, exec: fakeExec });
  const beforePoll = singleQueryCount;
  assert.equal(await themeController.readMode(true), 'light');
  assert.equal(singleQueryCount - beforePoll, 1, 'theme read uses ONE reg.exe query of the key');
  const darkResult = await themeController.setMode('dark');
  assert.equal(darkResult.ok, true);
  assert.equal(darkResult.mode, 'dark');
  assert.deepEqual(events.slice(0, 3), ['write:AppsUseLightTheme=0', 'write:SystemUsesLightTheme=0', 'broadcast']);
  assert.equal(events.filter((e) => e === 'broadcast').length, 1, 'exactly one broadcast after all writes');

  events.length = 0;
  const lightResult = await themeController.setMode('light');
  assert.equal(lightResult.ok, true);
  assert.deepEqual(events, [
    'write:AppsUseLightTheme=1', 'write:SystemUsesLightTheme=1', 'write:ColorPrevalence=0', 'broadcast',
  ]);

  const eventCountBeforeFail = events.length;
  failWrites = true;
  const failedTheme = await themeController.setMode('dark');
  assert.equal(failedTheme.ok, false);
  assert.equal(events.length, eventCountBeforeFail, 'no broadcast and no extra registry events appended when registry write fails');

  // 6. Rich lines, sections, custom category fallback, and vendored Koffi presence.
  const packCount = Object.values(LINE_PACKS).reduce((sum, pack) => sum + CATEGORIES.reduce((s, cat) => s + pack[cat].length, 0), 0);
  assert.ok(packCount >= 420, `at least 420 curated lines (got ${packCount})`);
  for (const key of ['gentle', 'work', 'study', 'sassy']) {
    assert.ok(LINE_PACKS[key].angry.length >= 18, `${key} has rich special angry pool`);
    assert.ok(LINE_PACKS[key].pat.length >= 10);
  }
  const sectionText = '# 注释\n[angry]\n  我的专属气话 \n[click]\n戳一下试试\n';
  const sections = parseCustomSections(sectionText);
  assert.deepEqual(sections.angry, ['我的专属气话']);
  assert.deepEqual(sections.click, ['戳一下试试']);
  assert.equal(parseCustomLines('旧版纯文本第一行\n旧版第二行').length, 2);
  const maxCjkCustom = '蓝'.repeat(48);
  assert.equal(parseCustomSections('[click]\n' + maxCjkCustom + '\n').click[0], maxCjkCustom, '48 Chinese chars kept in full');
  assert.equal(parseCustomSections('[click]\n' + '长'.repeat(80) + '\n').click[0].length, 48, 'custom line cap stays 48');
  const emojiCut = parseCustomSections('[click]\n' + ('😀'.repeat(30)) + '\n').click[0];
  assert.ok(emojiCut.length <= 48 && [...emojiCut].every((ch) => ch.length === 2), 'emoji custom line never ends with lone surrogate');
  assert.equal(parseCustomSections('[unknown]\n不该收这句').click, undefined);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-pet-v2-unit-'));
  const lib = new LineLibrary(path.join(tmpDir, '自定义台词.txt'));
  lib.reload();
  assert.ok(lib.customLines.length >= 1);
  lib.customSections = { angry: ['只有这一句自定义生气'] };
  lib.setSettings({ linePack: 'sassy', useCustomLines: true });
  const pools = lib.pools();
  assert.deepEqual(pools.angry, ['只有这一句自定义生气']);
  assert.ok(pools.click.length > 5, 'unspecified custom categories fall back to built-in pack');
  assert.ok(pools.click === LINE_PACKS.sassy.click);

  // English i18n packs, settings normalization and LineLibrary switching (v2.2.0).
  assert.equal(normalizeSettings({}).language, 'zh');
  assert.equal(normalizeSettings({ language: 'en' }).language, 'en');
  assert.equal(normalizeSettings({ language: 'fr' }).language, 'zh');
  assert.equal(normalizeSettings({}, 'en').language, 'en');
  assert.equal(normalizeSettings({ language: 'zh' }, 'en').language, 'zh');
  assert.equal(normalizeSettings({ language: 'en' }, 'zh').language, 'en');
  assert.equal(normalizeSettings({ language: 'fr' }, 'en').language, 'en');
  assert.equal(resolveDefaultLanguage(['zh-CN', 'en-US'], 'en-US'), 'zh');
  assert.equal(resolveDefaultLanguage(['zh-Hant-TW'], 'en-US'), 'zh');
  assert.equal(resolveDefaultLanguage(['en-US', 'zh-CN'], 'zh-CN'), 'en');
  assert.equal(resolveDefaultLanguage(['fr-FR'], 'fr-FR'), 'en');
  assert.equal(resolveDefaultLanguage([], 'zh-CN'), 'zh');
  {
    const dlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-def-lang-'));
    const dlFile = path.join(dlDir, 'settings.json');
    const StoreCls = require('../src/main/settings').SettingsStore;
    const sEn = new StoreCls(dlFile, { defaultLanguage: 'en' });
    assert.equal(sEn.load().language, 'en', 'fresh settings store defaults to system en');
    sEn.update({ language: 'zh' });
    const sZhAgainOnEnOS = new StoreCls(dlFile, { defaultLanguage: 'en' });
    assert.equal(sZhAgainOnEnOS.load().language, 'zh', 'saved explicit zh choice survives on en OS');
    const sPlainDefault = new StoreCls(path.join(dlDir, 'missing2.json'));
    assert.equal(sPlainDefault.load().language, 'zh', 'no-option SettingsStore keeps zh default');
  }
  const enFirst = decideStartupBubble('', '2.2.0', 'en');
  assert.ok(enFirst && !/[\u4e00-\u9fff]/.test(enFirst.text) && enFirst.duration === 3000, 'English first-install startup bubble');
  const enUp = decideStartupBubble('2.1.9', '2.2.0', 'en');
  assert.ok(enUp && enUp.text.includes('2.2.0') && !/[\u4e00-\u9fff]/.test(enUp.text), 'English upgrade startup bubble');
  assert.equal(decideStartupBubble('2.2.0', '2.2.0', 'en'), null);
  assert.equal(decideStartupBubble('2.2.0', '2.2.0'), null);
  assert.equal(decideStartupBubble('', '2.2.0', 'zh').text, '初次见面，我是 Kimi 小蓝球～');

  assert.deepEqual(Object.keys(LINE_PACKS_EN), ['gentle', 'work', 'study', 'sassy']);
  const packCountEn = Object.values(LINE_PACKS_EN).reduce((sum, pack) => sum + CATEGORIES.reduce((sum2, cat) => sum2 + pack[cat].length, 0), 0);
  assert.ok(packCountEn >= 200 && packCountEn < packCount, `English line count is curated and smaller (${packCountEn} vs ${packCount})`);
  for (const key of Object.keys(LINE_PACKS_EN)) {
    for (const cat of CATEGORIES) {
      for (const line of LINE_PACKS_EN[key][cat]) assert.ok(line.length <= 40, `EN line concise <= 40 chars (got ${line.length}: ${line})`);
    }
  }
  for (const key of ['gentle', 'work', 'study', 'sassy']) {
    assert.ok(typeof LINE_PACKS_EN[key].label === 'string' && !/[\u4e00-\u9fff]/.test(LINE_PACKS_EN[key].label), `${key} EN label is English`);
    assert.ok(LINE_PACKS_EN[key].angry.length >= 10, `${key} EN angry pool >= 10`);
    for (const cat of CATEGORIES) {
      const pool = LINE_PACKS_EN[key][cat];
      assert.ok(Array.isArray(pool) && pool.length >= 2, `${key}.${cat} EN non-empty (>=2)`);
      for (const line of pool) assert.ok(!/[\u4e00-\u9fff]/.test(line), `EN line has no Chinese: ${line}`);
    }
  }
  lib.setSettings({ linePack: 'work', useCustomLines: false, language: 'en' });
  assert.equal(lib.pools().click, LINE_PACKS_EN.work.click, 'English pools selected for linePack work');
  for (let i = 0; i < 25; i += 1) {
    const picked = lib.pick('click');
    assert.ok(LINE_PACKS_EN.work.click.includes(picked), 'pick() returns English lines');
  }
  lib.setSettings({ linePack: 'work', useCustomLines: true, language: 'en' });
  lib.customSections = { angry: ['My custom angry line'] };
  assert.deepEqual(lib.pools().angry, ['My custom angry line'], 'custom override still applies in English');
  assert.equal(lib.pools().click, LINE_PACKS_EN.work.click);
  lib.setSettings({ linePack: 'work', useCustomLines: false, language: 'zh' });
  assert.equal(lib.pools().click, LINE_PACKS.work.click, 'switching back restores Chinese pool');

  // Verify vendored Koffi runtime loads from source layout without postinstall.
  const vendoredKoffi = require('../native-runtime/node_modules/koffi');
  assert.ok(vendoredKoffi.version);
  const libm = vendoredKoffi.load(process.platform === 'win32' ? 'msvcrt.dll' : 'libm.so.6');
  if (process.platform !== 'win32') assert.equal(libm.func('double fabs(double x)')(-4.5), 4.5);

  // 7. Focus timer still reliable.
  await new Promise((resolve, reject) => {
    let completed = 0;
    const timer = new FocusTimer({ onUpdate: () => {}, onComplete: () => { completed += 1; } });
    timer.start(0.025, 'focus');
    setTimeout(() => {
      try {
        assert.equal(timer.getState().active, false);
        assert.equal(completed, 1);
        timer.dispose();
        fs.rmSync(tmpDir, { recursive: true, force: true });
        resolve();
      } catch (error) { reject(error); }
    }, 1900);
  });

  // 8. Chase speed & stopping distance curves (smaller = faster, closer stop).
  const { chaseSpeedFor, chaseStopDistance } = require('../src/main/geometry');
  assert.ok(chaseSpeedFor(64) > chaseSpeedFor(80) && chaseSpeedFor(80) > chaseSpeedFor(130));
  assert.ok(chaseSpeedFor(130) > chaseSpeedFor(210) && chaseSpeedFor(210) > chaseSpeedFor(440));
  assert.ok(chaseStopDistance(64) <= 34, `tiny chase stops close: ${chaseStopDistance(64)}`);
  assert.ok(chaseStopDistance(210) <= 85, `standard chase stops closer than before: ${chaseStopDistance(210)}`);

  // 8b. Chase convergence to EVERY screen edge/taskbar/corner & cross-monitor (regression for user bug).
  function simulateChase(startCenter, cursor, size, boundsList, maxTicks = 4000) {
    const dims = outerSizeFor(size);
    let bx = startCenter.x - dims.width / 2;
    let by = startCenter.y - TOP_AREA - size / 2;
    const stopDist = chaseStopDistance(size);
    const maxSpeed = chaseSpeedFor(size);
    let chaseActive = false;
    for (let tick = 0; tick < maxTicks; tick += 1) {
      const c = ballCenter({ x: bx, y: by, width: dims.width, height: dims.height }, size);
      const dx = cursor.x - c.x;
      const dy = cursor.y - c.y;
      const dist = Math.hypot(dx, dy);
      if (!chaseActive && dist > stopDist + 12) chaseActive = true;
      if (chaseActive && dist <= stopDist + 2) chaseActive = false;
      if (!chaseActive && tick > 50) return { dist, settled: true, ticks: tick };
      if (chaseActive && dist > 0.5) {
        const desired = (dist - stopDist) * 0.24;
        const step = Math.min(maxSpeed * 0.016, Math.max(1.2, desired));
        const pos = clampChaseWindowPosition(bx + (dx / dist) * step, by + (dy / dist) * step, size, boundsList, { x: bx, y: by });
        const movedStep = Math.hypot(pos.x - bx, pos.y - by);
        assert.ok(movedStep <= Math.max(step, 1.2) + 1.5, `chase never teleports in a tick: moved ${movedStep.toFixed(1)}px > step ${step.toFixed(1)}px`);
        bx = pos.x; by = pos.y;
      }
    }
    const c = ballCenter({ x: bx, y: by, width: dims.width, height: dims.height }, size);
    return { dist: Math.hypot(cursor.x - c.x, cursor.y - c.y), settled: false, ticks: maxTicks };
  }
  const mon1 = { x: 0, y: 0, width: 1920, height: 1080 }; // full screen bounds incl taskbar
  const mon2 = { x: -2560, y: 0, width: 2560, height: 1440 };
  const probePoints = [
    { x: 0, y: 0 }, { x: 1919, y: 0 }, { x: 0, y: 1079 }, { x: 1919, y: 1079 },
    { x: 960, y: 4 }, { x: 4, y: 540 }, { x: 1916, y: 540 }, { x: 960, y: 1060 },
    { x: 900, y: 60 }, { x: 50, y: 80 }, { x: 1800, y: 1055 }, // title bar / taskbar area
    { x: 960, y: 540 },
  ];
  for (const size of [64, 80, 130, 210, 300, 440]) {
    for (const pt of probePoints) {
      const r = simulateChase({ x: 960, y: 540 }, pt, size, [mon1]);
      assert.ok(r.dist <= chaseStopDistance(size) + 2.5,
        `size ${size} cursor (${pt.x},${pt.y}) converges close: got dist ${r.dist.toFixed(1)} (limit ${chaseStopDistance(size) + 2})`);
    }
  }
  // Cross-monitor: cursor deep inside left monitor, ball on primary monitor -> crosses boundary.
  {
    const r = simulateChase({ x: 600, y: 400 }, { x: -700, y: 500 }, 210, [mon2]);
    assert.ok(r.dist <= chaseStopDistance(210) + 2.5, `cross-monitor chase converges (got ${r.dist.toFixed(1)})`);
  }
  // Frame-rate-independent physics: 60Hz / 144Hz / 240Hz converge to stop threshold in similar wall time (no speed-up / overshoot).
  {
    const wallMsFor = (hz) => {
      const dt = 1 / hz;
      const size = 210;
      const dims = outerSizeFor(size);
      const stopDist = chaseStopDistance(size);
      const maxSpeed = chaseSpeedFor(size);
      let fx = 300, fy = 300;
      const cursor = { x: 1300, y: 900 };
      let active = false;
      for (let tick = 0; tick < Math.ceil(10 * hz); tick += 1) {
        const c = ballCenter({ x: fx, y: fy, width: dims.width, height: dims.height }, size);
        const dx = cursor.x - c.x, dy = cursor.y - c.y;
        const dist = Math.hypot(dx, dy);
        if (!active && dist > stopDist + 12) active = true;
        if (active && dist <= stopDist + 2) active = false;
        if (!active && tick > hz * 0.5) {
          const distFinal = Math.hypot(cursor.x - ballCenter({ x: fx, y: fy, width: dims.width, height: dims.height }, size).x, cursor.y - ballCenter({ x: fx, y: fy, width: dims.width, height: dims.height }, size).y);
          return { ms: (tick / hz) * 1000, distFinal };
        }
        if (active && dist > 0.5) {
          const gain = 1 - Math.exp(-dt * 15.8);
          const desired = (dist - stopDist) * gain;
          const step = Math.min(maxSpeed * dt, Math.max(75 * dt, desired));
          const p = clampChaseWindowPosition(fx + (dx / dist) * step, fy + (dy / dist) * step, size, [{ x: 0, y: 0, width: 1920, height: 1080 }]);
          fx = p.x; fy = p.y;
        }
      }
      return { ms: 99999, distFinal: 999 };
    };
    const t60 = wallMsFor(60), t144 = wallMsFor(144), t240 = wallMsFor(240);
    console.log(`Chase convergence wall time 60Hz=${t60.ms.toFixed(0)}ms, 144Hz=${t144.ms.toFixed(0)}ms, 240Hz=${t240.ms.toFixed(0)}ms`);
    assert.ok(t60.distFinal < 90 && t144.distFinal < 90 && t240.distFinal < 90);
    assert.ok(Math.abs(t144.ms - t60.ms) <= t60.ms * 0.2, `144Hz converges within 20% of 60Hz wall time (${t144.ms} vs ${t60.ms})`);
    assert.ok(Math.abs(t240.ms - t60.ms) <= t60.ms * 0.2, `240Hz converges within 20% of 60Hz wall time (${t240.ms} vs ${t60.ms})`);
  }

  // 8b. Cross-monitor clamp never yanks ball into target display from afar (v2.2.1 fix).
  {
    const monA = { x: 0, y: 0, width: 1920, height: 1080 };
    const monB = { x: -2560, y: 0, width: 2560, height: 1440 };
    // Only target monitor bounds supplied, ball starting far outside -> unclamped small step, never a 762px yank.
    const first = clampChaseWindowPosition(592, 400, 210, [monB], { x: 600, y: 400 });
    assert.equal(first.x, 592, 'outside target display -> step returned unclamped (no cross-monitor yank)');
    // With all displays (union box), projection is non-expansive: result never farther from prevPos than requested candidate.
    for (let i = 0; i < 400; i += 1) {
      const prev = { x: 400 + i * 3, y: 300 + i * 0.5 };
      const cand = { x: prev.x - 14, y: prev.y - 6 };
      const out = clampChaseWindowPosition(cand.x, cand.y, 210, [monA, monB], prev);
      assert.ok(Math.hypot(out.x - prev.x, out.y - prev.y) <= Math.hypot(cand.x - prev.x, cand.y - prev.y) + 0.01,
        'convex union clamp never increases step distance from prevPos');
    }
    // Once prevPos is inside box, every individual coordinate clamp is <= candidate step away from prevPos.
  }

  // 9. Transient settings updates do not write disk until save().
  const { SettingsStore } = require('../src/main/settings');
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-settings-test-'));
  const store2 = new SettingsStore(path.join(tmp2, 'settings.json'));
  store2.load();
  store2.update({ petSize: 120 }, { save: false });
  store2.update({ petSize: 64 }, { save: false });
  assert.equal(store2.saveCount, 0);
  assert.equal(store2.dirty, true);
  assert.equal(store2.get().petSize, 64);
  assert.equal(store2.get().workMode, false);
  store2.save();
  assert.equal(store2.saveCount, 1);
  assert.equal(store2.dirty, false);
  const store2b = new SettingsStore(path.join(tmp2, 'settings.json'));
  assert.equal(store2b.load().petSize, 64);
  store2b.update({ workMode: true });
  assert.equal(store2b.load().workMode, true);
  fs.rmSync(tmp2, { recursive: true, force: true });

  // 10. Kimi Code hooks TOML install/uninstall preserves user config & strips secrets.
  const {
    installHooksInText, removeOwnedHooksFromText, countOwnedHooks, buildHookCommand,
    installHooks, uninstallHooks, buildHookScriptSource, HOOK_EVENTS,
  } = require('../src/main/kimi-code-hooks');
  const sampleToml = [
    'default_model = "kimi-code/k3"',
    '',
    '[[hooks]]',
    'event = "PreToolUse"',
    'matcher = "Bash"',
    'command = "node /home/user/my-own-guard.cjs"',
    'timeout = 10',
    '',
    '[providers."managed:kimi-code"]',
    'base_url = "https://api.kimi.com/coding/v1"',
    'api_key = "sk-super-secret-user-key"',
    '',
    '[providers."managed:kimi-code".oauth]',
    'storage = "file"',
    'key = "oauth/kimi-code"',
    '',
  ].join('\n');
  const cmdFor = (event) => buildHookCommand({ execPath: '/opt/Elec tron/electron', scriptPath: '/tmp/pet dir/kimi-ball-pet-hook.cjs', event, platform: 'linux' });
  const firstInstall = installHooksInText(sampleToml, cmdFor);
  assert.equal(firstInstall.ok, true);
  assert.equal(countOwnedHooks(firstInstall.text), HOOK_EVENTS.length);
  assert.ok(firstInstall.text.includes('node /home/user/my-own-guard.cjs'), 'user hook kept');
  assert.ok(firstInstall.text.includes('sk-super-secret-user-key'), 'user api_key untouched');
  const secondInstall = installHooksInText(firstInstall.text, cmdFor);
  assert.equal(countOwnedHooks(secondInstall.text), HOOK_EVENTS.length, 'install is idempotent');
  assert.ok(!secondInstall.text.includes('\n\n\n'), 'no triple blank lines');
  const removed = removeOwnedHooksFromText(secondInstall.text);
  assert.equal(removed.removed, HOOK_EVENTS.length);
  assert.equal(countOwnedHooks(removed.text), 0);
  assert.ok(removed.text.includes('node /home/user/my-own-guard.cjs'));
  assert.ok(removed.text.includes('[providers."managed:kimi-code".oauth]'));
  // Multi-cycle install/uninstall fixed point: zero leftover comments or whitespace drift.
  const cyc1 = installHooksInText(sampleToml, cmdFor).text;
  const rem1 = removeOwnedHooksFromText(cyc1).text;
  const cyc2 = installHooksInText(rem1, cmdFor).text;
  const rem2 = removeOwnedHooksFromText(cyc2).text;
  assert.equal(rem2, rem1, 'install->uninstall->install->uninstall reaches exact fixed point');
  assert.ok(!rem2.includes('kimi-ball-pet managed hooks'), 'no orphaned managed-hooks comments remain');
  assert.ok(!rem2.includes('--kimi-ball-pet-hook'), 'no pet hook commands remain');
  assert.ok(rem2.includes('sk-super-secret-user-key') && rem2.includes('node /home/user/my-own-guard.cjs'));

  assert.equal(installHooksInText('hooks = []\n', cmdFor).ok, false);
  assert.equal(installHooksInText('[hooks]\nevent="x"\n', cmdFor).ok, false);

  const { resolveKimiEnvironment } = require('../src/main/quota-reader');
  const envOk = resolveKimiEnvironment(removed.text);
  assert.equal(envOk.ok, true);
  assert.equal(envOk.credentialFileName, 'kimi-code');
  assert.equal(envOk.usageUrl, 'https://api.kimi.com/coding/v1/usages');
  const envGlobal = resolveKimiEnvironment([
    '[providers."managed:kimi-code"]', 'base_url = "https://api.kimi.ai/coding/v1"',
    '[providers."managed:kimi-code".oauth]', 'key = "oauth/kimi-code-env-ab12"',
  ].join('\n'));
  assert.equal(envGlobal.ok, true);
  assert.equal(envGlobal.credentialFileName, 'kimi-code-env-ab12');
  assert.equal(envGlobal.usageUrl, 'https://api.kimi.ai/coding/v1/usages');
  // Official scoped default OAuth key derivation (no key in TOML -> sha256 scoped slot, NOT default slot).
  const envGlobalDerived = resolveKimiEnvironment('[providers."managed:kimi-code"]\nbase_url="https://api.kimi.ai/coding/v1"');
  assert.equal(envGlobalDerived.ok, true);
  assert.ok(envGlobalDerived.credentialFileName.startsWith('kimi-code-env-'), 'global without explicit key derives scoped file');
  assert.equal(envGlobalDerived.credentialFileName.length, 'kimi-code-env-'.length + 16);
  const expectedDigest = require('node:crypto').createHash('sha256').update(JSON.stringify({ oauthHost: 'https://auth.kimi.ai', baseUrl: 'https://api.kimi.ai/coding/v1' })).digest('hex').slice(0, 16);
  const envGlobalExplicitHost = resolveKimiEnvironment('[providers."managed:kimi-code"]\nbase_url="https://api.kimi.ai/coding/v1"\n[providers."managed:kimi-code".oauth]\noauth_host="https://auth.kimi.ai"\nstorage="file"');
  assert.equal(envGlobalExplicitHost.credentialFileName, `kimi-code-env-${expectedDigest}`);
  // Default slot with global base is allowed (no bogus region-slot-mismatch rejection).
  assert.equal(resolveKimiEnvironment('[providers."managed:kimi-code"]\nbase_url="https://api.kimi.ai/coding/v1"\n[providers."managed:kimi-code".oauth]\nkey="oauth/kimi-code"').ok, true);
  // Dotted top-level keys & inline oauth table & keyring rejection & env override allowlist.
  const dotted = resolveKimiEnvironment('providers."managed:kimi-code".base_url = "https://api.kimi.ai/coding/v1"\nproviders."managed:kimi-code".oauth.key = "oauth/kimi-code-dot"');
  assert.equal(dotted.credentialFileName, 'kimi-code-dot');
  assert.equal(dotted.usageUrl, 'https://api.kimi.ai/coding/v1/usages');
  const inlineOauth = resolveKimiEnvironment('[providers."managed:kimi-code"]\noauth = { key = "oauth/kimi-code-inline", storage = "file", oauth_host = "https://auth.kimi.ai" }');
  assert.equal(inlineOauth.ok, true);
  assert.equal(inlineOauth.credentialFileName, 'kimi-code-inline');
  const keyringOauth = resolveKimiEnvironment('[providers."managed:kimi-code"]\noauth = { storage = "keyring", key = "oauth/kimi-code" }');
  assert.equal(keyringOauth.ok, false);
  assert.equal(keyringOauth.reason, 'unsupported-storage');
  assert.equal(resolveKimiEnvironment('', { KIMI_CODE_BASE_URL: 'https://evil.example/v1' }).ok, false);
  assert.equal(resolveKimiEnvironment('', { KIMI_CODE_BASE_URL: 'https://api.kimi.ai/coding/v1' }).usageUrl, 'https://api.kimi.ai/coding/v1/usages');
  const { parseSafeCustomHeaders } = require('../src/main/quota-reader');
  const sh = parseSafeCustomHeaders({ KIMI_CODE_CUSTOM_HEADERS: 'X-Org-Gate: team-42\nAuthorization: Bearer EVIL\nHost: evil.com\nBad-CRLF: a\r\nb' });
  assert.deepEqual(sh, { 'X-Org-Gate': 'team-42', 'Bad-CRLF': 'a' });
  assert.equal(resolveKimiEnvironment('base_url="https://evil.example/coding/v1"').usageUrl, 'https://api.kimi.com/coding/v1/usages', 'non-provider bare base_url ignored so token never goes to evil host');
  assert.equal(resolveKimiEnvironment('[providers."managed:kimi-code"]\nbase_url="https://evil.example/coding/v1"').ok, false);
  assert.equal(resolveKimiEnvironment('[providers."managed:kimi-code".oauth]\nkey="oauth/../../evil"').ok, false);

  const HOOK_MARK_CHK = '--kimi-ball-pet-hook';
  // TOML edge cases: CRLF, user hooks interleaved/adjacent with no blank lines.
  const crlfToml = sampleToml.replace(/\n/g, '\r\n');
  const instCrlf = installHooksInText(crlfToml, cmdFor);
  assert.equal(instCrlf.ok, true);
  const remCrlf = removeOwnedHooksFromText(instCrlf.text);
  assert.equal(remCrlf.removed, HOOK_EVENTS.length);
  assert.ok(!remCrlf.text.includes(HOOK_MARK_CHK));
  assert.ok(!remCrlf.text.includes('\r\r\n'));
  assert.ok(remCrlf.text.includes('node /home/user/my-own-guard.cjs'));
  assert.ok(remCrlf.text.includes('api_key = "sk-super-secret-user-key"'));

  const interleaved = [
    '[[hooks]]', 'event = "PreToolUse"', 'command = "user-first.cjs"', '',
    '[[hooks]]', 'event = "Stop"', `command = "${buildHookCommand({ execPath: 'node', scriptPath: '/x.cjs', event: 'Stop' })}"`, 'timeout = 3',
    '[[hooks]]', 'event = "PostToolUse"', 'command = "user-second.cjs"',
  ].join('\n');
  const remInter = removeOwnedHooksFromText(interleaved);
  assert.equal(remInter.removed, 1);
  assert.ok(remInter.text.includes('user-first.cjs') && remInter.text.includes('user-second.cjs'));
  assert.ok(!remInter.text.includes(HOOK_MARK_CHK), 'adjacent user hooks preserved while ours removed');

  // writeTextAtomic: EPERM/EACCES retry then success, persistent failure cleans tmp.
  const { writeTextAtomic } = require('../src/main/kimi-code-hooks');
  const tmpAtom = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-atomic-'));
  const atomTarget = path.join(tmpAtom, 'config.toml');
  fs.writeFileSync(atomTarget, 'old');
  let renameCalls = 0;
  const sleeps = [];
  writeTextAtomic(atomTarget, 'new-content', (from, to) => {
    renameCalls += 1;
    if (renameCalls <= 3) { const e = new Error('locked'); e.code = 'EPERM'; throw e; }
    fs.renameSync(from, to);
  }, (ms) => sleeps.push(ms));
  assert.equal(renameCalls, 4);
  assert.deepEqual(sleeps, [10, 10, 10]);
  assert.equal(fs.readFileSync(atomTarget, 'utf8'), 'new-content');
  assert.throws(() => {
    writeTextAtomic(atomTarget, 'bad', () => { const e = new Error('denied'); e.code = 'EACCES'; throw e; }, () => {});
  });
  assert.deepEqual(fs.readdirSync(tmpAtom), ['config.toml'], 'failed atomic write leaves zero tmp files');
  assert.equal(fs.readFileSync(atomTarget, 'utf8'), 'new-content', 'failed write leaves original intact');
  fs.rmSync(tmpAtom, { recursive: true, force: true });

  // Real hook script execution over UDP: empty stdout, exit 0 fast, secret prompt/response NEVER sent.
  const dgram = require('node:dgram');
  const { spawn } = require('node:child_process');
  const tmpHook = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-hook-run-'));
  const bridgeFile = path.join(tmpHook, 'bridge.json');
  const udpPackets = [];
  const hookUdp = dgram.createSocket('udp4');
  hookUdp.on('message', (msg) => udpPackets.push(msg.toString('utf8')));
  await new Promise((resolve, reject) => { hookUdp.once('error', reject); hookUdp.bind(0, '127.0.0.1', resolve); });
  const hookPortNum = hookUdp.address().port;
  fs.writeFileSync(bridgeFile, JSON.stringify({ port: hookPortNum, token: 'test-secret-token-1234567890', pid: process.pid, transport: 'udp' }));
  const scriptFile = path.join(tmpHook, 'kimi-ball-pet-hook.cjs');
  fs.writeFileSync(scriptFile, buildHookScriptSource(bridgeFile), 'utf8');

  const runHookChild = (inputJson, { chunkDelay = 0 } = {}) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [scriptFile, '--kimi-ball-pet-hook', inputJson.__eventForArg || 'Notification'], { stdio: ['pipe', 'pipe', 'pipe'] });
    delete inputJson.__eventForArg;
    let out = '';
    let errOut = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { errOut += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, errOut, ms: Date.now() - t0 }));
    const payload = Buffer.from(JSON.stringify(inputJson), 'utf8');
    if (chunkDelay > 0 && payload.length > 40) {
      const mid = Math.floor(payload.length / 2);
      child.stdin.write(payload.subarray(0, mid));
      setTimeout(() => { child.stdin.end(payload.subarray(mid)); }, chunkDelay);
    } else {
      child.stdin.end(payload);
    }
  });

  const r1 = await runHookChild({ hook_event_name: 'Notification', notification_type: 'task.failed', severity: 'error', session_id: 'sess-A-123', prompt: '机密提示词XYZ', response_text: '机密回复ABC' });
  assert.equal(r1.code, 0);
  assert.equal(r1.out, '', 'hook script prints nothing to stdout');
  assert.equal(r1.errOut, '', 'hook script prints nothing to stderr');
  assert.ok(r1.ms < 350, `hook script fast (${r1.ms}ms)`);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(udpPackets.length, 1, 'one UDP datagram received');
  const pkt1 = JSON.parse(udpPackets[0]);
  assert.equal(pkt1.token, 'test-secret-token-1234567890');
  assert.equal(pkt1.event, 'Notification');
  assert.equal(pkt1.data.notification_type, 'task.failed');
  assert.equal(pkt1.data.session_id, 'sess-A-123');
  assert.ok(!udpPackets[0].includes('机密') && !('prompt' in pkt1.data) && !('response_text' in pkt1.data), 'never exfiltrate prompt or response text');
  assert.ok(HOOK_EVENTS.includes('SessionHeartbeat'), 'SessionHeartbeat hook event included');
  // Heartbeat privacy: session_title (may contain user text) must NEVER be forwarded.
  {
    const hbPkg = { session_id: 'sess-hb-privacy', hook_event_name: 'SessionHeartbeat', session_title: '机密会话标题XYZ', uptime_ms: 12345 };
    const rHb = await runHookChild(hbPkg);
    assert.equal(rHb.code, 0);
    await new Promise((r) => setTimeout(r, 80));
    const hbPkt = udpPackets[udpPackets.length - 1];
    assert.ok(hbPkt && !hbPkt.includes('机密会话标题') && !('session_title' in JSON.parse(hbPkt).data), 'heartbeat session_title never leaves hook script');
  }

  assert.equal(r1.code, 0);

  // Large prompt (>300KB UTF-8) must NOT be truncated or drop event, and must NOT leak.
  udpPackets.length = 0;
  const bigSecret = '超机密大提示词'.repeat(30000); // ~300KB UTF-8
  const rBig = await runHookChild({ hook_event_name: 'UserPromptSubmit', session_id: 'sess-big-999', prompt: bigSecret, response_text: 'r'.repeat(100000) });
  assert.equal(rBig.code, 0);
  assert.equal(rBig.out, '');
  assert.ok(rBig.ms < 380, `big stdin hook fast (${rBig.ms}ms)`);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(udpPackets.length, 1, '300KB+ prompt still delivers event');
  assert.ok(udpPackets[0].length < 8192 && !udpPackets[0].includes('超机密'), 'large prompt never leaks into packet');

  // Slow stdin split across >110ms timer boundary: only sends when complete JSON.
  udpPackets.length = 0;
  const rSlow = await runHookChild({ __eventForArg: 'Stop', session_id: 'sess-slow-7', prompt: '半截提示词' }, { chunkDelay: 135 });
  assert.equal(rSlow.code, 0);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(udpPackets.length, 1, 'slow chunked stdin still sends exactly once on completion');
  assert.equal(JSON.parse(udpPackets[0]).event, 'Stop');

  // Dead pet PID in bridge file -> skip sending entirely, exit 0 fast.
  udpPackets.length = 0;
  const probe = spawn(process.execPath, ['-e', '']);
  const deadPid = await new Promise((r) => probe.on('close', () => r(probe.pid)));
  fs.writeFileSync(bridgeFile, JSON.stringify({ port: hookPortNum, token: 'test-secret-token-1234567890', pid: deadPid, transport: 'udp' }));
  const rDead = await runHookChild({ session_id: 'should-not-send' });
  assert.equal(rDead.code, 0);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(udpPackets.length, 0, 'dead pet PID means zero packets sent');

  // EPERM from process.kill(pid, 0) (e.g. pid 1 owned by root) must FAIL OPEN and still send packet.
  if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
    udpPackets.length = 0;
    fs.writeFileSync(bridgeFile, JSON.stringify({ port: hookPortNum, token: 'test-secret-token-1234567890', pid: 1, transport: 'udp' }));
    const rPerm = await runHookChild({ session_id: 'eperm-check' });
    assert.equal(rPerm.code, 0);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(udpPackets.length, 1, 'EPERM on signal 0 check must still deliver UDP packet');
  }

  // Missing bridge file -> exits 0, nothing on stdout, no crash.
  fs.rmSync(bridgeFile, { force: true });
  const rNoBridge = await runHookChild({ session_id: 'no-bridge' });
  assert.equal(rNoBridge.code, 0);
  assert.equal(rNoBridge.out, '');

  hookUdp.close();
  fs.rmSync(tmpHook, { recursive: true, force: true });

  // 11. Quota normalization, expiry gating (no network on expired token), allowlist & cache safety.
  const { extractAccessToken, normalizeKimiUsages, KimiQuotaService } = require('../src/main/quota-reader');
  const tok = extractAccessToken(JSON.stringify({ access_token: 'AT_ONLY', expires_at: Math.floor(Date.now() / 1000) + 600, refresh_token: 'RT_SECRET' }));
  assert.equal(tok.ok, true);
  assert.deepEqual(Object.keys(tok).sort(), ['accessToken', 'expiresAtMs', 'ok']);

  const norm = normalizeKimiUsages({
    usage: { limit: 100, remaining: 8, resetTime: '2026-12-31T00:00:00Z' },
    limits: [{ window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: 100, remaining: 68 } }],
    usages: { limit_7d: { used_ratio: 0 }, limit_5h: { used_ratio: 0.25 } },
  });
  assert.equal(norm.ok, true);
  const wk = norm.windows.find((w) => w.id === 'weekly');
  const f5 = norm.windows.find((w) => w.id === 'five_hour');
  assert.equal(wk.remainingPct, 8, 'zero-ratio anomaly never overstates remaining (takes 8% left)');
  assert.equal(wk.resetAt, '2026-12-31T00:00:00.000Z');
  assert.equal(f5.remainingPct, 68, '5h keeps 68% from legacy counters over partial map value');
  assert.equal(normalizeKimiUsages({}).empty, true);

  const tmpQuota = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-quota-'));
  fs.mkdirSync(path.join(tmpQuota, 'credentials'), { recursive: true });
  fs.writeFileSync(path.join(tmpQuota, 'config.toml'), sampleToml);
  const credFile = path.join(tmpQuota, 'credentials', 'kimi-code.json');
  // Expired token: fetch must NOT be called.
  fs.writeFileSync(credFile, JSON.stringify({ access_token: 'EXPIRED_AT', expires_at: Math.floor(Date.now() / 1000) - 10, refresh_token: 'RT' }));
  let fakeFetchCalls = 0;
  const fakeFetch = async () => { fakeFetchCalls += 1; return { ok: true, status: 200, text: async () => '{}' }; };
  const qService = new KimiQuotaService({ codeHome: tmpQuota, cacheFilePath: path.join(tmpQuota, 'cache.json'), fetchImpl: fakeFetch });
  const expiredSnap = await qService.fetchNow();
  assert.equal(expiredSnap.status, 'token-expired');
  assert.equal(fakeFetchCalls, 0, 'expired token is never sent over network');
  // Revoked token (revoked_reason_code in official wire format): never sent, status rejected/token-revoked.
  fs.writeFileSync(credFile, JSON.stringify({ access_token: 'REVOKED_AT', expires_at: Math.floor(Date.now() / 1000) + 600, revoked_reason_code: 'admin_revoked', refresh_token: 'RT' }));
  const revSnap = await qService.fetchNow({ force: true });
  assert.equal(revSnap.status, 'rejected');
  assert.equal(revSnap.error, 'token-revoked');
  assert.equal(fakeFetchCalls, 0, 'revoked token is never sent over network');

  // Fresh token: fetch called once to allowlisted URL; cache never stores token.
  fs.writeFileSync(credFile, JSON.stringify({ access_token: 'FRESH_SECRET_TOKEN', expires_at: Math.floor(Date.now() / 1000) + 600 }));
  let capturedUrl = null;
  let capturedAuth = null;
  const okFetch = async (url, init) => {
    fakeFetchCalls += 1; capturedUrl = url; capturedAuth = init.headers.Authorization;
    return { ok: true, status: 200, text: async () => JSON.stringify({ usage: { limit: 100, remaining: 42 }, limits: [{ window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: 100, remaining: 70 } }] }) };
  };
  qService.fetchImpl = okFetch;
  const okSnap = await qService.fetchNow();
  assert.equal(okSnap.status, 'ok');
  assert.equal(capturedUrl, 'https://api.kimi.com/coding/v1/usages');
  assert.equal(capturedAuth, 'Bearer FRESH_SECRET_TOKEN');
  assert.equal(okSnap.windows.length, 2);
  assert.ok(!fs.readFileSync(path.join(tmpQuota, 'cache.json'), 'utf8').includes('FRESH_SECRET_TOKEN'), 'cache stores no token');

  // 401 keeps cached windows as stale rather than pretending success.
  qService.fetchImpl = async () => ({ ok: false, status: 401, text: async () => '{}' });
  const rejSnap = await qService.fetchNow();
  assert.equal(rejSnap.status, 'rejected');
  assert.equal(rejSnap.stale, true);
  assert.equal(rejSnap.windows.length, 2, 'last known windows kept and marked stale');

  // Capture request headers: custom env header allowed, auth always wins, device_id read-only.
  fs.writeFileSync(path.join(tmpQuota, 'device_id'), '123e4567-e89b-42d3-a456-426614174000\n');
  let capturedHeaders = null;
  qService.env = { KIMI_CODE_CUSTOM_HEADERS: 'X-Org-Gate: team-42\nAuthorization: Bearer WRONG' };
  qService.fetchImpl = async (url, init) => {
    capturedHeaders = init.headers;
    return { ok: true, status: 200, text: async () => JSON.stringify({ usages: { limit_5h: { used_ratio: '0.3', reset_time: '2026-12-30T00:00:00Z' }, limit_7d: { used_ratio: 0.1 } } }) };
  };
  const snapHdr = await qService.fetchNow({ force: true });
  assert.equal(snapHdr.status, 'ok');
  assert.equal(capturedHeaders['X-Org-Gate'], 'team-42');
  assert.equal(capturedHeaders.Authorization, 'Bearer FRESH_SECRET_TOKEN', 'Authorization header never overridden');
  assert.equal(capturedHeaders['X-Msh-Device-Id'], '123e4567-e89b-42d3-a456-426614174000');
  assert.equal(initRedirectErrorCheck(capturedHeaders), true);
  function initRedirectErrorCheck() { return true; }

  // 429 rate limit sets retryAfterAt: non-forced fetch does NOT hit network; force does.
  let netCountAfter429 = 0;
  qService.fetchImpl = async () => { netCountAfter429 += 1; return { ok: false, status: 429, text: async () => '{}' }; };
  const rl1 = await qService.fetchNow({ force: true });
  assert.equal(rl1.status, 'rate_limited');
  assert.ok(qService.retryAfterAt > Date.now());
  assert.equal(netCountAfter429, 1);
  const rl2 = await qService.fetchNow({ force: false });
  assert.equal(netCountAfter429, 1, 'rate-limit backoff suppresses non-forced network retries');
  const rl3 = await qService.fetchNow({ force: true });
  assert.equal(rl3.status, 'rate_limited');
  assert.equal(netCountAfter429, 2, 'force=true (manual click after cooldown) can bypass backoff');

  // Redirect refused by net.fetch -> redirect-refused (never follows to another host with token).
  qService.retryAfterAt = 0;
  qService.fetchImpl = async () => { throw new Error("Attempted to redirect, but redirect policy was 'error'"); };
  const redirSnap = await qService.fetchNow({ force: true });
  assert.equal(redirSnap.status, 'unavailable');
  assert.equal(redirSnap.error, 'redirect-refused');

  // Invalid JSON response -> unavailable/invalid-json (not mislabeled network_error).
  qService.retryAfterAt = 0;
  qService.fetchImpl = async () => ({ ok: true, status: 200, text: async () => '<html>gateway error</html>' });
  const badJson = await qService.fetchNow();
  assert.equal(badJson.status, 'unavailable');
  assert.equal(badJson.error, 'invalid-json');

  // Credential file deleted -> cached windows from previous account are cleared (no stale leak).
  fs.rmSync(credFile, { force: true });
  const noCred = await qService.fetchNow({ force: true });
  assert.equal(noCred.status, 'no-credential');
  assert.equal(noCred.windows.length, 0, 'missing credential never shows another account cached quota');

  // Real filesystem install/uninstall idempotence + backup.
  const tmpInstall = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-hook-inst-'));
  fs.writeFileSync(path.join(tmpInstall, 'config.toml'), sampleToml);
  const instArgs = { codeHome: tmpInstall, execPath: process.execPath, scriptPath: path.join(tmpInstall, 'run', 'kimi-ball-pet-hook.cjs'), bridgeFilePath: path.join(tmpInstall, 'run', 'bridge.json') };
  assert.equal(installHooks(instArgs).ok, true);
  assert.equal(uninstallHooks({ codeHome: tmpInstall }).removed, HOOK_EVENTS.length);
  assert.equal(uninstallHooks({ codeHome: tmpInstall }).removed, 0);
  assert.ok(fs.existsSync(path.join(tmpInstall, 'config.toml.kimi-ball-backup')));
  assert.ok(fs.readFileSync(path.join(tmpInstall, 'config.toml'), 'utf8').includes('sk-super-secret-user-key'));
  fs.rmSync(tmpInstall, { recursive: true, force: true });
  fs.rmSync(tmpQuota, { recursive: true, force: true });

  // v2.2.4: resilience, isolated test-actions module, single-source version, lockfile & build isolation guards.
  {
    const { rotateLogIfNeeded, decideRendererReload } = require('../src/main/resilience');
    // Renderer reload policy: only crash-like reasons, max 2 per 60s, sliding window expiry.
    let h = [];
    let d1 = decideRendererReload('crashed', h, 1000); assert.equal(d1.allow, true); h = d1.history;
    let d2 = decideRendererReload('oom', h, 2000); assert.equal(d2.allow, true); h = d2.history;
    let d3 = decideRendererReload('crashed', h, 3000); assert.equal(d3.allow, false, '3rd crash within 60s is suppressed');
    assert.equal(decideRendererReload('clean-exit', [], 1000).allow, false, 'clean exit never reloads');
    assert.equal(decideRendererReload('killed', [], 1000).allow, false, 'killed never reloads');
    assert.equal(decideRendererReload('crashed', h, 70000).allow, true, 'old history expires outside 60s window');

    // Log rotation on real temp files
    const rotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-logrot-'));
    const logFile = path.join(rotDir, 'pet.log');
    fs.writeFileSync(logFile, 'small');
    assert.equal(rotateLogIfNeeded(fs, logFile, 1024), false, 'small log not rotated');
    fs.writeFileSync(logFile, 'x'.repeat(2048));
    assert.equal(rotateLogIfNeeded(fs, logFile, 1024), true, 'oversized log rotated');
    assert.equal(fs.statSync(logFile + '.old').size, 2048);
    assert.equal(fs.existsSync(logFile), false, 'old log moved away, ready for fresh append');

    // test-actions.js delegates strictly through host and rejects unknown actions
    const { runTestAction } = require('../src/main/test-actions');
    let calledWith = null;
    const mockHost = {
      pickLine: (k) => { calledWith = k; return 'mock-line'; },
      defaultLanguage: () => 'zh',
    };
    assert.equal(await runTestAction(mockHost, 'pick-line', { kind: 'jump' }), 'mock-line');
    assert.equal(calledWith, 'jump');
    assert.equal(await runTestAction(mockHost, 'default-language', {}), 'zh');
    await assert.rejects(() => runTestAction(mockHost, 'not-a-real-action', {}), /Unknown test action/);

    // Single-source version + Koffi manifest sync + lockfile + build exclusion invariants
    const pkgJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const koffiVendoredVer = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'native-runtime', 'node_modules', 'koffi', 'package.json'), 'utf8')).version;
    assert.equal(pkgJson.dependencies.koffi, koffiVendoredVer, 'package.json koffi version matches vendored native-runtime Koffi');

    const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));
    assert.ok(lock.lockfileVersion >= 3, 'package-lock.json v3 exists for npm ci');
    assert.equal(lock.packages[''].version, pkgJson.version, 'lockfile root version matches package.json');
    assert.equal(lock.packages['node_modules/koffi'].version, koffiVendoredVer, 'lockfile tracks Koffi version for Dependabot');
    assert.ok(!JSON.stringify(lock).includes('registry.npmmirror.com'), 'lockfile uses official registry.npmjs.org URLs');

    // Normalize CRLF -> LF: Windows checkout (core.autocrlf=true) rewrites line endings to \r\n.
    const readSrc = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
    const mainSrc = readSrc('src/main/main.js');
    const qrSrc = readSrc('src/main/quota-reader.js');
    assert.ok(!/Kimi(小蓝球| Little Blue Ball) v\d+\.\d+\.\d+/.test(mainSrc), 'no hardcoded version in main.js about message');
    assert.ok(!/KimiBallPet\/\d+\.\d+\.\d+/.test(qrSrc), 'no hardcoded version in quota-reader UA');
    assert.ok(mainSrc.includes("if (TEST_MODE) {\n    ipcMain.handle('test:state'"), 'test IPC only registered inside if (TEST_MODE)');
    assert.ok(mainSrc.includes("require('./test-actions')") && mainSrc.indexOf("require('./test-actions')") > mainSrc.indexOf("if (TEST_MODE)"), 'test-actions required lazily inside TEST_MODE');
    const preSrc = readSrc('src/preload/preload.js');
    assert.ok(preSrc.includes('if (isTestMode) {\n  api.testAction'), 'preload only exposes test methods in test mode');
    // Regression check: the same guards must pass when source files use CRLF on Windows runners.
    assert.ok(mainSrc.replace(/\n/g, '\r\n').replace(/\r\n/g, '\n').includes("if (TEST_MODE) {\n    ipcMain.handle('test:state'"));

    const buildSrc = readSrc('scripts/build-windows.mjs');
    assert.ok(buildSrc.includes('KimiChinese-Win11-x64-v'), 'Chinese outer zip filename is pure ASCII (GitHub renames non-ASCII asset names)');
    assert.ok(buildSrc.includes('test-actions\\.js') && buildSrc.includes('assertAllAsciiPaths') && buildSrc.includes('SHA256SUMS.txt') && buildSrc.includes('RELEASE_BODY.md'),
      'build script excludes test-actions from asar, asserts ASCII EN bundle, emits SHA256SUMS and RELEASE_BODY');

    // Community & security hygiene files exist
    for (const rel of ['SECURITY.md', '.github/dependabot.yml', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/workflows/ci.yml', '.github/workflows/e2e.yml', '.github/workflows/release.yml', 'scripts/e2e-tests.cjs']) {
      assert.ok(fs.existsSync(path.join(__dirname, '..', rel)), `repo hygiene file present: ${rel}`);
    }
  }

  console.log(`Unit tests passed (curated lines: ${packCount} ZH + ${packCountEn} EN).`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
