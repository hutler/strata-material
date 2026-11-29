// Compare opponent colour differences more strongly than brightness. Mortar can
// stay selected across mild shadows while reddish bricks of similar value fall outside.
export function colorMask(rgba, { color, tolerance }) {
  const mask = new Uint8Array(rgba.length / 4);
  if (!color) return mask;
  const rgb = Number.parseInt(color.slice(1), 16);
  const r = rgb >> 16,
    g = (rgb >> 8) & 255,
    b = rgb & 255;
  const outer = tolerance * tolerance,
    inner = outer * 0.2;
  for (let i = 0; i < mask.length; i++) {
    const dr = rgba[4 * i] - r,
      dg = rgba[4 * i + 1] - g,
      db = rgba[4 * i + 2] - b;
    const y = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
    const distance = 0.22 * y * y + 0.95 * (dr - dg) ** 2 + 0.55 * (db - dg) ** 2;
    const t = Math.max(0, Math.min(1, (outer - distance) / (outer - inner)));
    mask[i] = Math.round(255 * t * t * (3 - 2 * t));
  }
  return mask;
}

export function pickColor(rgba, width, height, x, y) {
  const sum = [0, 0, 0];
  let count = 0;
  for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++)
    for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
      const p = 4 * (row * width + col);
      for (let c = 0; c < 3; c++) sum[c] += rgba[p + c];
      count++;
    }
  return (
    '#' +
    sum
      .map((v) =>
        Math.round(v / count)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
