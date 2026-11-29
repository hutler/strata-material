import { colorMask, pickColor } from './color-mask.js';
import { defaultMask } from './model.js';

// The editor samples the full-resolution processed base map, which is also
// the exact input used by the worker for matching. Changes are staged until Apply.
export function editMasks({ show, pixels, width, height, masks, initialSlot = 0, onApply }) {
  const draft = structuredClone(masks);
  const points = [null, null];
  let slot = initialSlot;
  show(
    'Пипетка высоты',
    `
    <div id="mask-editor">
      <div class="mask-slots" role="group" aria-label="Цветовой образец">
        <button id="mask-slot-0"><span class="mask-swatch"></span>Образец 1</button>
        <button id="mask-slot-1"><span class="mask-swatch"></span>Образец 2</button>
      </div>
      <p class="hint">Выберите цвет на фотографии. Белые участки маски получат полное смещение высоты, серые — частичное.</p>
      <div class="mask-pair">
        <figure><figcaption>Базовый цвет <output id="picked-color"></output></figcaption>
          <div class="mask-frame"><div class="pick-area"><canvas id="pick-photo" tabindex="0" role="button" aria-label="Пипетка на фотографии. Стрелки перемещают точку, Enter выбирает цвет."></canvas><span id="pick-marker" hidden></span></div></div></figure>
        <figure><figcaption><label for="mask-view">Предпросмотр</label>
          <select id="mask-view"><option value="mask">Маска</option><option value="overlay">Наложение</option></select></figcaption>
          <div class="mask-frame"><canvas id="mask-preview" aria-label="Маска выбранного образца"></canvas></div></figure>
      </div>
      <div class="mask-adjustments">
        <label>Диапазон цвета <output id="tolerance-value"></output><input id="mask-tolerance" class="range" type="range" min="1" max="100" step="1"></label>
        <label>Смещение высоты <output id="offset-value"></output><input id="mask-offset" class="range" type="range" min="-1" max="1" step=".01"></label>
      </div>
      <div class="mask-bottom"><button class="text-button" id="remove-sample">Очистить образец</button>
      <div class="dialog-actions"><button class="btn" id="cancel-masks">Отмена</button><button class="btn primary" id="apply-masks">Применить</button></div></div>
    </div>`,
  );
  const $ = (id) => document.getElementById(id);
  const photo = $('pick-photo'),
    preview = $('mask-preview'),
    marker = $('pick-marker');
  const tolerance = $('mask-tolerance'),
    offset = $('mask-offset');
  for (const canvas of [photo, preview]) {
    canvas.width = width;
    canvas.height = height;
  }
  photo.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  const ctx = preview.getContext('2d'),
    raster = ctx.createImageData(width, height);
  let frame = 0;
  function paint() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!preview.isConnected) return;
      const weights = colorMask(pixels, draft[slot]);
      const overlay = $('mask-view').value === 'overlay';
      for (let i = 0; i < weights.length; i++) {
        const p = i * 4,
          alpha = (weights[i] / 255) * 0.78;
        raster.data[p] = overlay ? pixels[p] * (1 - alpha) + 255 * alpha : weights[i];
        raster.data[p + 1] = overlay ? pixels[p + 1] * (1 - alpha) + 122 * alpha : weights[i];
        raster.data[p + 2] = overlay ? pixels[p + 2] * (1 - alpha) + 53 * alpha : weights[i];
        raster.data[p + 3] = 255;
      }
      ctx.putImageData(raster, 0, 0);
    });
  }
  function setPoint(x, y) {
    points[slot] = [Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))];
    positionMarker();
  }
  function positionMarker() {
    const point = points[slot];
    marker.hidden = !point;
    if (point) {
      marker.style.left = (100 * (point[0] + 0.5)) / width + '%';
      marker.style.top = (100 * (point[1] + 0.5)) / height + '%';
    }
  }
  function refresh() {
    const sample = draft[slot];
    for (let i = 0; i < draft.length; i++) {
      const button = $('mask-slot-' + i);
      button.setAttribute('aria-pressed', String(slot === i));
      button.firstElementChild.style.backgroundColor = draft[i].color || 'transparent';
    }
    $('picked-color').textContent = sample.color?.toUpperCase() || 'Выберите точку';
    $('remove-sample').disabled = !sample.color;
    tolerance.value = sample.tolerance;
    offset.value = sample.offset;
    $('tolerance-value').textContent = sample.tolerance + '%';
    $('offset-value').textContent = (sample.offset > 0 ? '+' : '') + Math.round(sample.offset * 100) + '%';
    for (const input of [tolerance, offset])
      input.style.setProperty(
        '--fill',
        ((input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100 + '%',
      );
    positionMarker();
  }
  function samplePoint() {
    draft[slot].color = pickColor(pixels, width, height, ...points[slot]);
    refresh();
    paint();
  }
  photo.onclick = (e) => {
    const rect = photo.getBoundingClientRect();
    setPoint(
      Math.floor(((e.clientX - rect.left) * width) / rect.width),
      Math.floor(((e.clientY - rect.top) * height) / rect.height),
    );
    samplePoint();
  };
  photo.onkeydown = (e) => {
    const [x, y] = points[slot] || [Math.floor(width / 2), Math.floor(height / 2)];
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (delta) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      setPoint(x + step * delta[0], y + step * delta[1]);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setPoint(x, y);
      samplePoint();
    }
  };
  for (let i = 0; i < draft.length; i++)
    $('mask-slot-' + i).onclick = () => {
      slot = i;
      refresh();
      paint();
    };
  tolerance.oninput = () => {
    draft[slot].tolerance = tolerance.valueAsNumber;
    refresh();
    paint();
  };
  offset.oninput = () => {
    draft[slot].offset = offset.valueAsNumber;
    refresh();
  };
  $('mask-view').onchange = paint;
  $('remove-sample').onclick = () => {
    draft[slot] = defaultMask(slot);
    points[slot] = null;
    refresh();
    paint();
  };
  $('cancel-masks').onclick = () => $('modal').close();
  $('apply-masks').onclick = () => {
    onApply(draft);
    $('modal').close();
  };
  refresh();
  paint();
}
