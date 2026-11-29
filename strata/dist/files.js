const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = (bytes) => {
  let n = 0xffffffff;
  for (const b of bytes) n = crcTable[(n ^ b) & 255] ^ (n >>> 8);
  return (n ^ 0xffffffff) >>> 0;
};
// PNG, JPEG and WebP payloads are already compressed. Store them directly in ZIP.
export async function zip(entries) {
  const chunks = [],
    directory = [];
  let offset = 0,
    dirSize = 0;
  for (const { name, blob } of entries) {
    const filename = encoder.encode(name),
      data = new Uint8Array(await blob.arrayBuffer()),
      crc = crc32(data);
    const local = new Uint8Array(30 + filename.length),
      lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x800, true);
    lv.setUint16(12, 0x21, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, filename.length, true);
    local.set(filename, 30);
    const central = new Uint8Array(46 + filename.length),
      cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x800, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, filename.length, true);
    cv.setUint32(42, offset, true);
    central.set(filename, 46);
    chunks.push(local, data);
    directory.push(central);
    offset += local.length + data.length;
    dirSize += central.length;
  }
  const end = new Uint8Array(22),
    ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, dirSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end], { type: 'application/zip' });
}
export function pixelCanvas(data, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return canvas;
}
export function encode(data, w, h, mime = 'image/png') {
  return new Promise((resolve, reject) =>
    pixelCanvas(data, w, h).toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Ошибка кодирования карты.'))),
      mime,
      0.96,
    ),
  );
}
export function download(blob, name) {
  const link = document.createElement('a'),
    url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const safeName = (s) =>
  String(s)
    .replace(/[^\p{L}\p{N}._-]+/gu, '_')
    .replace(/^\.+/, '')
    .slice(0, 90) || 'material';
export async function decode(blob, size) {
  const url = URL.createObjectURL(blob),
    img = new Image();
  try {
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 2048 / Math.max(img.width, img.height));
    const w = size?.[0] ?? Math.max(1, Math.round(img.width * scale)),
      h = size?.[1] ?? Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { source: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
  } catch {
    throw Error('Не удалось прочитать изображение. Выберите PNG, JPEG, WebP или BMP.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function toDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(Error('Ошибка чтения файла.'));
    r.readAsDataURL(blob);
  });
}
export async function fromDataURL(value, size) {
  if (typeof value !== 'string' || !value.startsWith('data:image/png;base64,'))
    throw Error('В проекте повреждено изображение.');
  return decode(await (await fetch(value)).blob(), size);
}
