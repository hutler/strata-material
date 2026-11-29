// Relight normals on a front-facing plane. Both panes use the same UV window,
// neutral diffuse response and light. The reference always has OpenGL orientation.
const srgb = Uint8ClampedArray.from({ length: 1025 }, (_, i) => {
  const linear = 0.075 + (0.76 * i) / 1024;
  return 255 * (1.055 * linear ** (1 / 2.4) - 0.055);
});

export class GrayView {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.angle = 150;
    this.play = false;
    this.source = 'strata';
  }
  draw(ctx, cw, ch, view) {
    const compare = this.reference && this.source === 'both';
    const sources = compare
      ? [view.maps.normal, this.reference]
      : [(this.source === 'reference' && this.reference) || view.maps.normal];
    const resolution = Math.min(1, (this.play || view.drag ? 820 : 1350) / cw, 750 / ch);
    const W = Math.max(2, Math.round(cw * resolution)),
      H = Math.max(1, Math.round(ch * resolution));
    if (this.canvas.width !== W || this.canvas.height !== H || !this.raster) {
      this.canvas.width = W;
      this.canvas.height = H;
      this.raster = this.ctx.createImageData(W, H);
    }
    const dst = this.raster.data;
    dst.fill(0);
    const { w, h } = view;
    const track = cw / sources.length;
    const scale = Math.min(track / w, ch / h) * view.zoom;
    const angle = (this.angle * Math.PI) / 180;
    const z = 0.37,
      xy = Math.sqrt(1 - z * z),
      lx = Math.cos(angle) * xy,
      ly = Math.sin(angle) * xy;
    for (const [pane, normal] of sources.entries()) {
      const sign = normal === this.reference || !view.dx ? 1 : -1;
      const start = Math.round((W * pane) / sources.length),
        end = Math.round((W * (pane + 1)) / sources.length);
      const ox = track * pane + (track - w * scale) / 2 + view.panX;
      const oy = (ch - h * scale) / 2 + view.panY;
      for (let row = 0; row < H; row++) {
        const v = (((row + 0.5) * ch) / H - oy) / scale - 0.5;
        if (v < -0.5 || v >= h - 0.5) continue;
        const sy = Math.max(0, Math.min(h - 1, v)),
          y = Math.floor(sy),
          fy = sy - y;
        const top = y * w,
          bot = Math.min(y + 1, h - 1) * w;
        for (let col = start; col < end; col++) {
          const u = (((col + 0.5) * cw) / W - ox) / scale - 0.5;
          if (u < -0.5 || u >= w - 0.5) continue;
          const sx = Math.max(0, Math.min(w - 1, u)),
            x = Math.floor(sx),
            fx = sx - x,
            x1 = Math.min(w - 1, x + 1);
          const a = (top + x) * 4,
            b = (top + x1) * 4,
            c = (bot + x) * 4,
            d = (bot + x1) * 4;
          const wa = (1 - fx) * (1 - fy),
            wb = fx * (1 - fy),
            wc = (1 - fx) * fy,
            wd = fx * fy;
          const nx = normal[a] * wa + normal[b] * wb + normal[c] * wc + normal[d] * wd - 127.5;
          const ny =
            (normal[a + 1] * wa + normal[b + 1] * wb + normal[c + 1] * wc + normal[d + 1] * wd - 127.5) *
            sign;
          const nz =
            normal[a + 2] * wa + normal[b + 2] * wb + normal[c + 2] * wc + normal[d + 2] * wd - 127.5;
          const dot = (nx * lx + ny * ly + nz * z) / Math.max(0.001, Math.sqrt(nx * nx + ny * ny + nz * nz));
          const gray = srgb[Math.round(1024 * Math.max(0, Math.min(1, dot)))];
          const p = 4 * (row * W + col);
          dst[p] = dst[p + 1] = dst[p + 2] = gray;
          dst[p + 3] = 255;
        }
      }
    }
    this.ctx.putImageData(this.raster, 0, 0);
    ctx.drawImage(this.canvas, 0, 0, cw, ch);
    if (compare) {
      ctx.fillStyle = '#1e2023';
      ctx.fillRect(Math.round(cw / 2) - 1, 0, 2, ch);
    }
  }
}
