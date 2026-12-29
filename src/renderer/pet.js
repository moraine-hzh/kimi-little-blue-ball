(() => {
  'use strict';

  const api = window.kimiPet;
  const canvas = document.getElementById('mascot-canvas');
  const hostEl = document.getElementById('mascot-host');
  const stage = document.getElementById('pet-stage');
  const bubbleEl = document.getElementById('bubble');
  const bubbleText = document.getElementById('bubble-text');
  const focusChip = document.getElementById('focus-chip');
  const focusLabel = document.getElementById('focus-label');
  const focusTime = document.getElementById('focus-time');
  const quotaChip = document.getElementById('quota-chip');
  const quotaShort = document.getElementById('quota-short');
  const quotaSep = document.getElementById('quota-sep');
  const quotaLong = document.getElementById('quota-long');
  const quotaBarFill = document.getElementById('quota-bar-fill');
  const quotaToFocusBtn = document.getElementById('quota-to-focus');
  const sparklesRoot = document.getElementById('sparkles');

  const SM_NAME = 'KimiAvator_homepage';
  const DEFAULT_POOLS = {
    pat: ['嘿嘿，摸头杀有点犯规啦……', '再揉一下，就一下哦。'],
    click: ['在呢，怎么啦？', '今天也要顺顺利利。', '看到你了。'],
    jump: ['跳一下，接个好运！', '给你表演一个蹦蹦球！'],
    double: ['双倍快乐已启动！', '跳起来接个好运！'],
    idle: ['眯一会儿，不吵你。', '喝口水，休息一下眼睛吧。'],
    drag: ['轻一点拎我呀', '要去哪儿？'],
    warning: ['哎哎，轻一点……', '戳得有点密了哦。'],
    angry: ['哼，蓝球也是有脾气的！', '别戳了，本球要生气了！'],
    recover: ['消气啦，不跟你计较了。'],
    themeLight: ['月之亮面来啦，桌面亮堂堂！'],
    themeDark: ['月之暗面来了，今晚由我守夜。'],
    tiny: ['我变得小小的，快看不见啦。'],
    huge: ['变大一点，存在感拉满！'],
  };

  const state = {
    settings: {
      petSize: 210,
      metrics: { width: 210, height: 278, stageSize: 210, stageLeft: 0, topArea: 68 },
      speechBubbles: true,
      gazeFollow: true,
      quietMode: false,
      reducedMotion: false,
      lines: DEFAULT_POOLS,
    },
    theme: 'light',
    focus: { active: false, kind: 'focus', remainingSec: 0 },
    quota: { status: 'idle', windows: [], updatedAt: 0, stale: true, hooksLastSeenAt: 0 },
    chipView: 'quota',
    kimiWorkState: 'idle',
    ready: false,
    fallback: false,
    mode: 'boot',
    lastAnimation: 'none',
    lastTrigger: null,
    lastGaze: null,
    lastBubble: '',
    focusText: '',
    clickCount: 0,
    angryUntil: 0,
    patCount: 0,
    renderPaused: false,
    chaseHighFps: false,
  };

  let rive = null;
  let motionAnim = null;
  let pointer = null;
  let bubbleTimer = null;
  let bubbleShapeTimer = null;
  let singleClickTimer = null;
  let dragBubbleTimer = null;
  let warningResetTimer = null;
  let angryRecoveryTimer = null;
  let nextAngryAllowedAt = 0;
  let patSequenceTimers = [];
  let lastWheelAt = 0;
  let lastHoverBlinkAt = 0;
  let lastClickAt = 0;
  let clickCountInCycle = 0;
  let warningShown = false;
  let lastBubbleShapeJson = '';
  let lastWorkMotionAt = 0;
  let lastLinePick = new Map();
  const tapTimes = [];

  function renderPixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const size = state.settings.petSize || 210;
    // Small balls benefit from 2x supersampling; larger balls align to native DPR
    // (1.25/1.5 physical pixel match avoids resampling blur and cuts pixel count).
    if (size <= 120) return Math.min(2.5, Math.max(2, dpr));
    return Math.min(2, Math.max(dpr, 1.25));
  }

  // State-machine-driven frame pacing (Rive native `statechange` signal):
  // Official shake (`yaoyiyao` + `yun` states) lasts ~1.97s, so fixed 650ms timers cut
  // to 30fps right in the damped recovery tail. Here we hold 60fps (14ms target) for
  // the ENTIRE non-calm state duration plus 500ms of crossfade/settle grace after each
  // state change, and drop to 30fps (33ms) only once resting states are settled.
  const CALM_STATES = new Set(['relax', 'wink', 'front', 'idle', 'normal', '↗', '↖', '↑', '↘', '↙', '→', '←', '↓']); // 'front' is the parallel layer's resting state
  let currentSmStates = [];
  let lastActionStateChangeAt = 0;
  let lastInputMotionAt = 0;
  let minActiveHoldMs = 300;
  let lastRasterAt = 0;
  let drawCounter = { raster: 0, skipped: 0, painted: 0, activeGapsOver26: 0 };
  const recentDrawIntervals = [];

  function hasNonCalmState() {
    for (const s of currentSmStates) {
      if (!CALM_STATES.has(s)) return true;
    }
    return false;
  }

  function computeFrameDeltaMs() {
    if (state.chaseHighFps && !state.renderPaused) return 14; // chase mode: full 60fps canvas throughout
    const now = performance.now();
    if (motionAnim && motionAnim.playState === 'running') return 14;
    if (hasNonCalmState()) return 14;
    if (now - lastActionStateChangeAt < 450) return 14;
    if (now - lastInputMotionAt < minActiveHoldMs) return 14;
    return 33;
  }

  function markActiveMotion(durationMs = 300) {
    lastInputMotionAt = performance.now();
    minActiveHoldMs = durationMs;
    state.frameDeltaMs = 14;
  }

  // Override instance.draw (keeping native scheduleRendering/stopRendering untouched).
  // Rive's draw() computes animation delta from lastRenderTime, which it only updates
  // when a draw actually runs: skipped rAF frames do NOT touch lastRenderTime, so the
  // next real draw advances by true elapsed wall time (exact animation speed).
  // drawFrame()/resize call draw(null) which always draws synchronously at once.
  function installFrameThrottle(instance) {
    const originalDraw = instance.draw;
    const protoScheduleRendering = instance.scheduleRendering;
    let lastBatchTs = -1;
    let prevDrawnC = 0;
    let prevDrawWasActive = false;
    drawCounter = { raster: 0, skipped: 0, painted: 0, activeGapsOver26: 0 };
    recentDrawIntervals.length = 0;
    lastRasterAt = 0;
    lastActionStateChangeAt = 0;
    currentSmStates = [];
    state.frameDeltaMs = 33;

    instance.on('statechange', (event) => {
      const prevNonCalm = hasNonCalmState();
      const states = event && Array.isArray(event.data) ? event.data.map((x) => String(x)) : [];
      currentSmStates = states;
      // Only hold 450ms crossfade grace when entering or leaving a non-calm action state;
      // calm->calm internal blinks/arrows during rest never bump idle back to 60fps.
      if (prevNonCalm || hasNonCalmState()) lastActionStateChangeAt = performance.now();
    });

    // Count real pixel paints (artboard.draw is only called inside Rive's raster branch).
    const artboard = instance.artboard;
    if (artboard && typeof artboard.draw === 'function') {
      const originalArtboardDraw = artboard.draw.bind(artboard);
      artboard.draw = function trackedArtboardDraw(renderer) {
        drawCounter.painted += 1;
        return originalArtboardDraw(renderer);
      };
    }

    instance.draw = function throttledRiveDraw(c, S) {
      if (c !== null && c !== undefined) {
        if (c === lastBatchTs) return; // collapse duplicate callbacks of same batch
        lastBatchTs = c;
      }
      if (state.renderPaused || this._explicitlyStoppedRendering) return;
      if (c === null || c === undefined) {
        lastRasterAt = 0;
        prevDrawnC = 0;
        prevDrawWasActive = false;
        drawCounter.raster += 1;
        return originalDraw.call(this, c, S);
      }
      const minDelta = computeFrameDeltaMs();
      state.frameDeltaMs = minDelta;
      if (minDelta > 16 && lastRasterAt && c - lastRasterAt < minDelta - 2 && !this._needsRedraw) {
        this.frameRequestId = null;
        drawCounter.skipped += 1;
        if ((this.animator && this.animator.isPlaying && this.needsNextFrame) ||
            (typeof this._needsFrames === 'function' && this._needsFrames())) {
          protoScheduleRendering.call(this);
        }
        return;
      }
      if (prevDrawnC > 0 && prevDrawWasActive && minDelta <= 14) {
        const dt = c - prevDrawnC;
        if (dt < 200) {
          recentDrawIntervals.push(Math.round(dt * 10) / 10);
          if (recentDrawIntervals.length > 400) recentDrawIntervals.shift();
          if (dt > 26) drawCounter.activeGapsOver26 += 1;
        }
      }
      lastRasterAt = c;
      prevDrawnC = c;
      prevDrawWasActive = minDelta <= 14;
      drawCounter.raster += 1;
      return originalDraw.call(this, c, S);
    };
    instance._boundDraw = (ts) => instance.draw(ts);
  }

  function resizeRiveNow(force = false) {
    if (!rive || state.renderPaused || !canvas) return;
    try {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = renderPixelRatio();
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      // Never reassign canvas.width/height at the same size (it clears the bitmap!).
      if (!force && Math.abs(canvas.width - targetW) <= 1 && Math.abs(canvas.height - targetH) <= 1) return;
      // Rive's drawFrame() skips drawing while a rAF is queued (frameRequestId != null),
      // which would leave the just-cleared canvas blank for one compositor frame.
      // Cancel the stale rAF first so resizeDrawingSurfaceToCanvas draws synchronously.
      if (rive.frameRequestId) {
        // frameRequestId is Rive's internal batcher ID, NOT a native rAF handle: cancel via Rive's runtime API.
        try {
          if (rive.runtime && typeof rive.runtime.cancelAnimationFrame === 'function') rive.runtime.cancelAnimationFrame(rive.frameRequestId);
          else cancelAnimationFrame(rive.frameRequestId);
        } catch {}
        rive.frameRequestId = null;
      }
      lastRasterAt = 0;
      rive.resizeDrawingSurfaceToCanvas(dpr);
    } catch (error) { api.logError(error.message); }
  }

  const resizeObserver = new ResizeObserver(() => {
    if (!rive || state.renderPaused) return;
    requestAnimationFrame(() => {
      resizeRiveNow();
      reportBubbleRectNow();
    });
  });

  function clearPatSequence() {
    for (const timer of patSequenceTimers) clearTimeout(timer);
    patSequenceTimers = [];
  }

  function pickLine(kind) {
    const pools = state.settings.lines || DEFAULT_POOLS;
    const pool = Array.isArray(pools[kind]) && pools[kind].length ? pools[kind] : (pools.click || DEFAULT_POOLS.click);
    let index = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && index === lastLinePick.get(kind)) index = (index + 1) % pool.length;
    lastLinePick.set(kind, index);
    return pool[index];
  }

  function tr(zh, en) {
    return state.settings && state.settings.language === 'en' ? en : zh;
  }

  function quotaLabel(w) {
    if (!w) return '';
    if (!tr(false, true)) return w.label;
    if (w.id === 'weekly') return '7d';
    if (w.id === 'month_total') return 'mo';
    return w.label;
  }

  function formatTime(seconds) {
    const safe = Math.max(0, Number(seconds) || 0);
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  function reportBubbleRectNow() {
    const target = bubbleEl.classList.contains('visible')
      ? bubbleEl
      : (!focusChip.hidden ? focusChip : (!quotaChip.hidden ? quotaChip : null));
    if (!target) {
      if (lastBubbleShapeJson !== 'null') {
        lastBubbleShapeJson = 'null';
        api.bubbleRect(null);
      }
      return;
    }
    const r = target.getBoundingClientRect();
    const rect = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
    const key = JSON.stringify(rect);
    if (key !== lastBubbleShapeJson) {
      lastBubbleShapeJson = key;
      api.bubbleRect(rect);
    }
  }

  function reportBubbleRectSoon() {
    clearTimeout(bubbleShapeTimer);
    bubbleShapeTimer = setTimeout(() => requestAnimationFrame(reportBubbleRectNow), 40);
  }

  function formatResetCountdown(resetAt) {
    if (!resetAt) return '';
    const ms = Date.parse(resetAt) - Date.now();
    if (!Number.isFinite(ms)) return '';
    if (ms <= 0) return tr('即将重置', 'resetting soon');
    const mins = Math.ceil(ms / 60000);
    if (tr(false, true)) {
      if (mins < 60) return `resets in ${mins} min`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `resets in ${hours}h ${mins % 60}m`;
      return `resets in ${Math.floor(hours / 24)}d`;
    }
    if (mins < 60) return `${mins} 分钟后重置`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时 ${mins % 60} 分后重置`;
    return `${Math.floor(hours / 24)} 天后重置`;
  }

  function renderQuotaChip() {
    const q = state.quota || { windows: [] };
    const windows = Array.isArray(q.windows) ? q.windows : [];
    const five = windows.find((w) => w.id === 'five_hour');
    const first = five || windows[0] || null;
    const long = windows.find((w) => w !== first && (w.id === 'weekly' || w.id === 'month_total')) || windows.find((w) => w !== first) || null;

    if (!first) {
      quotaShort.textContent = tr('额度 --', 'Quota --');
      quotaSep.hidden = true;
      quotaLong.hidden = true;
      quotaChip.dataset.level = 'muted';
      quotaBarFill.style.width = '0%';
    } else {
      quotaShort.textContent = `${quotaLabel(first)} ${Math.round(first.remainingPct)}%`;
      if (long) {
        quotaSep.hidden = false;
        quotaLong.hidden = false;
        quotaLong.textContent = `${quotaLabel(long)} ${Math.round(long.remainingPct)}%`;
      } else {
        quotaSep.hidden = true;
        quotaLong.hidden = true;
      }
      const barVal = Number(first.remainingPct);
      quotaBarFill.style.width = `${Math.max(0, Math.min(100, barVal))}%`;
      quotaChip.dataset.level = barVal < 10 ? 'danger' : (barVal < 30 ? 'warn' : 'ok');
    }

    quotaChip.classList.toggle('stale', Boolean(q.stale || q.status !== 'ok'));
    quotaToFocusBtn.hidden = !state.focus.active;

    const linesText = windows.map((w) => tr(
      `${w.label} 窗口剩余 ${Math.round(w.remainingPct)}%${w.resetAt ? `（${formatResetCountdown(w.resetAt) || '有重置时间'}）` : ''}`,
      `${quotaLabel(w)} window: ${Math.round(w.remainingPct)}% left${w.resetAt ? ` (${formatResetCountdown(w.resetAt) || 'reset time known'})` : ''}`
    ));
    const locale = tr(false, true) ? 'en-US' : 'zh-CN';
    const updatedText = q.updatedAt
      ? `${new Date(q.updatedAt).toLocaleTimeString(locale, { hour12: false, hour: '2-digit', minute: '2-digit' })}${tr(' 更新', ' updated')}`
      : tr('尚未成功更新', 'not updated yet');
    const hookText = q.hooksLastSeenAt ? tr('Kimi Code 状态已连接', 'Kimi Code status connected') : tr('等待 Kimi Code Hook 首次触发', 'Waiting for first Kimi Code hook');
    quotaChip.title = `${linesText.length ? linesText.join('\n') : tr('暂未读到额度数据', 'No quota data yet')} (${updatedText})\n${hookText} · ${tr('点击刷新并查看', 'click to refresh')}`;
    refreshTopChipsLayout();
  }

  function refreshTopChips() {
    renderQuotaChip();
    refreshTopChipsLayout();
  }

  function refreshFocusChip() {
    const f = state.focus;
    state.focusText = f.active ? `${f.kind === 'break' ? tr('休息', 'Break') : tr('专注', 'Focus')} ${formatTime(f.remainingSec)}` : '';
    focusLabel.textContent = f.kind === 'break' ? tr('休息中', 'On break') : tr('专注中', 'Focusing');
    focusTime.textContent = formatTime(f.remainingSec);
    quotaToFocusBtn.hidden = !f.active;
    refreshTopChipsLayout();
  }

  function refreshTopChipsLayout() {
    const bubbleVisible = bubbleEl.classList.contains('visible');
    const work = Boolean(state.settings.workMode);
    document.body.classList.toggle('work-mode', work);
    document.body.classList.toggle('kimi-working', work && state.kimiWorkState === 'working');
    const focusActive = Boolean(state.focus.active);
    const showFocus = !bubbleVisible && focusActive && (!work || state.chipView === 'focus');
    const showQuota = !bubbleVisible && work && !showFocus;
    focusChip.hidden = !showFocus;
    quotaChip.hidden = !showQuota;
    reportBubbleRectSoon();
  }

  function showBubble(text, duration = 2600, force = false) {
    if (!text) return;
    if (!state.settings.speechBubbles && !force) return;
    clearTimeout(bubbleTimer);
    const fullText = String(text).slice(0, 180);
    bubbleText.textContent = fullText;
    state.lastBubble = fullText;
    bubbleEl.dataset.long = fullText.length > 34 ? '1' : '0';
    bubbleEl.classList.add('visible');
    refreshTopChipsLayout();
    bubbleTimer = setTimeout(hideBubble, duration);
  }

  function hideBubble() {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
    bubbleEl.classList.remove('visible');
    refreshTopChipsLayout();
  }

  function emitSparkles(count = 12, warm = false) {
    if (state.settings.reducedMotion) return;
    const colors = warm ? ['#2389FF', '#449BFF', '#FFD166', '#7EC4FF'] : ['#2389FF', '#449BFF', '#77C4FF', '#A9D5FF'];
    const spread = Math.max(58, state.settings.petSize * 0.36);
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
      const distance = spread * (0.75 + Math.random() * 0.35);
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.style.setProperty('--tx', `${Math.cos(angle) * distance}px`);
      dot.style.setProperty('--ty', `${Math.sin(angle) * distance}px`);
      dot.style.setProperty('--size', `${4 + Math.random() * 3.5}px`);
      dot.style.setProperty('--delay', `${Math.random() * 50}ms`);
      dot.style.setProperty('--duration', `${580 + Math.random() * 220}ms`);
      dot.style.setProperty('--radius', i % 3 === 0 ? '2px' : '50%');
      dot.style.setProperty('--color', colors[i % colors.length]);
      dot.addEventListener('animationend', () => dot.remove(), { once: true });
      sparklesRoot.appendChild(dot);
      setTimeout(() => dot.remove(), 1050);
    }
  }

  function emitFloatingBubbles(count = 5) {
    if (state.settings.reducedMotion) return;
    const spread = Math.max(20, state.settings.petSize * 0.28);
    for (let i = 0; i < count; i += 1) {
      const b = document.createElement('i');
      b.className = 'float-bubble';
      b.style.setProperty('--bx', `${(Math.random() - 0.5) * spread * 2}px`);
      b.style.setProperty('--by', `${-spread * 0.45}px`);
      b.style.setProperty('--size', `${6 + Math.random() * 6}px`);
      b.style.setProperty('--drift', `${(Math.random() - 0.5) * 30}px`);
      b.style.setProperty('--duration', `${1200 + Math.random() * 500}ms`);
      b.style.setProperty('--delay', `${i * 90}ms`);
      b.addEventListener('animationend', () => b.remove(), { once: true });
      sparklesRoot.appendChild(b);
      setTimeout(() => b.remove(), 2300);
    }
  }

  // ---- Official state machine stays resident. Never stop/restart it for expressions. ----

  function findInput(name) {
    if (!rive) return null;
    const inputs = rive.stateMachineInputs(SM_NAME) || [];
    return inputs.find((item) => item.name === name) || null;
  }

  function fireInput(name, activeMs = 300) {
    const input = findInput(name);
    if (input && typeof input.fire === 'function') {
      markActiveMotion(activeMs);
      input.fire();
      state.lastTrigger = name;
      return true;
    }
    return false;
  }

  function fireNumberInput(name, value) {
    const input = findInput(name);
    if (input && typeof input.value === 'number' && input.value !== value) {
      markActiveMotion(600); // smooth theme light/dark color blend
      input.value = value;
    }
  }

  // Pure translate-only compositor animation on mascot host. Shadow stays on the desktop,
  // canvas layout size never changes, and Rive never remeasures a transformed canvas box.
  function animateHost(keyframes, options) {
    if (state.settings.reducedMotion || state.renderPaused || !hostEl.animate) return null;
    try {
      markActiveMotion(options && options.duration ? Math.min(2000, Number(options.duration)) : 300);
      if (motionAnim) motionAnim.cancel();
      motionAnim = hostEl.animate(keyframes, options);
      return motionAnim;
    } catch {
      return null;
    }
  }

  function hopBody(heightFactor = 0.15, duration = 560) {
    const h = Math.max(8, Math.min(36, state.settings.petSize * heightFactor));
    animateHost([
      { transform: 'translateY(0px)' },
      { transform: `translateY(${-h}px)`, offset: 0.36 },
      { transform: 'translateY(1px)', offset: 0.74 },
      { transform: 'translateY(0px)' },
    ], { duration, easing: 'cubic-bezier(0.25, 0.75, 0.3, 1)' });
  }

  function wiggleBody(amplitude = 4, duration = 300) {
    const a = Math.max(2, amplitude);
    animateHost([
      { transform: 'translateX(0px)' },
      { transform: `translateX(${-a}px)` },
      { transform: `translateX(${a}px)` },
      { transform: `translateX(${-a * 0.6}px)` },
      { transform: 'translateX(0px)' },
    ], { duration, easing: 'ease-out' });
  }

  function nodBody(duration = 460) {
    animateHost([
      { transform: 'translateY(0px)' },
      { transform: 'translateY(3px)', offset: 0.45 },
      { transform: 'translateY(0px)' },
    ], { duration, easing: 'ease-in-out' });
  }

  // ---- Personality actions and anger arc (all native SM inputs + translate-only motion) ----

  function triggerPat(forcedText = null, forceBubble = false) {
    if (Date.now() < state.angryUntil) {
      retortAngry();
      return;
    }
    clearPatSequence();
    state.patCount = (state.patCount + 1) % 3;
    emitFloatingBubbles(4);
    const text = forcedText || pickLine('pat');
    showBubble(text, 2600, forceBubble);

    if (state.patCount === 1) {
      // Follow the hand: look up-left -> up -> up-right, with a happy little nod.
      fireInput('upper_left');
      patSequenceTimers.push(setTimeout(() => fireInput('up'), 360));
      patSequenceTimers.push(setTimeout(() => fireInput('upper_right'), 740));
      nodBody(560);
      state.lastAnimation = 'pat-glance';
    } else if (state.patCount === 2) {
      fireInput('change_to_kimi');
      wiggleBody(3, 360);
      state.lastAnimation = 'change_to_kimi';
    } else {
      fireInput('click_avator');
      nodBody(480);
      state.lastAnimation = 'click_avator-pat';
    }
  }

  function triggerClickBubble(forcedText = null, zone = 'body') {
    if (Date.now() < state.angryUntil) {
      retortAngry();
      return;
    }
    if (zone === 'head') {
      triggerPat(forcedText);
      return;
    }
    clearPatSequence();
    state.clickCount += 1;
    clickCountInCycle = (clickCountInCycle + 1) % 5;
    const text = forcedText || pickLine('click');
    showBubble(text, 2500);

    if (state.settings.reducedMotion) {
      fireInput('click_avator');
      state.lastAnimation = 'click_avator';
      return;
    }
    if (clickCountInCycle === 0) {
      hopBody(0.12, 480);
      fireInput('click_avator');
      state.lastAnimation = 'click-hop';
    } else if (clickCountInCycle === 1) {
      fireInput('click_avator');
      state.lastAnimation = 'click_avator';
    } else if (clickCountInCycle === 2) {
      fireInput('shake');
      wiggleBody(3, 300);
      state.lastAnimation = 'shake';
    } else if (clickCountInCycle === 3) {
      fireInput('change_to_k1');
      state.lastAnimation = 'change_to_k1';
    } else {
      fireInput('change_to_kimi');
      state.lastAnimation = 'change_to_kimi';
    }
  }

  function triggerDouble() {
    clearTimeout(singleClickTimer);
    singleClickTimer = null;
    clearPatSequence();
    const text = pickLine('double');
    showBubble(text, 2800);
    if (Math.random() < 0.5) {
      hopBody(0.2, 620);
      fireInput('click_avator');
    } else {
      hopBody(0.16, 560);
      fireInput('change_to_kimi');
    }
    emitSparkles(14, true);
    state.lastAnimation = 'double-hop';
  }

  function doJump(forcedText = null) {
    clearPatSequence();
    const text = forcedText || pickLine('jump');
    showBubble(text, 2500);
    hopBody(0.19, 600);
    fireInput('click_avator');
    emitSparkles(10, false);
    state.lastAnimation = 'jump-hop';
  }

  function doNap(forcedText = null) {
    const text = forcedText || pickLine('idle');
    clearPatSequence();
    fireInput('shake'); // native horizontal closed-eye squint, auto opens
    emitFloatingBubbles(6);
    showBubble(text, 3200, false);
    state.lastAnimation = 'nap-squint';
  }

  function scheduleAngryRecovery(delayMs) {
    clearTimeout(angryRecoveryTimer);
    angryRecoveryTimer = setTimeout(recoverFromAnger, Math.max(80, delayMs));
  }

  function enterAngry() {
    clearTimeout(singleClickTimer);
    singleClickTimer = null;
    clearPatSequence();
    tapTimes.length = 0;
    warningShown = false;
    const now = Date.now();
    // Official angry state auto-relaxes in ~2.8s on the state machine itself.
    state.angryUntil = now + 2880;
    nextAngryAllowedAt = now + 5800;
    document.body.classList.add('angry-mood');
    fireInput('angry');
    showBubble(pickLine('angry'), 3000, true);
    emitSparkles(5, true);
    wiggleBody(4, 320);
    state.lastAnimation = 'angry';
    scheduleAngryRecovery(2900);
  }

  function retortAngry() {
    const now = Date.now();
    if (now - (state.lastRetortAt || 0) < 190) return;
    state.lastRetortAt = now;
    showBubble(pickLine('angry'), 2700, true);
    wiggleBody(4.5, 250);
    state.lastAnimation = 'angry-retort';
  }

  function recoverFromAnger() {
    const remaining = state.angryUntil - Date.now();
    if (remaining > 50) {
      scheduleAngryRecovery(remaining);
      return;
    }
    state.angryUntil = 0;
    document.body.classList.remove('angry-mood');
    clearTimeout(angryRecoveryTimer);
    tapTimes.length = 0;
    const text = pickLine('recover');
    // SM has already relaxed back from angry on its own; a small gentle nod greets you back.
    fireInput('up');
    nodBody(420);
    showBubble(text, 3200, true);
    state.lastAnimation = 'recover';
  }

  function handleCommand(command) {
    const payload = command || {};
    switch (payload.type) {
      case 'poke':
        triggerClickBubble(payload.text || null, 'body');
        break;
      case 'pat':
        triggerPat(payload.text || null, Boolean(payload.forceBubble));
        break;
      case 'jump':
        doJump(payload.text || null);
        break;
      case 'nap':
        doNap(payload.text || null);
        break;
      case 'force-bubble':
        showBubble(payload.text, payload.duration || 2800, true);
        break;
      case 'bubble':
        showBubble(payload.text, payload.duration || 2800, false);
        break;
      case 'size-mood':
        showBubble(pickLine(payload.kind === 'tiny' ? 'tiny' : 'huge'), 2500, false);
        break;
      case 'focus-start':
        showBubble(payload.text, 3400, true);
        break;
      case 'focus-done':
        doJump(payload.text);
        emitSparkles(18, true);
        showBubble(payload.text, 5200, true);
        break;
      case 'work-state': {
        const st = payload.state || 'idle';
        state.kimiWorkState = st;
        refreshTopChipsLayout();
        if (st === 'working') {
          if (!state.settings.reducedMotion && Date.now() - lastWorkMotionAt > 3200) {
            lastWorkMotionAt = Date.now();
            fireInput('up');
            nodBody(420);
            state.lastAnimation = 'work-thinking';
          }
        } else if (st === 'done') {
          if (!state.settings.reducedMotion) {
            hopBody(0.14, 540);
            emitSparkles(8, true);
          }
          fireInput('click_avator');
          state.lastAnimation = 'work-done';
          if (payload.showText && payload.text) showBubble(payload.text, 3400, true);
        } else if (st === 'alert') {
          fireInput('shake');
          if (!state.settings.reducedMotion) wiggleBody(3, 300);
          state.lastAnimation = 'work-alert';
          if (payload.showText && payload.text) showBubble(payload.text, 3600, true);
        }
        break;
      }
      case 'theme-changed':
        showBubble(payload.text, 3400, true);
        fireInput('up');
        emitSparkles(10, payload.mode === 'light');
        state.lastAnimation = 'theme-nod';
        break;
      case 'roam':
        if (payload.direction && !state.settings.reducedMotion && Date.now() >= state.angryUntil) fireInput(payload.direction);
        break;
      case 'chase-fps-mode':
        state.chaseHighFps = Boolean(payload.highFps);
        break;
      case 'window-visibility': {
        const visible = Boolean(payload.visible);
        state.renderPaused = !visible;
        if (!visible) { lastInputMotionAt = 0; state.frameDeltaMs = 33; }
        if (!rive) break;
        try {
          if (!visible) rive.pause();
          else rive.play(SM_NAME); // resumes paused SM instance without entrance replay
        } catch {}
        break;
      }
      case 'external-drag-release':
        if (pointer) releasePointerLocal(true);
        break;
      default:
        break;
    }
  }

  function releasePointerLocal(cancelled) {
    if (!pointer) return;
    const dx = pointer.lastScreenX - pointer.startScreenX;
    const dy = pointer.lastScreenY - pointer.startScreenY;
    const moved = pointer.moved || cancelled || Math.hypot(dx, dy) > 7;
    const zone = pointer.zone;
    pointer = null;
    clearTimeout(dragBubbleTimer);
    document.body.classList.remove('pressing', 'dragging');

    if (moved) {
      clearTimeout(singleClickTimer);
      singleClickTimer = null;
      if (Date.now() >= state.angryUntil) {
        fireInput('shake');
        showBubble(pickLine('drag'), 2000);
      }
      state.lastAnimation = 'drag-release';
      return;
    }

    const now = Date.now();
    if (now < state.angryUntil) {
      retortAngry();
      return;
    }

    while (tapTimes.length && now - tapTimes[0] > 2000) tapTimes.shift();
    tapTimes.push(now);
    clearTimeout(warningResetTimer);
    warningResetTimer = setTimeout(() => { warningShown = false; }, 2200);

    if (tapTimes.length >= 7 && now >= nextAngryAllowedAt) {
      enterAngry();
      return;
    }
    if (tapTimes.length >= 4 && !warningShown) {
      warningShown = true;
      fireInput('shake');
      showBubble(pickLine('warning'), 2000, true);
    }

    if (now - lastClickAt < 275) {
      lastClickAt = 0;
      triggerDouble();
      return;
    }
    lastClickAt = now;
    clearTimeout(singleClickTimer);
    singleClickTimer = setTimeout(() => {
      singleClickTimer = null;
      triggerClickBubble(null, zone);
    }, 250);
  }

  function bindPointerInteractions() {
    const rootEl = document.getElementById('pet-root') || stage.parentElement;
    const onChip = (event) => Boolean(event.target && event.target.closest && event.target.closest('.bubble, .focus-chip, .quota-chip'));
    bubbleEl.addEventListener('pointerdown', (event) => { event.stopPropagation(); hideBubble(); });
    rootEl.addEventListener('contextmenu', (event) => { event.preventDefault(); if (!onChip(event)) api.showMenu(); });
    window.addEventListener('contextmenu', (event) => event.preventDefault());

    rootEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || pointer || onChip(event)) return;
      api.interaction();
      const sr = stage.getBoundingClientRect();
      const stageCenterY = sr.top + sr.height / 2;
      pointer = {
        id: event.pointerId,
        startScreenX: event.screenX,
        startScreenY: event.screenY,
        lastScreenX: event.screenX,
        lastScreenY: event.screenY,
        moved: false,
        zone: event.clientY < stageCenterY - state.settings.petSize * 0.06 ? 'head' : 'body',
      };
      try { rootEl.setPointerCapture(event.pointerId); } catch {}
      document.body.classList.add('pressing');
      api.dragStart();
      clearTimeout(dragBubbleTimer);
      dragBubbleTimer = setTimeout(() => {
        if (pointer?.moved) showBubble(pickLine('drag'), 1700);
      }, 650);
    });

    rootEl.addEventListener('pointermove', (event) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      pointer.lastScreenX = event.screenX;
      pointer.lastScreenY = event.screenY;
      const dx = event.screenX - pointer.startScreenX;
      const dy = event.screenY - pointer.startScreenY;
      if (Math.hypot(dx, dy) > 7) pointer.moved = true;
      if (pointer.moved) document.body.classList.add('dragging');
      // Main polls OS cursor directly; intentionally no per-frame IPC here.
    });

    rootEl.addEventListener('pointerup', (event) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      pointer.lastScreenX = event.screenX;
      pointer.lastScreenY = event.screenY;
      try { rootEl.releasePointerCapture(event.pointerId); } catch {}
      api.dragEnd();
      releasePointerLocal(false);
    });

    rootEl.addEventListener('pointercancel', (event) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      api.dragEnd();
      releasePointerLocal(true);
    });

    rootEl.addEventListener('wheel', (event) => {
      if (onChip(event)) return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastWheelAt < 42) return;
      lastWheelAt = now;
      api.wheelResize(event.deltaY);
    }, { passive: false });

    stage.addEventListener('pointerenter', () => {
      const now = Date.now();
      if (now - lastHoverBlinkAt > 28000 && !pointer && Date.now() > state.angryUntil) {
        lastHoverBlinkAt = now;
        if (!state.settings.reducedMotion) fireInput('up');
      }
    });

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hideBubble();
      if (event.code === 'Space') { event.preventDefault(); doJump(); }
    });
  }

  function applyThemeVisual(mode) {
    state.theme = mode === 'dark' ? 'dark' : 'light';
    document.body.classList.toggle('theme-dark', state.theme === 'dark');
    if (rive && state.ready) fireNumberInput('light/dark', state.theme === 'dark' ? 1 : 0);
  }

  function bindIpc() {
    api.onSettings((settings) => {
      const oldStage = state.settings.petSize;
      const oldQuiet = state.settings.quietMode;
      const oldLang = state.settings.language;
      state.settings = { ...state.settings, ...settings };
      const m = state.settings.metrics || { width: settings.petSize, height: settings.petSize + 68, stageSize: settings.petSize, stageLeft: 0, topArea: 68 };
      document.documentElement.style.setProperty('--stage-size', `${m.stageSize}px`);
      document.documentElement.style.setProperty('--stage-left', `${m.stageLeft}px`);
      document.documentElement.style.setProperty('--window-w', `${m.width}px`);
      document.documentElement.style.setProperty('--top-area', `${m.topArea}px`);
      document.body.classList.toggle('reduced-motion', Boolean(state.settings.reducedMotion));
      if (oldStage !== state.settings.petSize) {
        // Synchronous backing-store resize + immediate draw prevents any stretched/blurry frame.
        resizeRiveNow();
        requestAnimationFrame(() => { resizeRiveNow(); reportBubbleRectNow(); }); // guarded no-op if backing already exact
      }
      if (!oldQuiet && state.settings.quietMode) tapTimes.length = 0;
      if (oldLang !== state.settings.language) lastLinePick.clear();
      refreshTopChips();
      refreshFocusChip();
    });
    api.onQuota((quota) => {
      state.quota = quota || { status: 'idle', windows: [] };
      renderQuotaChip();
    });
    api.onTheme(({ mode }) => applyThemeVisual(mode));
    api.onCommand(handleCommand);
    api.onGaze(({ direction }) => {
      state.lastGaze = direction;
      if (!direction || !state.settings.gazeFollow || state.settings.reducedMotion || state.renderPaused) return;
      if (pointer?.moved || Date.now() < state.angryUntil) return;
      if (Date.now() - (window.__lastGazeFire || 0) < 240) return;
      window.__lastGazeFire = Date.now();
      fireInput(direction, 250); // gaze transitions also emit statechange and hold via state grace
    });
    api.onFocus((focus) => {
      state.focus = focus;
      refreshFocusChip();
    });
  }

  async function initRive() {
    let readySent = false;
    const signalReady = () => {
      if (readySent) return;
      readySent = true;
      api.ready();
    };
    const safetyTimer = setTimeout(signalReady, 6500);

    try {
      if (!window.KimiRive) throw new Error('Rive runtime bundle missing');
      const { Rive, RuntimeLoader, Alignment, Fit } = window.KimiRive;
      const base = window.location.href;
      RuntimeLoader.setWasmUrl(new URL('./assets/rive.wasm', base).href);
      RuntimeLoader.setWasmFallbackUrl(new URL('./assets/rive_fallback.wasm', base).href);

      const response = await fetch(new URL('./assets/kimi_avatar_default.riv', base).href);
      if (!response.ok) throw new Error(`Rive asset HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();

      await new Promise((resolve, reject) => {
        const loadTimeout = setTimeout(() => reject(new Error('Rive load timeout')), 6000);
        const instance = new Rive({
          canvas,
          buffer,
          autoplay: false,
          fit: Fit.Contain,
          alignment: Alignment.Center,
          automaticallyHandleEvents: false,
          isTouchScrollEnabled: false,
          onLoad: () => {
            clearTimeout(loadTimeout);
            rive = instance;
            installFrameThrottle(instance);
            resizeRiveNow(true);
            instance.play(SM_NAME);
            state.mode = 'idle';
            setTimeout(resolve, 1400); // allow one-time initial entrance to finish cleanly before showing
          },
          onLoadError: (error) => {
            clearTimeout(loadTimeout);
            reject(new Error(String(error?.message || error || 'Rive load error')));
          },
        });
      });

      state.ready = true;
      state.fallback = false;
      canvas.classList.add('ready');
      document.body.classList.add('rive-ready');
      fireNumberInput('light/dark', state.theme === 'dark' ? 1 : 0);
      resizeObserver.observe(stage);
      state.lastAnimation = 'idle';
    } catch (error) {
      state.fallback = true;
      state.mode = 'fallback';
      api.logError(`Rive fallback active: ${error?.message || error}`);
      showBubble(tr('动画没加载起来，先让静态蓝球陪你', 'Animation failed — static ball mode for now'), 4200, true);
    } finally {
      clearTimeout(safetyTimer);
      signalReady();
    }
  }

  function scheduleIdleLoop() {
    const loop = () => {
      const delay = 28000 + Math.random() * 30000;
      setTimeout(() => {
        const canIdle = state.ready && !state.fallback && !state.renderPaused && !state.settings.reducedMotion && !document.hidden && !pointer && Date.now() > state.angryUntil && !state.settings.quietMode;
        if (canIdle) {
          const roll = Math.random();
          const triggers = ['shake', 'click_avator', 'change_to_kimi', 'change_to_k1'];
          if (roll < 0.58) {
            const trig = triggers[Math.floor(Math.random() * triggers.length)];
            fireInput(trig);
            state.lastAnimation = `idle-${trig}`;
          } else {
            doNap();
            state.lastAnimation = 'idle-nap';
          }
          if (Math.random() < 0.28 && !state.focus.active && Date.now() > state.angryUntil) showBubble(pickLine('idle'), 3600);
        }
        loop();
      }, delay);
    };
    loop();
  }

  async function bootstrap() {
    bindIpc();
    bindPointerInteractions();
    quotaChip.addEventListener('pointerdown', (event) => { event.stopPropagation(); });
    focusChip.addEventListener('pointerdown', (event) => { event.stopPropagation(); });
    quotaChip.addEventListener('click', (event) => {
      event.stopPropagation();
      api.quotaClick();
    });
    quotaToFocusBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      state.chipView = 'focus';
      refreshTopChips();
    });
    focusChip.addEventListener('click', () => {
      if (state.settings.workMode) {
        state.chipView = 'quota';
        refreshTopChips();
      }
    });
    refreshTopChips();
    scheduleIdleLoop();
    await initRive();

    if (api.isTestMode) {
      const measureBlueStats = () => {
        try {
          const ctx = canvas.getContext('2d');
          const w = canvas.width;
          const h = canvas.height;
          const data = ctx.getImageData(0, 0, w, h).data;
          let count = 0;
          let whiteCount = 0;
          for (let i = 0; i < data.length; i += 16) {
            if (data[i + 3] > 128 && data[i + 2] > data[i] + 20) count += 1;
            if (data[i + 3] > 220 && data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235) whiteCount += 1;
          }
          return { count: count * 4, white: whiteCount * 4 };
        } catch {
          return { count: -1, white: -1 };
        }
      };
      window.__kimiPetTest = {
        getRive: () => rive,
        snapshot: () => {
          const blue = measureBlueStats();
          return {
            ready: state.ready,
            fallback: state.fallback,
            mode: state.mode,
            smPlaying: Boolean(rive && rive.playingStateMachineNames.includes(SM_NAME)),
            playingAnimations: rive ? rive.playingAnimationNames.slice() : [],
            hostAnimating: Boolean(motionAnim && motionAnim.playState === 'running'),
            lastAnimation: state.lastAnimation,
            lastTrigger: state.lastTrigger,
            lastGaze: state.lastGaze,
            lastBubble: state.lastBubble,
            bubbleVisible: bubbleEl.classList.contains('visible'),
            bubbleOpacity: getComputedStyle(bubbleEl).opacity,
            canvasOpacity: getComputedStyle(canvas).opacity,
            focusText: state.focusText,
            focusChipVisible: !focusChip.hidden,
            focusTime: focusTime.textContent,
            themeDark: document.body.classList.contains('theme-dark'),
            quotaVisible: !quotaChip.hidden,
            quotaText: quotaChip.textContent.trim(),
            quotaLevel: quotaChip.dataset.level,
            chipView: state.chipView,
            focusChipShown: !focusChip.hidden,
            kimiWorkState: state.kimiWorkState,
            angryMood: Date.now() < state.angryUntil && document.body.classList.contains('angry-mood'),
            renderPaused: state.renderPaused,
            frameDeltaMs: rive && !state.renderPaused ? computeFrameDeltaMs() : 33,
            smStates: currentSmStates.slice(),
            hasNonCalmState: hasNonCalmState(),
            pixelRatioUsed: rive ? rive.canvasPixelRatio : null,
            drawStats: { ...drawCounter },
            renderClockMs: rive ? Math.round(rive.lastRenderTime || 0) : 0,
            recentDrawIntervals: recentDrawIntervals.slice(-300),
            clickCount: state.clickCount,
            bluePixels: blue.count,
            whitePixels: blue.white,
            canvasRect: { width: canvas.getBoundingClientRect().width, height: canvas.getBoundingClientRect().height },
            canvasBacking: { width: canvas.width, height: canvas.height, dpr: window.devicePixelRatio || 1 },
            activePointerId: pointer ? pointer.id : null,
            bodyClass: document.body.className,
          };
        },
        measureBubbles: (texts) => {
          const list = Array.isArray(texts) ? texts : [];
          const prevTransition = bubbleEl.style.transition;
          bubbleEl.style.transition = 'none';
          const results = list.map((raw) => {
            showBubble(String(raw), 5000, true);
            const br = bubbleEl.getBoundingClientRect();
            return {
              expected: String(raw).slice(0, 180),
              rendered: bubbleText.textContent,
              overflowY: bubbleText.scrollHeight > bubbleText.clientHeight + 1,
              overflowX: bubbleEl.scrollWidth > bubbleEl.clientWidth + 1,
              textHeight: bubbleText.clientHeight,
              top: br.top,
              bottom: br.bottom,
              width: br.width,
              windowW: window.innerWidth,
              topArea: (state.settings.metrics && state.settings.metrics.topArea) || 68,
            };
          });
          hideBubble();
          bubbleEl.style.transition = prevTransition;
          reportBubbleRectNow();
          return results;
        },
        action: (type) => {
          if (type === 'pat') triggerPat();
          else if (type === 'jump') doJump();
          else if (type === 'nap') doNap();
          else if (type === 'double') triggerDouble();
          else if (type === 'angry') { state.angryUntil = 0; nextAngryAllowedAt = 0; enterAngry(); }
          else if (type === 'shake') { fireInput('shake'); state.lastAnimation = 'shake'; }
          else if (type === 'kimi') { fireInput('change_to_kimi'); state.lastAnimation = 'change_to_kimi'; }
          else if (type === 'k1') { fireInput('change_to_k1'); state.lastAnimation = 'change_to_k1'; }
          return state.lastAnimation;
        },
      };
    }
  }

  window.addEventListener('error', (event) => api.logError(`window error: ${event.message}`));
  window.addEventListener('unhandledrejection', (event) => api.logError(`unhandled rejection: ${event.reason?.message || event.reason}`));
  bootstrap();
})();
