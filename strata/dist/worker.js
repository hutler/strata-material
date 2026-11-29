import { generate } from './engine.js';
import { angularError } from './normal-profile.js';
let image;
self.onmessage = ({ data }) => {
  try {
    if (data.image) image = data.image;
    const maps = generate({ ...image, ...data.config });
    const comparison = image.reference
      ? angularError(maps.normal, image.reference, data.config.settings.normal.dx)
      : null;
    self.postMessage(
      { id: data.id, maps, comparison },
      Object.values(maps).map((pixels) => pixels.buffer),
    );
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
