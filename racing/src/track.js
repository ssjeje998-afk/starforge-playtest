// track.js — Sunset Coast Circuit. Pure math, no Phaser.
export const WORLD_W = 3600;
export const WORLD_H = 2400;
export const HALF_WIDTH = 95;
export const RUNOFF = 150;

// Closed-loop control points (clockwise). s = 0 sits on the start/finish
// straight at the second point, so the grid forms behind the line.
export const CONTROL_POINTS = [
  [480, 1950],
  [1400, 1950],
  [2350, 1930],
  [2950, 1820],
  [3220, 1520],
  [3250, 1150],
  [3180, 800],
  [3000, 580],
  [2760, 420],
  [2520, 350],
  [2280, 420],
  [2060, 580],
  [1700, 560],
  [1350, 760],
  [1000, 560],
  [680, 640],
  [430, 900],
  [330, 1300],
  [380, 1680],
  [400, 1850],
];

export const NITRO_PAD_FRACTIONS = [0.1, 0.3, 0.52, 0.7, 0.88];
export const NITRO_PAD_LATERAL = [-45, 45, -50, 40, 0];
// Nitro-pad pickup zone. ONE definition, used by race logic AND the
// 3D pad mesh — what you see glowing is what you collect.
export const PAD_HALF_LEN = 34;
export const PAD_HALF_WID = 60;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

// Sample the closed spline; s = 0 is the start/finish line.
export function buildTrack(samplesPerSegment = 48) {
  const pts = CONTROL_POINTS;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let k = 0; k < samplesPerSegment; k++) {
      raw.push(catmullRom(p0, p1, p2, p3, k / samplesPerSegment));
    }
  }
  // raw starts at CONTROL_POINTS[0]; rotate so it starts at CONTROL_POINTS[1].
  const startIdx = samplesPerSegment;
  const ordered = raw.slice(startIdx).concat(raw.slice(0, startIdx));
  const xs = [];
  const ys = [];
  const dist = [0];
  for (let i = 0; i < ordered.length; i++) {
    const [x, y] = ordered[i];
    xs.push(x);
    ys.push(y);
    if (i > 0) {
      const dx = x - xs[i - 1];
      const dy = y - ys[i - 1];
      dist.push(dist[i - 1] + Math.hypot(dx, dy));
    }
  }
  const total = dist[dist.length - 1] + Math.hypot(xs[0] - xs[xs.length - 1], ys[0] - ys[ys.length - 1]);
  return { xs, ys, dist, total, count: xs.length };
}

export function trackPointAt(track, s) {
  const { xs, ys, dist, total, count } = track;
  let x = ((s % total) + total) % total;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= x) lo = mid;
    else hi = mid;
  }
  const i0 = lo;
  const i1 = (lo + 1) % count;
  const segLen = i1 === 0 ? total - dist[i0] : dist[i1] - dist[i0];
  const f = segLen > 0 ? (x - dist[i0]) / segLen : 0;
  const px = xs[i0] + (xs[i1] - xs[i0]) * f;
  const py = ys[i0] + (ys[i1] - ys[i0]) * f;
  // Tangent from a wider window so the heading is smooth.
  const a = trackPointRaw(track, x - 30);
  const b = trackPointRaw(track, x + 30);
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return { x: px, y: py, angle, s: x };
}

function trackPointRaw(track, s) {
  const { xs, ys, dist, total, count } = track;
  let x = ((s % total) + total) % total;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= x) lo = mid;
    else hi = mid;
  }
  const i0 = lo;
  const i1 = (lo + 1) % count;
  const segLen = i1 === 0 ? total - dist[i0] : dist[i1] - dist[i0];
  const f = segLen > 0 ? (x - dist[i0]) / segLen : 0;
  return [xs[i0] + (xs[i1] - xs[i0]) * f, ys[i0] + (ys[i1] - ys[i0]) * f];
}

// Signed curvature (1/px) at distance s: positive = turning left.
export function trackCurvatureAt(track, s) {
  const a1 = trackPointAt(track, s - 45).angle;
  const a2 = trackPointAt(track, s + 45).angle;
  let d = a2 - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d / 90;
}

// Ideal racing line lateral offset: cut to the inside of a corner.
export function idealLineAt(track, s) {
  const c = trackCurvatureAt(track, s);
  return Math.max(-55, Math.min(55, -c * 9000));
}

// On-road obstacles (2026-12-03): cones and rocks that force dodging.
// Placed off the ideal line so there is always a clear path around them;
// clusters block one side and force a wide move to the other.
export const OBSTACLES = [
  [0.06, -30, 17, 0], [0.15, 35, 22, 1],
  [0.24, -50, 17, 0], [0.24, -30, 17, 0],
  [0.36, 28, 22, 1], [0.45, 20, 17, 0], [0.45, 40, 17, 0],
  [0.58, -60, 22, 1], [0.64, -30, 17, 0], [0.64, -10, 17, 0], [0.64, 10, 17, 0],
  [0.78, 32, 22, 1], [0.95, 50, 17, 0], [0.95, 70, 17, 0],
];
export function obstacles(track) {
  return OBSTACLES.map(([f, d, r, k]) => ({ s: f * track.total, d, r, k }));
}

export function nitroPads(track) {
  return NITRO_PAD_FRACTIONS.map((frac, i) => ({
    s: frac * track.total,
    d: NITRO_PAD_LATERAL[i],
    hit: false,
  }));
}

// Max cornering speed (px/s) from lateral grip; straights cap at baseMax.
export function cornerSpeedLimit(track, s, baseMax) {
  const c = Math.abs(trackCurvatureAt(track, s));
  if (c < 0.0004) return baseMax;
  return Math.min(baseMax, Math.sqrt(750 / c));
}

export function wrapDelta(a, b, total) {
  let d = a - b;
  while (d > total / 2) d -= total;
  while (d < -total / 2) d += total;
  return d;
}
