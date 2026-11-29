import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Python exchanges raw pixel buffers with the same ES modules used by the browser worker.
const core = (name) => pathToFileURL(path.join(process.argv[2], name)).href;
try {
  if (Number.parseInt(process.versions.node, 10) < 20) throw Error('The Strata pixel engine requires Node.js 20+.');
  const request = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { maps, controls, resolveSettings } = await import(core('model.js'));
  const { generate } = await import(core('engine.js'));
  const ids = maps.map((map) => map.id);
  const settings = resolveSettings(request.settings, request.preset);
  let response;
  if (request.action === 'describe') {
    response = {
      version: 1,
      presets: ['generic', 'surface', 'brick'],
      maps: [...ids, 'rough'],
      controls,
      settings,
    };
  } else if (request.action === 'generate') {
    const { width, height, directory } = request;
    function pixels(name) {
      const buffer = fs.readFileSync(path.join(directory, name + '.rgba'));
      if (buffer.length !== width * height * 4) throw Error('Incorrect image buffer size: ' + name);
      return new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.length);
    }
    const overrides = {};
    for (const id of request.overrides) {
      if (!ids.includes(id)) throw Error('Unknown override: ' + id);
      overrides[id] = pixels('input-' + id);
    }
    if (settings.height.fromNormal && !overrides.normal)
      throw Error('height.fromNormal requires a normal override.');
    const selected = settings.height.masks[settings.normal.maskSlot - 1];
    const unmaskedSurface = request.preset === 'surface' && !selected.color;
    const regionMask = request.mask
      ? pixels('region')
      : unmaskedSurface
        ? new Uint8ClampedArray(width * height * 4)
        : null;
    const output = generate({
      source: pixels('source'),
      width,
      height,
      overrides,
      regionMask,
      settings,
      seamless: request.seamless,
    });
    for (const id of request.maps) {
      if (!ids.includes(id) && id !== 'rough') throw Error('Unknown output: ' + id);
      const data = id === 'rough' ? output.smooth.map((v, i) => (i % 4 === 3 ? 255 : 255 - v)) : output[id];
      fs.writeFileSync(path.join(directory, 'output-' + id + '.rgba'), data);
    }
    response = { settings, normal_y: settings.normal.dx ? 'dx' : 'gl' };
  } else throw Error('Unknown bridge action.');
  process.stdout.write(JSON.stringify(response));
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
}
