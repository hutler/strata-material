import { colorMask } from './color-mask.js';
import { profileNormals } from './normal-profile.js';
import { enhanceFacePits } from './face-pits.js';
import { legacyFine } from './model.js';
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const wrap = (n, size) => ((n % size) + size) % size;
const byte = (x) => Math.round(255 * clamp(x));
const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// Match opposite boundaries, fading the symmetric blend to zero inside each edge.
function tileImage(input, w, h) {
  const result = new Uint8ClampedArray(input);
  for (const horizontal of [true, false]) {
    const size = horizontal ? w : h;
    const lines = horizontal ? h : w;
    const band = Math.min(Math.ceil(size * 0.12), Math.floor(size / 2));
    for (let d = 0; d < band; d++) {
      const t = d / band;
      const weight = 0.5 * (1 - t * t * (3 - 2 * t));
      for (let line = 0; line < lines; line++) {
        const a = 4 * (horizontal ? line * w + d : d * w + line);
        const b = 4 * (horizontal ? line * w + size - 1 - d : (size - 1 - d) * w + line);
        for (let c = 0; c < 3; c++) {
          const delta = (result[b + c] - result[a + c]) * weight;
          result[a + c] += delta;
          result[b + c] -= delta;
        }
      }
    }
  }
  return result;
}

function blur(values, w, h, radius) {
  const tmp = new Float32Array(values.length);
  const output = new Float32Array(values.length);
  const count = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += values[y * w + wrap(k, w)];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / count;
      sum += values[y * w + wrap(x + radius + 1, w)] - values[y * w + wrap(x - radius, w)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += tmp[wrap(k, h) * w + x];
    for (let y = 0; y < h; y++) {
      output[y * w + x] = sum / count;
      sum += tmp[wrap(y + radius + 1, h) * w + x] - tmp[wrap(y - radius, h) * w + x];
    }
  }
  return output;
}

function luminance(data) {
  const values = new Float32Array(data.length / 4);
  for (let i = 0; i < values.length; i++) values[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  return values;
}

function rangeOf(values) {
  const bins = new Uint32Array(256);
  for (const value of values) bins[byte(value)]++;
  let low = 0,
    high = 255,
    count = 0;
  while (low < 255 && count + bins[low] <= values.length * 0.015) count += bins[low++];
  count = 0;
  while (high > low && count + bins[high] <= values.length * 0.015) count += bins[high--];
  const midpoint = (low + high) / 510;
  return { midpoint, scale: 1 / Math.max(0.1, (high - low) / 255) };
}

// Reconstruct a periodic height field from normal slopes by relaxing Poisson's
// equation on successively finer grids. Absolute height is indeterminate.
function integrate(px, py, w, h) {
  const cw = Math.ceil(w / 2),
    ch = Math.ceil(h / 2);
  let field = new Float32Array(w * h);
  if (Math.max(w, h) > 8) {
    const sx = new Float32Array(cw * ch),
      sy = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        for (let j = 0; j < 2; j++)
          for (let k = 0; k < 2; k++) {
            const p = Math.min(2 * y + j, h - 1) * w + Math.min(2 * x + k, w - 1);
            sx[y * cw + x] += px[p] * 0.5;
            sy[y * cw + x] += py[p] * 0.5;
          }
      }
    const coarse = integrate(sx, sy, cw, ch);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) field[y * w + x] = coarse[(y >> 1) * cw + (x >> 1)];
  }
  let next = new Float32Array(w * h);
  const div = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      div[i] = px[i] - px[y * w + wrap(x - 1, w)] + py[i] - py[wrap(y - 1, h) * w + x];
    }
  for (let iter = 0; iter < 14; iter++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        next[y * w + x] =
          0.25 *
          (field[y * w + wrap(x - 1, w)] +
            field[y * w + ((x + 1) % w)] +
            field[wrap(y - 1, h) * w + x] +
            field[((y + 1) % h) * w + x] -
            div[y * w + x]);
      }
    [field, next] = [next, field];
  }
  return field;
}

function grayImage(values) {
  const out = new Uint8ClampedArray(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    const p = i * 4;
    out[p] = out[p + 1] = out[p + 2] = byte(values[i]);
    out[p + 3] = 255;
  }
  return out;
}

export function generate({
  width: w,
  height: h,
  source,
  overrides = {},
  regionMask,
  settings: s,
  seamless = false,
}) {
  const count = w * h,
    out = {};
  const prep = (data) => (seamless ? tileImage(data, w, h) : new Uint8ClampedArray(data));
  const loaded = Object.fromEntries(Object.entries(overrides).map(([id, data]) => [id, prep(data)]));
  const base = loaded.base ?? prep(source);
  const raw = luminance(base);
  if (!loaded.base) {
    const shade = s.base.delight ? blur(raw, w, h, Math.max(2, Math.round(Math.min(w, h) / 20))) : null;
    const mid = rangeOf(raw).midpoint;
    for (let i = 0; i < count; i++) {
      const factor =
        Math.pow(2, s.base.exposure) *
        (shade ? Math.pow((mid + 0.04) / (shade[i] + 0.04), s.base.delight) : 1);
      for (let c = 0; c < 3; c++)
        base[i * 4 + c] = byte((raw[i] + (base[i * 4 + c] / 255 - raw[i]) * s.base.sat) * factor);
      base[i * 4 + 3] = 255;
    }
  }
  out.base = base;
  const lum = luminance(base),
    range = rangeOf(lum);
  const signal = lum.map((value) => (value - range.midpoint) * range.scale);
  const masks = (s.height.masks ?? []).map((mask, index) => {
    if (regionMask && index === s.normal.maskSlot - 1) {
      const pixels = seamless ? tileImage(regionMask, w, h) : regionMask;
      return { weights: Uint8Array.from({ length: count }, (_, i) => pixels[i * 4]), offset: mask.offset };
    }
    const forNormals = !loaded.normal && s.normal.profile && index === s.normal.maskSlot - 1;
    return mask.color && (forNormals || (!loaded.height && mask.offset !== 0))
      ? { weights: colorMask(base, mask), offset: mask.offset }
      : null;
  });
  let heights;
  if (loaded.height) heights = luminance(loaded.height);
  else {
    let estimate = signal;
    if (s.height.fromNormal && loaded.normal) {
      const nx = new Float32Array(count),
        ny = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const p = i * 4,
          nz = Math.max(0.15, loaded.normal[p + 2] / 127.5 - 1);
        nx[i] = -(loaded.normal[p] / 127.5 - 1) / nz;
        ny[i] = (loaded.normal[p + 1] / 127.5 - 1) / nz;
      }
      const field = integrate(nx, ny, w, h);
      let min = Infinity,
        max = -Infinity;
      for (const value of field) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
      estimate = field.map((v) => (v - (min + max) / 2) / Math.max(0.05, max - min));
    }
    const fineRadius = Math.max(1, Math.round(Math.min(w, h) / 160));
    const low = blur(estimate, w, h, fineRadius);
    const coarse = blur(low, w, h, fineRadius * 4);
    const fineGain = s.height.fine ?? legacyFine(s.height.detail ?? 0.5);
    const gain = s.height.contrast * (s.height.invert ? -1 : 1);
    const heightMasks = masks.filter(Boolean);
    heights = estimate.map((v, i) => {
      const relief =
        coarse[i] * (s.height.coarse ?? 1) +
        (low[i] - coarse[i]) * (s.height.medium ?? 1) +
        (v - low[i]) * fineGain;
      let height = clamp(0.5 + gain * relief);
      for (const { weights, offset } of heightMasks) height += offset * (weights[i] / 255);
      return clamp(height);
    });
  }
  out.height = grayImage(heights);
  const mortar = s.normal.profile && masks[s.normal.maskSlot - 1];
  const preparedNormal =
    loaded.normal ?? (mortar ? profileNormals(heights, mortar.weights, w, h, mortar.offset, s.normal) : null);
  const normal = preparedNormal ?? new Uint8ClampedArray(count * 4);
  if (mortar && !loaded.normal && s.normal.facePits > 0 && s.normal.strength > 0)
    enhanceFacePits(normal, base, mortar.weights, w, h, s.normal);
  const slopeX = new Float32Array(count),
    slopeY = new Float32Array(count);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        p = 4 * i;
      if (!preparedNormal) {
        const left = y * w + wrap(x - 1, w),
          right = y * w + ((x + 1) % w),
          up = wrap(y - 1, h) * w + x,
          down = ((y + 1) % h) * w + x;
        const nx =
          -0.5 *
          s.normal.strength *
          (heights[right] - heights[left] + s.normal.detail * (signal[right] - signal[left]));
        const ny =
          0.5 *
          s.normal.strength *
          (heights[down] - heights[up] + s.normal.detail * (signal[down] - signal[up]));
        const inv = 1 / Math.hypot(nx, ny, 1);
        normal[p] = byte(0.5 + 0.5 * nx * inv);
        normal[p + 1] = byte(0.5 + 0.5 * ny * inv);
        normal[p + 2] = byte(0.5 + 0.5 * inv);
        normal[p + 3] = 255;
      }
      slopeX[i] = normal[p] / 127.5 - 1;
      slopeY[i] = normal[p + 1] / 127.5 - 1;
      if (s.normal.dx) normal[p + 1] = 255 - normal[p + 1];
    }
  out.normal = normal;
  const surround = blur(heights, w, h, Math.round(s.ao.radius));
  const edge = new Float32Array(count),
    ao = new Float32Array(count),
    smooth = new Float32Array(count),
    metal = new Float32Array(count);
  const r = Math.round(s.edge.width);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const divergence =
        (slopeX[y * w + wrap(x + r, w)] -
          slopeX[y * w + wrap(x - r, w)] -
          slopeY[wrap(y + r, h) * w + x] +
          slopeY[wrap(y - r, h) * w + x]) *
        0.5;
      edge[i] = clamp(Math.max(0, divergence) * s.edge.gain);
      if (s.edge.invert) edge[i] = 1 - edge[i];
      const cavity =
        (slopeX[y * w + wrap(x - 1, w)] -
          slopeX[y * w + ((x + 1) % w)] +
          slopeY[((y + 1) % h) * w + x] -
          slopeY[wrap(y - 1, h) * w + x]) *
        0.5;
      ao[i] = clamp(1 - s.ao.strength * (Math.max(0, surround[i] - heights[i]) + 0.22 * Math.max(0, cavity)));
      smooth[i] = clamp(s.smooth.level + s.smooth.variation * signal[i]);
      if (s.smooth.invert) smooth[i] = 1 - smooth[i];
      metal[i] = s.metal.amount * clamp((lum[i] - s.metal.threshold) / s.metal.softness + 0.5);
    }
  for (const [id, values] of Object.entries({ edge, ao, smooth, metal }))
    out[id] = grayImage(loaded[id] ? luminance(loaded[id]) : values);
  return out;
}
