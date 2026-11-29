import { generate } from './engine.js';
let image;
self.onmessage = ({ data }) => {
  try {
    if (data.image) image = data.image;
    const maps = generate({ ...image, ...data.config });
    self.postMessage(
      { id: data.id, maps },
      Object.values(maps).map((pixels) => pixels.buffer),
    );
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
