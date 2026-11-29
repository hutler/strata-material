import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from './dist/engine.js';
import { maps, defaultSettings } from './dist/model.js';
import { colorMask, pickColor } from './dist/color-mask.js';

function pixels(w, h, fn) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([...fn(x, y), 255], 4 * (y * w + x));
  return out;
}
function material(w, h, fn) {
  return { width: w, height: h, source: pixels(w, h, fn), overrides: {}, settings: defaultSettings() };
}
test('a sampled mortar mask lowers mortar and preserves similar-brightness red brick', () => {
  const doc = material(64, 32, (x) => (x < 12 ? [120, 118, 110] : [152, 109, 88]));
  const original = generate(doc);
  const mask = doc.settings.height.masks[0];
  mask.color = pickColor(doc.source, 64, 32, 0, 0);
  mask.offset = -0.45;
  assert.equal(mask.color, '#78766e');
  const weights = colorMask(doc.source, mask);
  assert.equal(weights[5], 255);
  assert.equal(weights[25], 0);
  const edited = generate(doc);
  assert.ok(original.height[5 * 4] - edited.height[5 * 4] > 100);
  assert.equal(original.height[25 * 4], edited.height[25 * 4]);
  for (const id of ['base', 'metal', 'smooth']) assert.deepEqual(edited[id], original[id]);
  for (const id of ['normal', 'ao', 'edge']) assert.notDeepEqual(edited[id], original[id]);
  doc.settings.height.masks[1] = { ...mask, offset: 0.45 };
  assert.deepEqual(generate(doc).height, original.height);
  doc.overrides.height = original.height;
  mask.offset = -1;
  assert.deepEqual(generate(doc).height, original.height);
});
test('preview selection grows continuously with tolerance and includes feathered pixels', () => {
  const input = pixels(120, 1, (x) => [85 + x, 85, 85]);
  const tight = colorMask(input, { color: '#555555', tolerance: 15 });
  const wide = colorMask(input, { color: '#555555', tolerance: 40 });
  assert.ok(wide.some((v, i) => v > 0 && v < 255 && tight[i] === 0));
  assert.ok(wide.every((v, i) => v >= tight[i]));
  assert.ok(colorMask(input, { color: null, tolerance: 60 }).every((v) => v === 0));
});
test('each relief band responds most strongly at a different spatial scale', () => {
  const bands = ['coarse', 'medium', 'fine'];
  for (const [idx, period] of [128, 14, 2].entries()) {
    const doc = material(256, 256, (x) =>
      Array(3).fill(Math.round(128 + 50 * Math.cos((2 * Math.PI * x) / period))),
    );
    const amplitudes = bands.map((band) => {
      Object.assign(doc.settings.height, { coarse: 0, medium: 0, fine: 0, contrast: 0.5, [band]: 1 });
      const line = generate(doc)
        .height.slice(0, 256 * 4)
        .filter((_, i) => i % 4 === 0);
      return Math.max(...line) - Math.min(...line);
    });
    assert.equal(amplitudes[idx], Math.max(...amplitudes), period + ' px: ' + amplitudes.join(', '));
  }
});
test('constant colour gives a level nonmetal surface, flat normals and no cavities', () => {
  for (const [w, h] of [
    [1, 1],
    [31, 1],
    [1, 17],
    [33, 21],
  ]) {
    const m = generate(material(w, h, () => [92, 92, 92]));
    assert.deepEqual(new Set(Object.keys(m)), new Set(maps.map((m) => m.id)));
    for (const output of Object.values(m)) assert.equal(output.length, 4 * w * h);
    assert.deepEqual([...m.normal.slice(0, 4)], [128, 128, 255, 255]);
    assert.equal(m.ao[0], 255);
    assert.equal(m.edge[0], 0);
    assert.equal(m.metal[0], 0);
  }
});
test('height replacement propagates to normals and occlusion, DirectX only flips encoded Y', () => {
  const doc = material(29, 17, () => [110, 65, 32]);
  doc.overrides.height = pixels(29, 17, (x, y) => Array(3).fill((x * 3 + y * 11) % 255));
  const gl = generate(doc);
  doc.settings.normal.dx = true;
  const dx = generate(doc);
  assert.deepEqual(dx.ao, gl.ao);
  assert.deepEqual(dx.edge, gl.edge);
  assert.notEqual(gl.normal[5 * 4 + 1], 128);
  assert.ok(gl.ao.some((v, i) => i % 4 === 0 && v < 255));
  for (let p = 0; p < dx.normal.length; p += 4) assert.equal(dx.normal[p + 1], 255 - gl.normal[p + 1]);
});
test('seamless output matches opposite source edges without changing source', () => {
  const doc = material(63, 47, (x, y) => [4 * x, 5 * y, 63]);
  const original = doc.source.slice();
  const { base } = generate({ ...doc, seamless: true });
  assert.deepEqual(doc.source, original);
  for (let y = 0; y < 47; y++)
    for (let c = 0; c < 3; c++) assert.equal(base[4 * y * 63 + c], base[4 * (y * 63 + 62) + c]);
  for (let x = 0; x < 63; x++)
    for (let c = 0; c < 3; c++) assert.equal(base[4 * x + c], base[4 * (46 * 63 + x) + c]);
});
test('loaded normals can supply height without using the diffuse source', () => {
  const doc = material(33, 21, () => [120, 120, 120]);
  doc.settings.height.fromNormal = true;
  doc.overrides.normal = pixels(33, 21, (x) => [
    128 + Math.round(65 * Math.sin((2 * Math.PI * x) / 33)),
    128,
    235,
  ]);
  const output = generate(doc);
  assert.ok(new Set(output.height).size > 8);
  assert.deepEqual(output.normal, doc.overrides.normal);
  const src = doc.overrides.normal.slice();
  doc.settings.normal.dx = true;
  generate(doc);
  assert.deepEqual(src, doc.overrides.normal);
});
test('the width of the edge mask only changes the edge output', () => {
  const doc = material(33, 17, (x, y) => Array(3).fill((x * x + y * 13) % 255));
  const initial = generate(doc);
  doc.settings.edge.width = 6;
  const edited = generate(doc);
  assert.notDeepEqual(initial.edge, edited.edge);
  for (const { id } of maps) if (id !== 'edge') assert.deepEqual(initial[id], edited[id]);
});
