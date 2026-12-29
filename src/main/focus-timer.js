'use strict';

class FocusTimer {
  constructor({ onUpdate, onComplete }) {
    this.onUpdate = onUpdate;
    this.onComplete = onComplete;
    this.active = false;
    this.kind = 'focus';
    this.endsAt = 0;
    this.lastRemaining = -1;
    this.interval = null;
  }

  start(minutes, kind = 'focus') {
    this.stop(false);
    const safeMinutes = Math.max(1 / 60, Math.min(240, Number(minutes) || 25));
    this.kind = kind === 'break' ? 'break' : 'focus';
    this.endsAt = Date.now() + Math.round(safeMinutes * 60_000);
    this.active = true;
    this.lastRemaining = -1;
    this.tick();
    this.interval = setInterval(() => this.tick(), 250);
    return this.getState();
  }

  tick() {
    if (!this.active) return;
    const remainingSec = Math.max(0, Math.ceil((this.endsAt - Date.now()) / 1000));
    if (remainingSec <= 0) {
      const finishedKind = this.kind;
      this.stop(false);
      this.onComplete?.({ kind: finishedKind });
      return;
    }
    if (remainingSec !== this.lastRemaining) {
      this.lastRemaining = remainingSec;
      this.onUpdate?.(this.getState());
    }
  }

  stop(emit = true) {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.active = false;
    this.endsAt = 0;
    this.lastRemaining = -1;
    if (emit) this.onUpdate?.(this.getState());
  }

  getState() {
    const remainingSec = this.active ? Math.max(0, Math.ceil((this.endsAt - Date.now()) / 1000)) : 0;
    return { active: this.active, kind: this.kind, remainingSec };
  }

  dispose() {
    this.stop(false);
  }
}

module.exports = { FocusTimer };
