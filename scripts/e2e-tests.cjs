'use strict';

// End-to-end Electron GUI tests (Linux X11 / Xvfb). CI runs this via `xvfb-run` on ubuntu-latest.
// Local Linux run: xvfb-run -a -s "-screen 0 1600x1000x24 -ac" npm run test:e2e
// Uses playwright-core with the project's own electron binary — no browser download needed.

if (process.platform !== 'linux') {
  throw new Error('e2e-tests.cjs uses X11/XTest helpers and must run under Linux/Xvfb (CI runs it on ubuntu-latest).');
}

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { _electron: electron } = require('playwright-core');

const APP_DIR = process.env.PET_APP_DIR || path.resolve(__dirname, '..');
const ELECTRON_EXE = process.env.ELECTRON_EXE || require('electron');
const PKG_VERSION = require('../package.json').version;
const { LINE_PACKS, LINE_PACKS_EN, CATEGORIES, parseCustomSections } = require('../src/main/lines');
const { HOOK_EVENTS } = require('../src/main/kimi-code-hooks');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(promise, ms, label) {
  let timer = null;
  return Promise.race([
    promise.finally(() => { if (timer) clearTimeout(timer); }),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout ${ms}ms: ${label}`)), ms);
    }),
  ]);
}

async function closeElectronSafe(app) {
  if (!app) return;
  try {
    await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  } catch {}
  try {
    const proc = app.process();
    if (proc && proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
  } catch {}
}

function xtestRightClick(x, y) {
  const py = `
from Xlib import display, X
from Xlib.ext import xtest
d = display.Display()
xtest.fake_input(d, X.MotionNotify, x=int(${x}), y=int(${y}))
d.sync()
xtest.fake_input(d, X.ButtonPress, 3)
xtest.fake_input(d, X.ButtonRelease, 3)
d.sync()
`;
  execFileSync('python3', ['-c', py], { stdio: 'pipe' });
}

function xtestMove(x, y) {
  execFileSync('python3', ['-c', `
from Xlib import display, X
from Xlib.ext import xtest
d = display.Display()
xtest.fake_input(d, X.MotionNotify, x=${Math.round(x)}, y=${Math.round(y)})
d.sync()
`], { stdio: 'pipe' });
}

function xtestEscape() {
  execFileSync('python3', ['-c', `
from Xlib import display, X
from Xlib.ext import xtest
d = display.Display()
kc = d.keysym_to_keycode(0xff1b)
xtest.fake_input(d, X.KeyPress, kc)
xtest.fake_input(d, X.KeyRelease, kc)
d.sync()
`], { stdio: 'pipe' });
}

function runHookProc(scriptPath, event, payloadObj) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const child = spawn(ELECTRON_EXE, [scriptPath, '--kimi-ball-pet-hook', event], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err, ms: Date.now() - t0 }));
    child.stdin.end(Buffer.from(JSON.stringify(payloadObj), 'utf8'));
  });
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-e2e-'));
  const userData = path.join(tmpRoot, 'user-data');
  const codeHome = path.join(tmpRoot, 'code-home');
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(codeHome, { recursive: true });
  fs.writeFileSync(path.join(codeHome, 'config.toml'), '# user original config\nmodel = "kimi-test-sentinel"\n[custom_section]\nfoo = 1\n', 'utf8');

  const app = await electron.launch({
    executablePath: ELECTRON_EXE,
    args: [APP_DIR, '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    timeout: 30000,
    env: {
      ...process.env,
      KIMI_PET_TEST: '1',
      KIMI_PET_DEFAULT_LANG: 'zh',
      KIMI_PET_USER_DATA: userData,
      KIMI_CODE_HOME: codeHome,
    },
  });

  const page = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  const consoleErrors = [];
  const externalRequests = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith('kimi-pet:') && !u.startsWith('data:') && !u.startsWith('devtools:')) externalRequests.push(u); });

  const state = () => withTimeout(page.evaluate(() => window.kimiPet.testState()), 15000, 'testState');
  const action = (a, p = {}) => withTimeout(page.evaluate(([a, p]) => window.kimiPet.testAction(a, p), [a, p]), 15000, `testAction ${a}`);
  const snap = () => withTimeout(page.evaluate(() => window.__kimiPetTest.snapshot()), 15000, 'snapshot');
  const centerOf = (s) => ({ x: s.bounds.x + s.bounds.width / 2, y: s.bounds.y + 68 + s.settings.petSize / 2 });
  const waitFor = async (fn, timeout = 4000, label = 'condition') => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await fn()) return;
      await sleep(80);
    }
    throw new Error(`Timeout waiting for ${label}`);
  };

  try {
    await waitFor(async () => (await state()).rendererReady && (await snap()).ready, 12000, 'renderer + Rive ready');

    // 1. Default zh under env default, startup bubble, menu presets no radio, wheel title exact.
    {
      const s0 = await state();
      assert.equal(s0.settings.language, 'zh');
      assert.equal(await action('default-language'), 'zh');
      assert.equal(s0.settings.lastSeenVersion, PKG_VERSION);
      assert.equal((await snap()).lastBubble, '初次见面，我是 Kimi 小蓝球～');
      assert.equal(await page.evaluate(() => typeof window.kimiPet.testAction), 'function', 'test bridge exposed in test mode');
      await page.keyboard.press('Escape');

      const tpl = await action('menu-template');
      const sizeMenu = tpl.find((i) => i.label && i.label.startsWith('大小（滚轮'));
      const presets = sizeMenu.submenu.slice(0, 5);
      assert.deepEqual(presets.map((p) => p.label), ['迷你（80）', '小巧（130）', '标准（210）', '大号（300）', '超大（420）']);
      assert.ok(presets.every((p) => p.type === 'normal' && p.checked === null));
      await action('click-menu-item', { label: '迷你（80）' });
      assert.equal((await state()).settings.petSize, 80);
      await action('click-menu-item', { label: '标准（210）' });
      assert.equal((await state()).settings.petSize, 210);
      console.log(`PASS 1: startup zh greeting, version ${PKG_VERSION}, presets without radio dots`);
    }

    // 2. Chase corner convergence.
    {
      await action('click-menu-item', { label: '追着光标玩', checked: true });
      await action('set-position', { x: 1100, y: 600 });
      await action('set-cursor', { x: 8, y: 6 });
      await action('reset-interaction-flags');
      await sleep(3200);
      const s = await state();
      const c = centerOf(s);
      const dist = Math.hypot(c.x - 8, c.y - 6);
      assert.ok(dist < 120, `chase converges near top-left cursor (got ${dist.toFixed(1)})`);
      await action('set-cursor', { x: null });
      await action('reset-interaction-flags');
      await action('click-menu-item', { label: '追着光标玩', checked: false });
      console.log(`PASS 2: chase corner convergence (dist=${dist.toFixed(1)})`);
    }

    // 3. Kimi Code hooks: real UDP + real child script + config safety + prompt non-leak.
    {
      const wm = await action('work-mode', { enabled: true, silent: true });
      assert.equal(wm.ok, true, 'work mode enabled cleanly');
      assert.equal((await state()).hooksCountInConfig, HOOK_EVENTS.length);
      const secret = await action('bridge-secret-for-test');
      const secretPrompt = '秘密提示词绝不外传_XYZ987';
      const r1 = await runHookProc(secret.scriptPath, 'UserPromptSubmit', { session_id: 'e2e-s1', hook_event_name: 'UserPromptSubmit', prompt: secretPrompt });
      assert.equal(r1.code, 0);
      assert.equal(r1.out, '');
      assert.equal(r1.err, '');
      assert.ok(r1.ms < 1500, `hook child fast (${r1.ms}ms)`);
      await waitFor(async () => (await state()).kimiLastHookAt > 0, 3000, 'hook received');
      assert.ok(!JSON.stringify(await state()).includes(secretPrompt), 'prompt secret never in state');
      const logPath = path.join(userData, 'pet.log');
      if (fs.existsSync(logPath)) assert.ok(!fs.readFileSync(logPath, 'utf8').includes(secretPrompt), 'prompt secret never in pet.log');
      assert.ok(fs.readFileSync(path.join(codeHome, 'config.toml'), 'utf8').includes('kimi-test-sentinel'), 'user config preserved');

      await action('work-mode', { enabled: false, silent: true });
      await sleep(300);
      assert.equal((await state()).hooksCountInConfig, 0, 'hooks removed on disable');
      assert.ok(fs.readFileSync(path.join(codeHome, 'config.toml'), 'utf8').includes('kimi-test-sentinel'), 'user config intact after uninstall');
      console.log(`PASS 3: Kimi Code real UDP hook (${r1.ms}ms), no stdout/stderr, prompt non-leak, clean install/uninstall`);
    }

    // 4. Bubble corridor mask in dark and light.
    {
      for (const mode of ['dark', 'light']) {
        await action('click-theme-direct', { mode });
        await sleep(300);
        await page.keyboard.press('Escape');
        await action('click-menu-item', { label: '跳一下' });
        await page.waitForFunction(() => window.__kimiPetTest.snapshot().bubbleVisible === true, null, { timeout: 3000 });
        await sleep(600);
        const bubbleRect = await page.evaluate(() => {
          const b = document.querySelector('.bubble').getBoundingClientRect();
          return { x: b.x, y: b.y, width: b.width, height: b.height, bottom: b.bottom };
        });
        const corr = await app.evaluate(async ({ BrowserWindow }, bRect) => {
          const img = await BrowserWindow.getAllWindows()[0].capturePage();
          const size = img.getSize();
          const sFactor = Math.sqrt((img.getBitmap().length / 4) / (size.width * size.height));
          const wT = Math.round(size.width * sFactor), hT = Math.round(size.height * sFactor);
          const bmp = img.resize({ width: wT, height: hT }).getBitmap();
          const alphaAt = (px, py) => (px >= 0 && px < wT && py >= 0 && py < hT) ? (bmp[py * wT * 4 + px * 4 + 3] ?? 0) : 0;
          let corridorNonZero = 0;
          for (let py = Math.round(bRect.bottom + 6); py <= Math.round(Math.min(88, bRect.bottom + 30)); py += 1) {
            for (let px = Math.max(0, Math.floor(bRect.x - 6)); px <= Math.min(wT - 1, Math.ceil(bRect.x + bRect.width + 6)); px += 1) {
              if (alphaAt(px, py) > 6) corridorNonZero += 1;
            }
          }
          return { corridorNonZero };
        }, bubbleRect);
        assert.equal(corr.corridorNonZero, 0, `${mode} bubble corridor zero haze`);
        await page.keyboard.press('Escape');
      }
      await action('click-theme-direct', { mode: 'light' });
      console.log('PASS 4: bubble corridor mask clean in dark & light');
    }

    // 5. Full language switch zh -> en -> zh.
    {
      const hasCJK = (str) => /[\u4e00-\u9fff]/.test(String(str || ''));
      await action('click-menu-item', { label: '语言 Language: 中文 → English' });
      assert.equal((await state()).settings.language, 'en');
      await sleep(300);
      const enSt = await state();
      assert.ok(enSt.topLabels.includes(`Size (wheel 64–440): ${enSt.settings.petSize}`));
      assert.ok(enSt.topLabels.includes('语言 Language: English → 中文'));
      await action('click-menu-item', { label: 'Pat head' });
      await waitFor(async () => (await snap()).bubbleVisible && !hasCJK((await snap()).lastBubble), 2000, 'English pat bubble');

      for (const kind of ['click', 'jump', 'angry', 'workStart', 'workDone', 'workAlert', 'themeLight', 'themeDark']) {
        for (let i = 0; i < 4; i += 1) assert.ok(!hasCJK(await action('pick-line', { kind })), `EN ${kind} line`);
      }
      await action('click-menu-item', { label: 'Sassy' });
      assert.equal((await state()).settings.linePack, 'sassy');
      await action('click-menu-item', { label: 'Gentle' });

      const about = await action('about-preview');
      assert.ok(about.message.includes(PKG_VERSION) && about.detail.includes('not endorsed by') && about.detail.includes('MIT'), 'English about version + non-official + MIT');
      assert.deepEqual(about.buttons, ['Got it']);

      const qOk = await action('quota-bubble-preview', { snap: { status: 'ok', updatedAt: Date.now(), windows: [{ id: 'five_hour', label: '5h', remainingPct: 62 }, { id: 'weekly', label: '周', remainingPct: 41 }] } });
      assert.ok(qOk.includes('5h 62%') && qOk.includes('7d 41%') && qOk.includes('updated') && !hasCJK(qOk), `EN quota bubble: ${qOk}`);

      await action('click-menu-item', { label: 'Focus for 25 minutes' });
      await sleep(300);
      assert.equal(await page.evaluate(() => document.getElementById('focus-label').textContent), 'Focusing');
      await action('click-menu-item', { label: 'Cancel timer' });

      const wmEn = await action('work-mode', { enabled: true, silent: false });
      assert.equal(wmEn.ok, true);
      await action('simulate-kimi-hook', { event: 'UserPromptSubmit', data: { session_id: 'lang-sess' } });
      await sleep(150);
      await action('reset-work-bubble-cooldown');
      await action('simulate-kimi-hook', { event: 'PermissionRequest', data: { session_id: 'lang-sess', tool_name: 'Bash' } });
      await waitFor(async () => (await snap()).lastBubble === 'Kimi Code needs your OK on a permission (Bash)', 3000, 'EN permission bubble');
      await action('work-mode', { enabled: false, silent: true });
      await sleep(200);

      await action('click-menu-item', { label: '语言 Language: English → 中文' });
      assert.equal((await state()).settings.language, 'zh');
      assert.equal(JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')).language, 'zh');
      console.log('PASS 5: full zh <-> en UI switch, packs, about, quota, focus, hook alerts, persistence');
    }

    // 6. Exhaustive bubble fit + real 48-char custom file flow.
    {
      const staticSamples = [
        'Switched to English!',
        'Click-through is on. Press Ctrl+Shift+K to bring me back',
        'Kimi Code needs your OK on a permission (Bash)',
        'Hooks untouched; quota chip still on.',
        'Custom URL — token kept local for safety.',
        'Quota timed out — check network/proxy.',
      ];
      const customRaw = [
        '蓝'.repeat(48),
        '自定义气泡测试，满长四十八字检查中文标点与换行边界表现到底会怎样呢，绝不能截断省略号呀'.slice(0, 48),
        'a'.repeat(48),
        'Supercalifragilisticexpialidocious-Test-Line-48chars-OK!',
        '😀'.repeat(30),
        ('🎈Kimi小蓝球😀测试🎉台词气泡边界检查✨文字').repeat(2),
      ];
      const customCleaned = Object.values(parseCustomSections('[click]\n' + customRaw.join('\n')).click);
      const zhLines = [...new Set(Object.values(LINE_PACKS).flatMap((p) => CATEGORIES.flatMap((c) => p[c] || [])))];
      const enLines = [...new Set(Object.values(LINE_PACKS_EN).flatMap((p) => CATEGORIES.flatMap((c) => p[c] || [])))];
      const allTexts = [...zhLines, ...enLines, ...staticSamples, ...customCleaned];
      for (const preset of [{ label: '迷你（80）', size: 80 }, { label: '标准（210）', size: 210 }, { label: '超大（420）', size: 420 }]) {
        await action('click-menu-item', { label: preset.label });
        await sleep(300);
        const res = await page.evaluate((texts) => window.__kimiPetTest.measureBubbles(texts), allTexts);
        const bad = res.filter((r) => r.rendered !== r.expected || r.overflowY || r.overflowX || r.top < -0.5 || r.bottom > r.topArea - 3 || r.width > r.windowW + 1);
        assert.equal(bad.length, 0, `all ${allTexts.length} strings fit at size ${preset.size}`);
        const shortR = res[allTexts.indexOf('Switched to English!')];
        assert.ok(shortR.textHeight <= 19, `'Switched to English!' single line at ${preset.size}`);
      }
      await action('click-menu-item', { label: '标准（210）' });
      await sleep(300);

      const customLine48 = '蓝'.repeat(48);
      fs.writeFileSync(path.join(userData, '自定义台词.txt'), '# custom\n[click]\n' + customLine48 + '\n', 'utf8');
      await action('click-menu-item', { label: '启用自定义台词', checked: true });
      await action('click-menu-item', { label: '重新加载台词文件' });
      await sleep(300);
      assert.equal(await action('pick-line', { kind: 'click' }), customLine48);
      await action('set-position', { x: 700, y: 430 });
      await page.keyboard.press('Escape');
      await action('force-bubble-text', { text: customLine48, duration: 5000 });
      await page.waitForFunction(() => window.__kimiPetTest.snapshot().bubbleVisible === true, null, { timeout: 2000 });
      await sleep(450);
      const cdom = await page.evaluate(() => {
        const bt = document.getElementById('bubble-text');
        const b = document.querySelector('.bubble').getBoundingClientRect();
        return { text: bt.textContent, overflowY: bt.scrollHeight > bt.clientHeight + 1, top: b.top, bottom: b.bottom };
      });
      assert.equal(cdom.text, customLine48);
      assert.equal(cdom.overflowY, false);
      assert.ok(cdom.top >= 0 && cdom.bottom <= 65);
      await page.keyboard.press('Escape');
      await action('click-menu-item', { label: '启用自定义台词', checked: false });
      console.log(`PASS 6: ${allTexts.length} strings fit unclipped at 3 sizes + real 48-char custom bubble flow`);
    }

    // 7. Chase menu teleport regression.
    {
      await action('reset-interaction-flags');
      await action('click-menu-item', { label: '追着光标玩', checked: true });
      await action('set-position', { x: 950, y: 520 });
      await action('set-cursor', { x: 960, y: 600 });
      await action('reset-interaction-flags');
      await sleep(600);
      await action('set-menu-open', { open: true });
      await action('set-cursor', { x: 1450, y: 120 });
      await sleep(450);
      await action('set-menu-open', { open: false });
      await sleep(180);
      await action('set-position', { x: 380, y: 640 });
      const trace = [];
      const t0 = Date.now();
      while (Date.now() - t0 < 2200) {
        const b = (await state()).bounds;
        trace.push({ x: b.x, y: b.y });
        await sleep(25);
      }
      let maxStep = 0;
      for (let i = 1; i < trace.length; i += 1) maxStep = Math.max(maxStep, Math.hypot(trace[i].x - trace[i - 1].x, trace[i].y - trace[i - 1].y));
      assert.ok(maxStep < 60, `no teleport after menu close (max sample step ${maxStep.toFixed(1)}px)`);

      await action('set-position', { x: 700, y: 420 });
      await action('set-cursor', { x: null });
      await sleep(200);
      const sB = await state();
      const ballCx = sB.bounds.x + sB.bounds.width / 2;
      const ballCy = sB.bounds.y + 68 + sB.settings.petSize / 2;
      xtestRightClick(ballCx, ballCy);
      await waitFor(async () => (await state()).menuOpen === true, 3000, 'real menu open');
      xtestMove(150, 120);
      await sleep(450);
      xtestEscape();
      await waitFor(async () => (await state()).menuOpen === false, 3000, 'real menu closed');
      const rt = [];
      const rt0 = Date.now();
      while (Date.now() - rt0 < 1800) {
        const b = (await state()).bounds;
        rt.push({ x: b.x, y: b.y });
        await sleep(25);
      }
      let realMax = 0;
      for (let i = 1; i < rt.length; i += 1) realMax = Math.max(realMax, Math.hypot(rt[i].x - rt[i - 1].x, rt[i].y - rt[i - 1].y));
      assert.ok(realMax < 60, `real menu cancel smooth (max ${realMax.toFixed(1)}px)`);
      console.log(`PASS 7: chase no-teleport after menu close (det max ${maxStep.toFixed(1)}px, real XTest max ${realMax.toFixed(1)}px)`);

      await action('reset-interaction-flags');
      await action('click-menu-item', { label: '追着光标玩', checked: false });
      await action('set-cursor', { x: null });
    }

    assert.deepEqual(pageErrors, [], 'zero page errors before crash test');
    assert.deepEqual(consoleErrors, [], `zero console errors: ${JSON.stringify(consoleErrors)}`);
    assert.deepEqual(externalRequests, [], 'zero external requests from renderer');

    // 8. Renderer crash auto-recovery (v2.2.4 resilience).
    {
      await app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0];
        w.__goneCountForTest = 0;
        w.webContents.on('render-process-gone', () => { w.__goneCountForTest = (w.__goneCountForTest || 0) + 1; });
        w.webContents.forcefullyCrashRenderer();
        return true;
      });
      // Use main-process executeJavaScript: Playwright's old CDP frame keeps 'crashed' flag after forcefullyCrashRenderer().
      const checkReloaded = () => app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().startsWith('kimi-pet://'));
        if (!w) return { ready: false, playing: false, why: 'no-window' };
        if (w.webContents.isCrashed()) return { ready: false, playing: false, why: 'still-crashed' };
        const timeout = new Promise((r) => setTimeout(() => r({ ready: false, playing: false, why: 'eval-timeout' }), 800));
        try {
          const exec = w.webContents.executeJavaScript('window.__kimiPetTest ? { ready: window.__kimiPetTest.snapshot().ready, playing: window.__kimiPetTest.snapshot().smPlaying } : { ready: false, playing: false, why: "no-test-obj" }').catch(() => ({ ready: false, playing: false, why: 'eval-err' }));
          const r = await Promise.race([exec, timeout]);
          return { ...r, url: w.webContents.getURL(), vis: w.isVisible(), goneFired: w.__goneCountForTest || 0, pid: w.webContents.getOSProcessId() };
        } catch { return { ready: false, playing: false, why: 'catch' }; }
      });
      let lastDiag = null;
      const tStart = Date.now();
      while (Date.now() - tStart < 12000) {
        lastDiag = await Promise.race([checkReloaded(), new Promise((r) => setTimeout(() => r({ why: 'host-timeout' }), 1500))]);
        if (lastDiag.ready) break;
        await sleep(200);
      }
      if (!lastDiag || !lastDiag.ready) {
        const logTxt = fs.existsSync(path.join(userData, 'pet.log')) ? fs.readFileSync(path.join(userData, 'pet.log'), 'utf8').slice(-1500) : '(no pet.log)';
        throw new Error('Crash reload failed, lastDiag=' + JSON.stringify(lastDiag) + '\npet.log tail:\n' + logTxt);
      }
      await waitFor(async () => (await checkReloaded()).ready === true, 12000, 'renderer auto-reloads and Rive becomes ready after forced crash');
      await sleep(1000);
      const rState = await checkReloaded();
      assert.equal(rState.ready, true, 'pet interactive again after crash recovery');
      assert.equal(rState.playing, true, 'Rive state machine playing again after crash recovery');
      const logPath = path.join(userData, 'pet.log');
      const logText = fs.readFileSync(logPath, 'utf8');
      assert.ok(logText.includes('Renderer gone:'), 'crash logged');
      assert.ok(logText.includes('Reloading renderer after crash'), 'auto reload executed and logged');
      console.log('PASS 8: forced renderer crash auto-reloaded and recovered cleanly');
    }

    console.log('ALL ELECTRON E2E TESTS PASSED');
  } finally {
    await closeElectronSafe(app);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  // Production mode (no KIMI_PET_TEST env): preload must NOT expose test bridges.
  const prodUd = path.join(os.tmpdir(), `kimi-prod-probe-${process.pid}-${Date.now()}`);
  const prodApp = await electron.launch({
    executablePath: ELECTRON_EXE,
    args: [APP_DIR, '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    timeout: 30000,
    env: { ...process.env, KIMI_PET_USER_DATA: prodUd, KIMI_CODE_HOME: path.join(prodUd, 'kc'), KIMI_PET_DEFAULT_LANG: 'zh' },
  });
  try {
    const pp = await prodApp.firstWindow({ timeout: 30000 });
    await pp.waitForFunction(() => Boolean(window.kimiPet) && Boolean(document.querySelector('canvas')), null, { timeout: 12000 });
    await sleep(2500);
    const surface = await pp.evaluate(() => ({ action: typeof window.kimiPet.testAction, state: typeof window.kimiPet.testState, snapObj: typeof window.__kimiPetTest }));
    assert.deepEqual(surface, { action: 'undefined', state: 'undefined', snapObj: 'undefined' }, 'production preload exposes zero test bridge methods');
    console.log('PASS 9: production mode (KIMI_PET_TEST unset) exposes no test bridge on window.kimiPet');
  } finally {
    await closeElectronSafe(prodApp);
    fs.rmSync(prodUd, { recursive: true, force: true });
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => { console.error('E2E FAILED:', e); process.exit(1); });
