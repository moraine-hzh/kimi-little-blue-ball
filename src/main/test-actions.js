'use strict';

// Test-only action handlers. Only loaded and invoked when TEST_MODE is true in main.js,
// and excluded from production app.asar by scripts/build-windows.mjs.

async function runTestAction(h, action, payload = {}) {
  switch (action) {
    case 'menu-template': return h.menuTemplate();
    case 'net-fetch-probe': return h.netFetchProbe(payload.url, payload.headers);
    case 'quota-bubble-preview': return h.quotaBubblePreview(payload);
    case 'set-language': return h.setLanguage(payload.language === 'en' ? 'en' : 'zh');
    case 'default-language': return h.defaultLanguage();
    case 'toggle-language': return h.switchLanguage(payload.language);
    case 'about-preview': return h.aboutPreview();
    case 'pick-line': return h.pickLine(String(payload.kind || 'click'));
    case 'click-menu-item': return h.clickMenuItem(String(payload.label || ''), payload.checked);
    case 'click-theme-direct': return h.switchTheme(payload.mode);
    case 'show': return h.showPet();
    case 'hide': return h.hidePet();
    case 'focus-short': return h.focusShort(Number(payload.seconds) || 2);
    case 'set-cursor': return h.setCursor(payload.x, payload.y);
    case 'play-cursor-path': return h.playCursorPath(payload.points, payload.stepMs);
    case 'reset-interaction-flags': return h.resetInteractionFlags();
    case 'set-menu-open': return h.setMenuOpen(Boolean(payload.open));
    case 'force-bubble-text': return h.forceBubble(String(payload.text || ''), Number(payload.duration) || 4000);
    case 'simulate-stale-menu-flag': return h.simulateStaleMenuFlag(Number(payload.ageMs) || 10000);
    case 'set-position': return h.setPosition(Number(payload.x), Number(payload.y));
    case 'work-mode': return h.setWorkMode(Boolean(payload.enabled), Boolean(payload.silent));
    case 'simulate-kimi-hook': return h.simulateHook(String(payload.event || ''), payload.data || {});
    case 'prune-work-sessions': return h.pruneWorkSessions(Number(payload.advanceMs) || 0);
    case 'reset-work-bubble-cooldown': return h.resetWorkBubbleCooldown();
    case 'reset-quota-cooldown': return h.resetQuotaCooldown();
    case 'refresh-quota': return h.refreshQuota();
    case 'set-quota-state': return h.setQuotaState(payload);
    case 'bridge-secret-for-test': return h.bridgeSecret();
    default: throw new Error(`Unknown test action: ${action}`);
  }
}

module.exports = { runTestAction };
