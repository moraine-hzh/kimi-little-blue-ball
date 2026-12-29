'use strict';

const { computeReleaseVelocity } = require('./geometry');

/**
 * Pure position tracker for smooth position-only dragging.
 * Keeps logical bounds in main, deduplicates unchanged coordinates, and never
 * rewrites width/height or re-submits a corrective position at drag release.
 */
class DragTracker {
  constructor(startCursor, startBounds, now = Date.now()) {
    this.startCursor = { x: startCursor.x, y: startCursor.y };
    this.startBounds = { x: startBounds.x, y: startBounds.y, width: startBounds.width, height: startBounds.height };
    this.logicalBounds = { ...this.startBounds };
    this.lastSubmitted = { x: Math.round(startBounds.x), y: Math.round(startBounds.y) };
    this.samples = [{ x: startCursor.x, y: startCursor.y, t: now }];
    this.moved = false;
    this.submittedCount = 0;
  }

  sample(cursor, now = Date.now()) {
    const dx = cursor.x - this.startCursor.x;
    const dy = cursor.y - this.startCursor.y;
    if (Math.hypot(dx, dy) > 5) this.moved = true;
    this.samples.push({ x: cursor.x, y: cursor.y, t: now });
    const cutoff = now - 220;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) this.samples.shift();
    return this.applyTarget(this.startBounds.x + dx, this.startBounds.y + dy);
  }

  applyTarget(targetX, targetY) {
    const x = Math.round(targetX);
    const y = Math.round(targetY);
    if (x === this.lastSubmitted.x && y === this.lastSubmitted.y) return { submitted: false, moved: this.moved };
    this.lastSubmitted = { x, y };
    this.logicalBounds.x = x;
    this.logicalBounds.y = y;
    this.submittedCount += 1;
    return { submitted: true, x, y, moved: this.moved };
  }

  finish(cursor, now = Date.now()) {
    const lastCursorSample = this.samples[this.samples.length - 1];
    let finalSampleApplied = false;
    if (!lastCursorSample || lastCursorSample.x !== cursor.x || lastCursorSample.y !== cursor.y || now - lastCursorSample.t >= 8) {
      const result = this.sample(cursor, now);
      finalSampleApplied = result.submitted;
    }
    return {
      moved: this.moved,
      velocity: this.moved ? computeReleaseVelocity(this.samples) : { vx: 0, vy: 0 },
      logicalBounds: { ...this.logicalBounds },
      finalSampleApplied,
      submittedCount: this.submittedCount,
    };
  }
}

module.exports = { DragTracker };
