import { gaussian } from './normal-profile.js';

const wrap = (v, size) => ((v % size) + size) % size;
const unit = (v) => Math.max(0, Math.min(1, v));

// Sobel slopes in OpenGL tangent coordinates. Periodic sampling matches the height engine.
function slopes(field, w, h) {
  const dx = new Float32Array(field.length),
    dy = new Float32Array(field.length);
  for (let y = 0; y < h; y++) {
    const top = wrap(y - 1, h) * w,
      row = y * w,
      bottom = wrap(y + 1, h) * w;
    for (let x = 0; x < w; x++) {
      const l = wrap(x - 1, w),
        r = wrap(x + 1, w);
      dx[row + x] =
        -(
          field[top + r] -
          field[top + l] +
          2 * (field[row + r] - field[row + l]) +
          field[bottom + r] -
          field[bottom + l]
        ) / 8;
      dy[row + x] =
        (field[bottom + l] -
          field[top + l] +
          2 * (field[bottom + x] - field[top + x]) +
          field[bottom + r] -
          field[top + r]) /
        8;
    }
  }
  return { dx, dy };
}

function exposureDirection(logLuma, coarse, weights, w, h, scale) {
  const face = Float32Array.from(weights, (v) => 1 - v / 255);
  const { dx, dy } = slopes(gaussian(face, w, h, 1.7 * scale), w, h);
  const photo = gaussian(logLuma, w, h, scale);
  let x = 0,
    y = 0,
    support = 0;
  for (let i = 0; i < face.length; i++) {
    const slope = Math.hypot(dx[i], dy[i]);
    if (weights[i] >= 90 || slope * scale <= 0.03) continue;
    const residual = photo[i] - coarse[i];
    x += dx[i] * residual;
    y += dy[i] * residual;
    support += slope * Math.abs(residual);
  }
  const length = Math.hypot(x, y);
  return support && length / support >= 0.08 ? { x: x / length, y: y / length } : null;
}

// A truncated Euclidean distance transform keeps the selected material and its
// entire bevel byte-identical, including seams that cross the texture boundary.
function faceInterior(weights, w, h, inner, fade) {
  const radius = Math.ceil(inner + fade),
    horizontal = new Float32Array(weights.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let distance = radius + 1;
    for (let x = -radius; x < w; x++) {
      distance = weights[row + wrap(x, w)] >= 32 ? 0 : Math.min(distance + 1, radius + 1);
      if (x >= 0) horizontal[row + x] = distance * distance;
    }
    distance = radius + 1;
    for (let x = w + radius - 1; x >= 0; x--) {
      distance = weights[row + wrap(x, w)] >= 32 ? 0 : Math.min(distance + 1, radius + 1);
      if (x < w) horizontal[row + x] = Math.min(horizontal[row + x], distance * distance);
    }
  }
  const guard = new Float32Array(weights.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let squared = (radius + 1) ** 2;
      for (let k = -radius; k <= radius; k++)
        squared = Math.min(squared, k * k + horizontal[wrap(y + k, h) * w + x]);
      guard[y * w + x] = unit((Math.sqrt(squared) - inner) / fade);
    }
  return guard;
}

// Require a core several pixels across. A sharp speck alone is insufficient.
function pitSupport(coarse, middle, w, h, scale) {
  const radius = Math.max(1, Math.round(3 * scale));
  const seed = coarse.map((v, i) => v - middle[i]);
  const horizontal = new Float32Array(seed.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let peak = -Infinity;
      for (let k = -radius; k <= radius; k++) peak = Math.max(peak, seed[y * w + wrap(x + k, w)]);
      horizontal[y * w + x] = peak;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let peak = -Infinity;
      for (let k = -radius; k <= radius; k++) peak = Math.max(peak, horizontal[wrap(y + k, h) * w + x]);
      const t = unit((peak - 0.1) / 0.06);
      seed[y * w + x] = t * t * (3 - 2 * t);
    }
  return gaussian(seed, w, h, 0.7 * scale);
}

function bilinear(field, w, h, x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = x - ix,
    v = y - iy;
  const l = wrap(ix, w),
    r = wrap(ix + 1, w),
    top = wrap(iy, h) * w,
    bottom = wrap(iy + 1, h) * w;
  return (
    (1 - v) * ((1 - u) * field[top + l] + u * field[top + r]) +
    v * ((1 - u) * field[bottom + l] + u * field[bottom + r])
  );
}

export function enhanceFacePits(normal, base, weights, w, h, settings) {
  const scale = Math.max(w, h) / 1024,
    logLuma = new Float32Array(w * h);
  for (let i = 0; i < logLuma.length; i++) {
    const p = 4 * i;
    logLuma[i] = Math.log(0.012 + (0.2126 * base[p] + 0.7152 * base[p + 1] + 0.0722 * base[p + 2]) / 255);
  }
  const coarse = gaussian(logLuma, w, h, 5 * scale);
  const light = exposureDirection(logLuma, coarse, weights, w, h, scale);
  if (!light) return;
  const guard = faceInterior(weights, w, h, Math.max(6, 2 * settings.bevel) * scale, 3 * scale);
  const support = pitSupport(coarse, gaussian(logLuma, w, h, 1.4 * scale), w, h, scale);
  const fine = gaussian(logLuma, w, h, 0.8 * scale);
  const dark = gaussian(
    coarse.map((v, i) => Math.max(0, v - fine[i] - 0.085)),
    w,
    h,
    0.7 * scale,
  );
  // The dark lip in the photograph is offset from the centre of the depression.
  const bowl = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      bowl[y * w + x] =
        -guard[y * w + x] * bilinear(dark, w, h, x + 2 * scale * light.x, y - 2 * scale * light.y);
    }
  const { dx, dy } = slopes(bowl, w, h);
  const gain = settings.facePits * settings.strength * 0.5;
  for (let i = 0; i < guard.length; i++) {
    const strength = gain * support[i] * guard[i];
    if (!strength || !(dark[i] || dx[i] || dy[i])) continue;
    const p = 4 * i,
      nz = Math.max(1, normal[p + 2] - 127.5);
    const nx = (normal[p] - 127.5) / nz + strength * (scale * dx[i] - dark[i] * light.x);
    const ny = (normal[p + 1] - 127.5) / nz + strength * (scale * dy[i] - dark[i] * light.y);
    const z = 1 / Math.hypot(nx, ny, 1);
    normal[p] = 127.5 * (1 + nx * z);
    normal[p + 1] = 127.5 * (1 + ny * z);
    normal[p + 2] = 127.5 * (1 + z);
  }
}
