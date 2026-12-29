'use strict';

const TOP_AREA = 68;
const MIN_BUBBLE_WIDTH = 248; // wide enough for a full 48-char custom line in 3 lines
const MIN_SIZE = 64;
const MAX_SIZE = 440;

function clampSize(petSize) {
  const value = Number(petSize);
  if (!Number.isFinite(value)) return 210;
  return Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, value)));
}

function outerSizeFor(petSize) {
  const size = clampSize(petSize);
  return { width: Math.max(size, MIN_BUBBLE_WIDTH), height: size + TOP_AREA };
}

function windowMetrics(petSize) {
  const stageSize = clampSize(petSize);
  const { width, height } = outerSizeFor(stageSize);
  return { width, height, stageSize, stageLeft: (width - stageSize) / 2, topArea: TOP_AREA };
}

function defaultPosition(workArea, petSize) {
  const { width, height } = outerSizeFor(petSize);
  return {
    x: Math.round(workArea.x + workArea.width - width - 28),
    y: Math.round(workArea.y + workArea.height - height - 24),
  };
}

function intersectionArea(a, b) {
  const w = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return w * h;
}

function pickWorkArea(x, y, width, height, workAreas) {
  if (!Array.isArray(workAreas) || workAreas.length === 0) {
    return { x: 0, y: 0, width: 1920, height: 1080 };
  }
  const rect = { x, y, width, height };
  let best = null;
  let bestOverlap = 0;
  for (const area of workAreas) {
    const overlap = intersectionArea(rect, area);
    if (overlap > bestOverlap) {
      best = area;
      bestOverlap = overlap;
    }
  }
  if (best) return best;
  const cx = x + width / 2;
  const cy = y + height / 2;
  return workAreas.reduce((nearest, area) => {
    const distance = Math.hypot(cx - (area.x + area.width / 2), cy - (area.y + area.height / 2));
    return distance < nearest.distance ? { area, distance } : nearest;
  }, { area: workAreas[0], distance: Infinity }).area;
}

function clampPosition(x, y, petSize, workAreas) {
  const { width, height } = outerSizeFor(petSize);
  const safeX = Number.isFinite(x) ? Math.round(x) : 0;
  const safeY = Number.isFinite(y) ? Math.round(y) : 0;
  const area = pickWorkArea(safeX, safeY, width, height, workAreas);
  return {
    x: Math.max(area.x, Math.min(area.x + area.width - width, safeX)),
    y: Math.max(area.y, Math.min(area.y + area.height - height, safeY)),
  };
}

// Chase-specific clamp: constrain the VISIBLE BALL BODY to full display bounds
// (including screen top edge & taskbar area), NOT the transparent bubble margins.
// Lets ball center reach stopDist+2 for ANY cursor position on any monitor, and
// callers pass all display bounds (or prevPos) so cross-monitor chasing never teleports.
// Continuous chase clamp: projects onto the convex union bounding box of the supplied
// display bounds so cross-monitor travel never yanks the ball onto one monitor in a frame.
// When prevPos (ball's current real window origin) is outside that allowed box (e.g. crossing
// a gap toward a target display), return the small step unclamped so travel is strictly smooth.
function clampChaseWindowPosition(x, y, petSize, displayBoundsList, prevPos = null) {
  const size = clampSize(petSize);
  const { width } = outerSizeFor(size);
  const safeX = Number.isFinite(x) ? x : 0; // keep subpixel float; applyLogicalPosition rounds at OS submit
  const safeY = Number.isFinite(y) ? y : 0;
  const list = (Array.isArray(displayBoundsList) ? displayBoundsList : []).filter((a) => a && Number.isFinite(a.x) && Number.isFinite(a.y) && a.width > 0 && a.height > 0);
  if (!list.length) return { x: safeX, y: safeY };
  const ux0 = Math.min(...list.map((a) => a.x));
  const uy0 = Math.min(...list.map((a) => a.y));
  const ux1 = Math.max(...list.map((a) => a.x + a.width));
  const uy1 = Math.max(...list.map((a) => a.y + a.height));
  // Cap margin so even diagonal corner distance sqrt(2)*r <= stopDist (always reaches stop threshold).
  const r = Math.min(size * 0.32, chaseStopDistance(size) / Math.SQRT2);
  const cxOff = width / 2;
  const cyOff = TOP_AREA + size / 2;
  const minX = Math.round(ux0 + r - cxOff);
  const maxX = Math.max(minX, Math.round(ux1 - r - cxOff));
  const minY = Math.round(uy0 + r - cyOff);
  const maxY = Math.max(minY, Math.round(uy1 - r - cyOff));
  if (prevPos && Number.isFinite(prevPos.x) && Number.isFinite(prevPos.y)) {
    const inside = prevPos.x >= minX - 1 && prevPos.x <= maxX + 1 && prevPos.y >= minY - 1 && prevPos.y <= maxY + 1;
    if (!inside) return { x: safeX, y: safeY };
  }
  return {
    x: Math.max(minX, Math.min(maxX, safeX)),
    y: Math.max(minY, Math.min(maxY, safeY)),
  };
}

function ballCenter(bounds, petSize) {
  const stage = clampSize(petSize || bounds.width);
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + TOP_AREA + stage / 2,
  };
}

// Canvas box is 1.3x the stage square, centered on the stage center, so the
// official Fit.Contain ball occupies ~2/3 of the stage (matching fallback SVG).
const CANVAS_BOX_RATIO = 1.3;

// HRGN (SetWindowRgn / setShape) is a hard binary window clip. It must NEVER
// intersect visible pixels (core body, outer glow, native shake lean, or hop).
// We therefore compute a generous rounded-rect envelope enclosing every animated
// position rather than a tight circle around the idle body.
function computeShapeEnvelope(petSize) {
  const metrics = windowMetrics(petSize);
  const stage = metrics.stageSize;
  const cx = metrics.width / 2;
  const cy = metrics.topArea + stage / 2;
  const hopMax = Math.min(36, Math.max(8, stage * 0.2));
  const halfW = Math.min(metrics.width / 2, Math.ceil(stage * 0.47 + 16));
  const yUp = Math.ceil(stage * 0.34 + hopMax + 16);
  const left = Math.max(0, Math.floor(cx - halfW));
  const right = Math.min(metrics.width, Math.ceil(cx + halfW));
  const top = Math.max(0, Math.floor(cy - yUp));
  // Extend to the very bottom of the window: window bounds already clip there,
  // so the bottom edge of HRGN can never cut a visible pixel.
  const bottom = metrics.height;
  // Small corner radius ONLY at the top (well above ball even during hop).
  const corner = Math.max(6, Math.min(20, (right - left) * 0.2, (bottom - top) * 0.18));
  return { left, right, top, bottom, corner, cx };
}

function computeWindowShape(petSize, bubbleRect = null) {
  const env = computeShapeEnvelope(petSize);
  const metrics = windowMetrics(petSize);
  const strips = 64;
  const { left, right, top, bottom, corner, cx } = env;
  const spanAt = (y) => {
    const clampedY = Math.max(top, Math.min(bottom, y));
    const topD = corner - (clampedY - top);
    if (topD <= 0) return (right - left) / 2;
    const half = (right - left) / 2 - corner + Math.sqrt(Math.max(0, corner * corner - topD * topD));
    return Math.max(0, half);
  };
  const rects = [];
  const totalH = bottom - top;
  for (let i = 0; i < strips && totalH > 0; i += 1) {
    const y0 = top + (totalH * i) / strips;
    const y1 = top + (totalH * (i + 1)) / strips;
    const half = Math.min(spanAt(y0), spanAt(y1));
    const x0 = Math.max(left, Math.floor(cx - half));
    const x1 = Math.min(right, Math.ceil(cx + half));
    const iy = Math.max(0, Math.floor(y0));
    const ib = i === strips - 1 ? metrics.height : Math.min(metrics.height, Math.ceil(y1));
    if (x1 - x0 >= 1 && ib - iy >= 1) rects.push({ x: x0, y: iy, width: x1 - x0, height: ib - iy });
  }

  if (bubbleRect && Number.isFinite(bubbleRect.x) && Number.isFinite(bubbleRect.y) && bubbleRect.width > 4 && bubbleRect.height > 4) {
    const x = Math.max(0, Math.floor(bubbleRect.x) - 3);
    const y = Math.max(0, Math.floor(bubbleRect.y) - 3);
    const right = Math.min(metrics.width, Math.ceil(bubbleRect.x + bubbleRect.width) + 3);
    // Cover full .bubble::after tail (bottom:-5px plus border) with margin; no external shadow exists to leak.
    const bottom = Math.min(metrics.topArea, Math.ceil(bubbleRect.y + bubbleRect.height) + 7);
    if (right - x > 2 && bottom - y > 2) rects.push({ x, y, width: right - x, height: bottom - y });
  }

  return rects;
}

function gazeDirection(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 1) return null;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  const sectors = [
    [22.5, 'right'],
    [67.5, 'lower_right'],
    [112.5, 'down'],
    [157.5, 'lower_left'],
    [202.5, 'left'],
    [247.5, 'upper_left'],
    [292.5, 'up'],
    [337.5, 'upper_right'],
  ];
  for (const [limit, name] of sectors) {
    if (deg < limit) return name;
  }
  return 'right';
}

function computeReleaseVelocity(samples) {
  const zero = { vx: 0, vy: 0 };
  if (!Array.isArray(samples) || samples.length < 2) return zero;
  const last = samples[samples.length - 1];
  const previous = samples[samples.length - 2];
  if (last.t - previous.t > 85) return zero;
  const recent = samples.filter((sample) => sample.t >= last.t - 105);
  if (recent.length < 2) return zero;
  const first = recent[0];
  const dt = last.t - first.t;
  if (dt < 14) return zero;
  return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
}

// Chase stopping distance from ball center to cursor. Deliberately close so the
// follow behavior is visible (ball radius is ~0.335 * petSize with the 1.3x canvas).
function chaseStopDistance(petSize) {
  const size = clampSize(petSize);
  return Math.round(Math.max(32, Math.min(162, size * 0.34 + 10)));
}

// Max chase speed in px/s: smaller ball = faster and zippier. Strictly decreasing.
function chaseSpeedFor(petSize) {
  const size = clampSize(petSize);
  return Math.round(Math.max(340, Math.min(1900, 900 * Math.pow(150 / size, 0.85))));
}

module.exports = {
  TOP_AREA,
  MIN_BUBBLE_WIDTH,
  MIN_SIZE,
  MAX_SIZE,
  CANVAS_BOX_RATIO,
  computeShapeEnvelope,
  clampSize,
  outerSizeFor,
  windowMetrics,
  defaultPosition,
  clampPosition,
  clampChaseWindowPosition,
  ballCenter,
  computeWindowShape,
  chaseStopDistance,
  chaseSpeedFor,
  gazeDirection,
  computeReleaseVelocity,
};
