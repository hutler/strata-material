// Periodic, separable Gaussian convolution of scalar data. Pad one scanline
// at a time to avoid modulo operations in the inner kernel loop.
export function gaussian(values, w, h, sigma) {
  if (sigma < 0.2) return values;
  const radius = Math.ceil(3 * sigma);
  const kernel = Float64Array.from({ length: 2 * radius + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - radius) / sigma) ** 2),
  );
  const total = kernel.reduce((a, b) => a + b, 0);
  for (let i = 0; i < kernel.length; i++) kernel[i] /= total;
  const line = new Float32Array(Math.max(w, h) + 2 * radius);
  function pass(input, size, lines, stride, step) {
    const out = new Float32Array(values.length);
    for (let j = 0; j < lines; j++) {
      const start = j * step;
      for (let i = -radius; i < size + radius; i++)
        line[i + radius] = input[start + (((i % size) + size) % size) * stride];
      for (let i = 0; i < size; i++) {
        let sum = 0;
        for (let k = 0; k < kernel.length; k++) sum += line[i + k] * kernel[k];
        out[start + i * stride] = sum;
      }
    }
    return out;
  }
  return pass(pass(values, w, h, 1, w), h, w, w, 1);
}

export function profileNormals(height, weights, w, h, offset, settings) {
  const scale = Math.max(w, h) / 1024;
  const mask = Float32Array.from(weights, (v) => v / 255);
  // A Gaussian-blurred step crosses from 10% to 90% across ~2.56 sigma.
  const bevel = gaussian(mask, w, h, (settings.bevel * scale) / 2.563);
  const mortar = gaussian(mask, w, h, Math.sqrt(1.5) * scale);
  const coarse = gaussian(height, w, h, 3 * scale);
  const middle = gaussian(height, w, h, scale);
  const field = new Float32Array(w * h);
  for (let i = 0; i < field.length; i++) {
    const m = mortar[i];
    const chips = settings.faceChips + (settings.mortarChips - settings.faceChips) * m;
    const grain = settings.faceGrain + (settings.mortarGrain - settings.faceGrain) * m;
    field[i] =
      0.4 * coarse[i] +
      1.25 * offset * bevel[i] +
      chips * (middle[i] - coarse[i]) +
      grain * (height[i] - middle[i]);
  }
  const out = new Uint8ClampedArray(w * h * 4);
  const gain = (settings.strength * scale) / 32;
  // Scharr derivatives give smooth diagonal slopes at chipped edges.
  for (let y = 0; y < h; y++) {
    const top = ((y + h - 1) % h) * w,
      mid = y * w,
      bottom = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const l = (x + w - 1) % w,
        r = (x + 1) % w;
      const nx =
        -gain *
        (3 * (field[top + r] - field[top + l]) +
          10 * (field[mid + r] - field[mid + l]) +
          3 * (field[bottom + r] - field[bottom + l]));
      const ny =
        gain *
        (3 * (field[bottom + l] - field[top + l]) +
          10 * (field[bottom + x] - field[top + x]) +
          3 * (field[bottom + r] - field[top + r]));
      const inv = 1 / Math.hypot(nx, ny, 1),
        p = 4 * (mid + x);
      out[p] = 127.5 * (1 + nx * inv);
      out[p + 1] = 127.5 * (1 + ny * inv);
      out[p + 2] = 127.5 * (1 + inv);
      out[p + 3] = 255;
    }
  }
  return out;
}

export function angularError(normal, reference, directX = false) {
  if (normal.length !== reference.length) throw Error('Размеры сравниваемых карт различаются.');
  let sum = 0,
    steepSum = 0,
    steepCount = 0;
  const cutoff = Math.cos((20 * Math.PI) / 180),
    sign = directX ? -1 : 1;
  for (let p = 0; p < normal.length; p += 4) {
    const x = normal[p] - 127.5,
      y = (normal[p + 1] - 127.5) * sign,
      z = normal[p + 2] - 127.5;
    const a = reference[p] - 127.5,
      b = reference[p + 1] - 127.5,
      c = reference[p + 2] - 127.5;
    const len = Math.sqrt(a * a + b * b + c * c);
    const cosine = (x * a + y * b + z * c) / (Math.sqrt(x * x + y * y + z * z) * len);
    const angle = Math.acos(Math.max(-1, Math.min(1, cosine)));
    sum += angle;
    if (c / len <= cutoff) {
      steepSum += angle;
      steepCount++;
    }
  }
  return {
    mean: ((sum / (normal.length / 4)) * 180) / Math.PI,
    steep: steepCount ? ((steepSum / steepCount) * 180) / Math.PI : null,
  };
}
