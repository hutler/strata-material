import { GrayView } from './gray-view.js';
// Orthographic ray casting keeps the material preview usable without a GPU.
// Work in object space so normals and the light stay consistent when orbiting.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const unit = (a) => {
  const l = Math.hypot(...a);
  return a.map((v) => v / l);
};
const lights = {
  studio: { dir: unit([-0.65, 0.85, 1]), fill: 0.22, key: 1.12, spec: 0.15 },
  side: { dir: unit([-0.96, 0.24, 0.3]), fill: 0.17, key: 1.34, spec: 0.24 },
  soft: { dir: unit([-0.25, 0.75, 1]), fill: 0.46, key: 0.78, spec: 0.07 },
};

export class MaterialView {
  constructor(canvas, update) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.update = update;
    this.shape = 'sphere';
    this.light = 'studio';
    this.mode = '3d';
    this.map = 'normal';
    this.spin = false;
    this.zoom = 1;
    this.yaw = 0.32;
    this.pitch = 0.16;
    this.panX = 0;
    this.panY = 0;
    this.surface = document.createElement('canvas');
    this.surfaceCtx = this.surface.getContext('2d');
    this.texture = document.createElement('canvas');
    this.gray = new GrayView();
    new ResizeObserver(() => this.schedule()).observe(canvas);
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x,
        dy = e.clientY - this.drag.y;
      if (this.mode !== '3d') {
        this.panX += dx;
        this.panY += dy;
      } else {
        this.yaw -= dx * 0.012;
        this.pitch = clamp(this.pitch + dy * 0.012, -1.45, 1.45);
      }
      this.drag = { x: e.clientX, y: e.clientY };
      this.schedule();
    });
    canvas.addEventListener('lostpointercapture', () => {
      this.drag = null;
      this.schedule();
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      },
      { passive: false },
    );
    canvas.addEventListener('keydown', (e) => {
      const delta = {
        ArrowLeft: [-0.13, 0],
        ArrowRight: [0.13, 0],
        ArrowUp: [0, 0.13],
        ArrowDown: [0, -0.13],
      }[e.key];
      if (delta) {
        e.preventDefault();
        if (this.mode !== '3d') {
          this.panX += delta[0] * 200;
          this.panY += delta[1] * 200;
        } else {
          this.yaw += delta[0];
          this.pitch = clamp(this.pitch + delta[1], -1.45, 1.45);
        }
        this.schedule();
      } else if ('+-='.includes(e.key)) {
        e.preventDefault();
        this.setZoom(this.zoom * (e.key === '-' ? 1 / 1.1 : 1.1));
      }
    });
  }
  reset() {
    this.yaw = 0.32;
    this.pitch = 0.16;
    this.panX = this.panY = 0;
    this.spin = false;
    this.gray.play = false;
    this.setZoom(1);
  }
  setZoom(z) {
    this.zoom = clamp(z, 0.5, this.mode === 'gray' ? 5 : 2);
    this.update();
    this.schedule();
  }
  setMaps(maps, w, h, dx) {
    this.maps = maps;
    this.w = w;
    this.h = h;
    this.dx = dx;
    this.refreshTexture();
  }
  refreshTexture() {
    if (!this.maps) return;
    this.texture.width = this.w;
    this.texture.height = this.h;
    this.texture.getContext('2d').putImageData(new ImageData(this.maps[this.map], this.w, this.h), 0, 0);
    this.schedule();
  }
  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = 0;
      if (this.spin && this.mode === '3d') this.yaw += Math.min(64, time - (this.last || time)) * 0.0003;
      if (this.gray.play && this.mode === 'gray') {
        this.gray.angle = (this.gray.angle + Math.min(64, time - (this.last || time)) * 0.035) % 360;
        this.update();
      }
      this.last = time;
      this.render();
      if ((this.spin && this.mode === '3d') || (this.gray.play && this.mode === 'gray')) this.schedule();
    });
  }
  render() {
    if (!this.maps) return;
    const cw = this.canvas.clientWidth,
      ch = this.canvas.clientHeight;
    if (!cw || !ch) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.6);
    const width = Math.round(cw * dpr),
      height = Math.round(ch * dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (this.mode === 'gray') {
      this.gray.draw(ctx, cw, ch, this);
      return;
    }
    if (this.mode === '2d') {
      const scale = Math.min((cw - 28) / this.w, (ch - 74) / this.h) * this.zoom;
      const tw = this.w * scale,
        th = this.h * scale,
        ox = (cw - tw) / 2 + this.panX,
        oy = (ch - th) / 2 + this.panY - 4;
      if (this.tile) {
        const pw = tw / 2,
          ph = th / 2;
        for (let x = (ox % pw) - pw; x < cw; x += pw)
          for (let y = (oy % ph) - ph; y < ch; y += ph)
            ctx.drawImage(this.texture, x, y, pw + 0.15, ph + 0.15);
      } else ctx.drawImage(this.texture, ox, oy, tw, th);
      return;
    }
    const sphere = this.shape === 'sphere',
      plane = this.shape === 'plane';
    const size = Math.min(ch * 0.77, cw * 0.76) * this.zoom * (sphere ? 1 : 1.12);
    const n = Math.min(this.drag || this.spin ? 420 : 780, Math.max(80, Math.round(size * dpr)));
    if (this.surface.width !== n || this.surface.height !== n) {
      this.surface.width = this.surface.height = n;
      this.raster = this.surfaceCtx.createImageData(n, n);
    }
    if (!this.raster) this.raster = this.surfaceCtx.createImageData(n, n);
    const pixels = this.raster.data;
    pixels.fill(0);
    const a = this.yaw + (sphere ? 0 : 0.28),
      b = this.pitch + (sphere ? 0 : plane ? 0.65 : 0.22);
    const ca = Math.cos(a),
      sa = Math.sin(a),
      cb = Math.cos(b),
      sb = Math.sin(b);
    const transform = ([x, y, z]) => [
      ca * x - sa * (-sb * y + cb * z),
      cb * y + sb * z,
      sa * x + ca * (-sb * y + cb * z),
    ];
    const X = transform([1, 0, 0]),
      Y = transform([0, 1, 0]),
      V = transform([0, 0, 1]);
    const lighting = lights[this.light],
      L = transform(lighting.dir),
      H = unit([L[0] + V[0], L[1] + V[1], L[2] + V[2]]);
    const { base, normal, ao, metal, smooth } = this.maps;
    const w = this.w,
      h = this.h;
    const extent = plane ? [0.7, 0.055, 0.7] : [0.59, 0.59, 0.59];
    const dxSign = this.dx ? -1 : 1;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const sx = (((i + 0.5) / n) * 2 - 1) * 1.06,
          sy = (1 - ((j + 0.5) / n) * 2) * 1.06;
        let nx,
          ny,
          nz,
          tx,
          ty,
          tz,
          bx,
          by,
          bz,
          u,
          v,
          coverage = 1;
        if (sphere) {
          const r2 = sx * sx + sy * sy;
          if (r2 >= 1) continue;
          const sz = Math.sqrt(1 - r2);
          nx = X[0] * sx + Y[0] * sy + V[0] * sz;
          ny = X[1] * sx + Y[1] * sy + V[1] * sz;
          nz = X[2] * sx + Y[2] * sy + V[2] * sz;
          const inv = 1 / Math.max(0.0001, Math.sqrt(nx * nx + nz * nz));
          tx = nz * inv;
          ty = 0;
          tz = -nx * inv;
          bx = ny * tz;
          by = (nx * nx + nz * nz) * inv;
          bz = -ny * tx;
          u = (0.5 + Math.atan2(nx, nz) / (2 * Math.PI)) * 2;
          v = Math.acos(clamp(ny, -1, 1)) / Math.PI;
          coverage = clamp((1 - r2) * n * 0.35, 0, 1);
        } else {
          const ox = X[0] * sx + Y[0] * sy,
            oy = X[1] * sx + Y[1] * sy,
            oz = X[2] * sx + Y[2] * sy;
          let front = Infinity,
            back = -Infinity,
            axis = 0,
            miss = false;
          for (let k = 0; k < 3; k++) {
            const o = k === 0 ? ox : k === 1 ? oy : oz;
            if (Math.abs(V[k]) < 1e-7) {
              if (Math.abs(o) > extent[k]) miss = true;
              continue;
            }
            const lo = (-extent[k] - o) / V[k],
              hi = (extent[k] - o) / V[k];
            const near = Math.max(lo, hi);
            if (near < front) {
              front = near;
              axis = k;
            }
            back = Math.max(back, Math.min(lo, hi));
          }
          if (miss || front < back) continue;
          const x = ox + V[0] * front,
            y = oy + V[1] * front,
            z = oz + V[2] * front,
            sign = Math.sign(V[axis]);
          nx = axis === 0 ? sign : 0;
          ny = axis === 1 ? sign : 0;
          nz = axis === 2 ? sign : 0;
          if (axis === 1) {
            tx = 1;
            ty = tz = bx = by = 0;
            bz = -sign;
            u = x / (2 * extent[0]) + 0.5;
            v = 0.5 + (sign * z) / (2 * extent[2]);
          } else if (axis === 0) {
            tx = ty = bx = bz = 0;
            tz = -sign;
            by = 1;
            u = 0.5 - (sign * z) / (2 * extent[2]);
            v = 0.5 - y / (2 * extent[1]);
          } else {
            tx = sign;
            ty = tz = bx = bz = 0;
            by = 1;
            u = 0.5 + (sign * x) / (2 * extent[0]);
            v = 0.5 - y / (2 * extent[1]);
          }
        }
        const p = (Math.floor((v - Math.floor(v)) * h) * w + Math.floor((u - Math.floor(u)) * w)) * 4;
        const mx = (normal[p] - 127.5) / 127.5,
          my = ((normal[p + 1] - 127.5) / 127.5) * dxSign,
          mz = (normal[p + 2] - 127.5) / 127.5;
        const ax = tx * mx + bx * my + nx * mz,
          ay = ty * mx + by * my + ny * mz,
          az = tz * mx + bz * my + nz * mz;
        const nl = Math.max(0, ax * L[0] + ay * L[1] + az * L[2]),
          nh = Math.max(0, ax * H[0] + ay * H[1] + az * H[2]);
        const occ = ao[p] / 255,
          gloss = smooth[p] / 255,
          m = metal[p] / 255;
        const diffuse = (lighting.fill + lighting.key * nl + Math.max(0, ay) * 0.13) * (0.58 + 0.42 * occ);
        const spec =
          Math.pow(Math.min(1, nh), 4 + gloss * gloss * 115) * (lighting.spec + gloss * 0.36 + m * 1.3);
        const sky = 0.35 + 0.6 * Math.max(0, ay) + 0.28 * Math.max(0, -ax);
        const dest = 4 * (j * n + i);
        for (let c = 0; c < 3; c++) {
          const color = base[p + c];
          pixels[dest + c] = color * (diffuse * (1 - m) + sky * m) + spec * (42 * (1 - m) + color * m);
        }
        pixels[dest + 3] = 255 * coverage;
      }
    this.surfaceCtx.putImageData(this.raster, 0, 0);
    ctx.drawImage(this.surface, (cw - size) / 2, (ch - size) / 2 - 5, size, size);
  }
}
