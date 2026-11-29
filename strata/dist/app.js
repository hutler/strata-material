import {
  maps,
  controls,
  defaultSettings,
  checkedValue,
  checkedMasks,
  legacyFine,
  examples,
  brickRelief,
  brickNormals,
} from './model.js';
import { editMasks } from './mask-editor.js';
import { MaterialView } from './view.js';
import { icons } from './icons.js';
import { decode, encode, pixelCanvas, download, zip, safeName, toDataURL, fromDataURL } from './files.js';

const $ = (id) => document.getElementById(id);
const icon = (name) => '<i data-icon="' + name + '"></i>';
const state = {
  image: null,
  name: '',
  filename: '',
  category: '',
  settings: defaultSettings(),
  selected: 'normal',
  seamless: false,
};
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let mapsReady = null,
  revision = 0,
  processed = 0,
  working = false,
  imageDirty = false,
  inputToken = 0,
  timer,
  toastTimer,
  jobError = '';
const waiters = new Set();
const modal = $('modal'),
  body = $('dialog-body');
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4800);
}
function status(text, busy = false) {
  $('status-text').textContent = text;
  $('status').classList.toggle('busy', busy);
}
function report(error) {
  const msg = error?.message || String(error);
  if (modal.open) {
    let el = body.querySelector('.dialog-error');
    if (!el) {
      el = document.createElement('p');
      el.className = 'dialog-error';
      el.setAttribute('role', 'alert');
      body.append(el);
    }
    el.textContent = msg;
  } else toast(msg);
}
function run(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(report);
}
function show(title, html) {
  $('dialog-title').textContent = title;
  body.innerHTML = html;
  icons(body);
  if (!modal.open) modal.showModal();
}
$('close-modal').onclick = () => modal.close();
modal.onclick = (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close();
  }
};

const view = new MaterialView($('viewport'), () => {
  $('zoom').textContent = Math.round(view.zoom * 100) + '%';
  $('rotate').setAttribute('aria-pressed', String(view.spin));
  const angle = Math.round(view.gray.angle) % 360;
  $('light-angle').value = angle;
  $('angle-value').textContent = angle + '°';
  $('play-light').setAttribute('aria-pressed', String(view.gray.play));
  $('play-light').textContent = view.gray.play ? 'Остановить' : 'Вращать свет';
});
function notifyWaiters() {
  for (const [resolve, reject] of waiters) jobError ? reject(Error(jobError)) : resolve();
  waiters.clear();
}
function ready() {
  if (jobError) return Promise.reject(Error(jobError));
  if (mapsReady && processed === revision) return Promise.resolve();
  return new Promise((resolve, reject) => waiters.add([resolve, reject]));
}
function process() {
  if (!state.image || working) return;
  working = true;
  worker.postMessage({
    id: revision,
    image: imageDirty ? state.image : null,
    config: { settings: state.settings, seamless: state.seamless },
  });
  imageDirty = false;
}
function queue(dirty = false) {
  revision++;
  jobError = '';
  imageDirty ||= dirty;
  clearTimeout(timer);
  status('Расчёт карт…', true);
  if (state.image?.reference) $('normal-error').textContent = 'Сравнение…';
  timer = setTimeout(process, dirty ? 0 : 65);
}
worker.onmessage = ({ data }) => {
  working = false;
  if (data.id !== revision) {
    clearTimeout(timer);
    process();
    return;
  }
  if (data.error) {
    jobError = data.error;
    status('Ошибка расчёта');
    notifyWaiters();
    report(Error(data.error));
    return;
  }
  processed = data.id;
  mapsReady = data.maps;
  view.setMaps(mapsReady, state.image.width, state.image.height, state.settings.normal.dx);
  $('normal-error').textContent = data.comparison
    ? 'Отклонение ' +
      angleText(data.comparison.mean) +
      ' · на крутых участках ' +
      angleText(data.comparison.steep)
    : '';
  paintThumbnails();
  status('Готово');
  notifyWaiters();
};
worker.onerror = (e) => {
  working = false;
  jobError = e.message || 'Не удалось запустить обработку карт.';
  status('Ошибка расчёта');
  notifyWaiters();
  report(Error(jobError));
};

function paintThumb(canvas, source) {
  const ctx = canvas.getContext('2d'),
    ratio = canvas.width / canvas.height;
  const sw = Math.min(source.width, source.height * ratio),
    sh = sw / ratio;
  ctx.drawImage(
    source,
    (source.width - sw) / 2,
    (source.height - sh) / 2,
    sw,
    sh,
    0,
    0,
    canvas.width,
    canvas.height,
  );
}
function paintThumbnails() {
  for (const m of maps) {
    const source = pixelCanvas(mapsReady[m.id], state.image.width, state.image.height);
    paintThumb($('thumb-' + m.id), source);
    if (m.id === state.selected) paintThumb($('current-thumb'), source);
  }
}
function buildCards() {
  $('map-list').innerHTML = maps
    .map(
      (m) =>
        '<button class="map-card" id="card-' +
        m.id +
        '" aria-pressed="false"><canvas class="map-image" width="280" height="150" id="thumb-' +
        m.id +
        '"></canvas><span class="card-check">' +
        icon('check') +
        '</span><span class="card-copy"><strong>' +
        m.name +
        '</strong><small>' +
        m.en +
        '</small></span></button>',
    )
    .join('');
  for (const m of maps) $('card-' + m.id).onclick = () => selectMap(m.id);
}
function selectMap(id) {
  state.selected = id;
  view.map = id;
  const m = maps.find((m) => m.id === id);
  for (const item of maps) $('card-' + item.id).setAttribute('aria-pressed', String(item.id === id));
  $('map-code').textContent = m.en.toUpperCase() + (m.id === 'base' || m.id === 'ao' ? '' : ' MAP');
  $('map-name').textContent = m.name;
  $('map-caption').textContent = m.name + ' · ' + m.channels;
  if (mapsReady) {
    paintThumb($('current-thumb'), $('thumb-' + id));
    view.refreshTexture();
  }
  renderControls();
}
let normalZone = 'face';
function renderControls() {
  const id = state.selected,
    loaded = !!state.image?.overrides[id],
    root = $('controls');
  root.replaceChildren();
  $('clear-override').hidden = !loaded;
  $('override').innerHTML = icon('import') + (loaded ? 'Заменить свою карту' : 'Загрузить свою карту');
  icons($('override'));
  if (loaded) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Используется загруженная карта. Чтобы вернуть генерацию, удалите её кнопкой внизу.';
    root.append(hint);
  }
  const profile = id === 'normal' && state.settings.normal.profile;
  const hasMask = Boolean(state.settings.height.masks[state.settings.normal.maskSlot - 1]?.color);
  if ((id === 'height' || profile) && !loaded) {
    const button = document.createElement('button');
    button.id = 'edit-masks';
    button.className = 'btn mask-launch';
    const active = state.settings.height.masks.filter((mask) => mask.color).length;
    button.innerHTML = icon('pipette') + 'Пипетка и маски <small>' + active + ' / 2</small>';
    button.onclick = run(async () => {
      const image = state.image;
      await ready();
      if (image !== state.image || state.selected !== id || image.overrides[id]) return;
      editMasks({
        show,
        pixels: mapsReady.base,
        width: image.width,
        height: image.height,
        masks: state.settings.height.masks,
        initialSlot: id === 'normal' ? state.settings.normal.maskSlot - 1 : 0,
        onApply(masks) {
          if (state.image !== image || image.overrides[id]) {
            toast('Материал изменился. Откройте пипетку для текущей карты.');
            return;
          }
          state.settings.height.masks = masks;
          renderControls();
          queue();
        },
      });
    });
    root.append(button);
    icons(button);
    if (id === 'height' && state.exampleId === 'brick') {
      const preset = document.createElement('button');
      preset.id = 'brick-relief';
      preset.className = 'text-button mask-preset';
      preset.textContent = 'Применить пример «Швы и сколы»';
      preset.onclick = () => {
        state.settings.height = brickRelief();
        renderControls();
        queue();
      };
      root.append(preset);
    }
  }
  if (id === 'normal' && state.exampleId === 'brick' && !loaded) {
    const preset = document.createElement('button');
    preset.className = 'text-button mask-preset';
    preset.id = 'brick-normals';
    preset.textContent = 'Пример «Скос и сколы»';
    preset.onclick = () => {
      state.settings.height = brickRelief();
      state.settings.normal = brickNormals();
      renderControls();
      showNormalDemo();
      queue();
    };
    root.append(preset);
  }
  for (const spec of controls[id]) {
    if (loaded && !(id === 'normal' && spec.key === 'dx')) continue;
    if (id === 'normal') {
      if (spec.key === 'detail' && profile && hasMask) continue;
      const zone = spec.key.startsWith('face') ? 'face' : spec.key.startsWith('mortar') ? 'mortar' : null;
      if ((spec.key === 'maskSlot' || spec.key === 'bevel' || zone) && !profile) continue;
      if ((spec.key === 'bevel' || zone) && !hasMask) continue;
      if (spec.key === 'faceChips') {
        const tabs = document.createElement('div');
        tabs.className = 'segmented region-tabs';
        for (const [value, label] of [
          ['face', 'Кирпич · вне маски'],
          ['mortar', 'Раствор · маска'],
        ]) {
          const tab = document.createElement('button');
          tab.textContent = label;
          tab.id = 'zone-' + value;
          tab.setAttribute('aria-pressed', String(normalZone === value));
          tab.onclick = () => {
            normalZone = value;
            renderControls();
            $('zone-' + value).focus();
          };
          tabs.append(tab);
        }
        root.append(tabs);
      }
      if (zone && normalZone !== zone) continue;
    }
    const val = state.settings[id][spec.key],
      el = document.createElement('div');
    if (spec.options) {
      const label = document.createElement('label');
      label.className = 'setting-line';
      label.textContent = spec.name;
      const select = document.createElement('select');
      select.className = 'mini-select';
      select.id = id + '-' + spec.key;
      for (const [i, name] of spec.options.entries()) select.add(new Option(name, String(i + 1)));
      select.value = val;
      select.onchange = () => {
        state.settings[id][spec.key] = Number(select.value);
        renderControls();
        queue();
      };
      label.append(select);
      el.append(label);
      if (!hasMask) {
        const hint = document.createElement('p');
        hint.className = 'hint';
        hint.textContent =
          'Выберите цвет раствора пипеткой в этом образце. До выбора работает обычный расчёт нормалей.';
        el.append(hint);
      }
    } else if (typeof spec.value === 'boolean') {
      el.innerHTML =
        '<label class="toggle-line"><span>' +
        spec.name +
        '</span><input type="checkbox" role="switch"><span class="switch"></span></label>';
      const input = el.querySelector('input');
      input.checked = val;
      if (spec.key === 'fromNormal' && !state.image?.overrides.normal) {
        input.disabled = true;
        el.title = 'Сначала загрузите карту нормалей в формате OpenGL.';
      }
      input.onchange = () => {
        state.settings[id][spec.key] = input.checked;
        if (spec.key === 'profile') renderControls();
        queue();
      };
    } else {
      const key = id + '-' + spec.key;
      el.innerHTML =
        '<div class="setting-line"><label for="' +
        key +
        '">' +
        spec.name +
        '</label><input class="number-value" type="number" aria-label="' +
        spec.name +
        ', число"></div><input class="range" type="range" id="' +
        key +
        '">';
      const range = el.querySelector('.range'),
        num = el.querySelector('.number-value');
      for (const input of [range, num])
        Object.assign(input, { min: spec.min, max: spec.max, step: spec.step, value: val });
      const update = (value) => {
        range.value = value;
        num.value = value;
        range.style.setProperty('--fill', ((value - spec.min) / (spec.max - spec.min)) * 100 + '%');
      };
      range.oninput = () => {
        state.settings[id][spec.key] = Number(range.value);
        update(range.value);
        queue();
      };
      num.onchange = () => {
        const next = num.valueAsNumber;
        if (Number.isFinite(next)) {
          state.settings[id][spec.key] = Math.max(spec.min, Math.min(spec.max, next));
          queue();
        }
        update(state.settings[id][spec.key]);
      };
      update(val);
    }
    root.append(el);
  }
}
function install(image, metadata, settings = defaultSettings(), seamless = false) {
  Object.assign(state, { exampleId: null }, metadata, { image, settings, seamless });
  mapsReady = null;
  $('material-name').textContent = state.name;
  $('category').textContent = state.category;
  $('source-name').textContent = state.filename;
  $('dimensions').textContent = image.width + ' × ' + image.height + ' px';
  $('seamless').checked = seamless;
  view.tile = seamless;
  view.gray.reference = image.reference ?? null;
  view.gray.source = 'strata';
  $('normal-source').value = 'strata';
  $('normal-error').textContent = '';
  updateGrayControls();
  view.reset();
  selectMap(state.selected);
  queue(true);
}
async function readReference() {
  try {
    const response = await fetch('./assets/brick-normal-gl.png');
    if (!response.ok) throw Error();
    const { source, width, height } = await decode(await response.blob());
    if (width !== 1024 || height !== 1024) throw Error();
    return source;
  } catch {
    return null;
  }
}
async function loadExample(sample, demo = '') {
  const token = ++inputToken;
  const response = await fetch('./assets/' + sample.file);
  if (!response.ok) throw Error('Не удалось открыть образец.');
  const [img, reference] = await Promise.all([
    response.blob().then((blob) => decode(blob)),
    sample.id === 'brick' ? readReference() : null,
  ]);
  if (token !== inputToken) return;
  const settings = defaultSettings();
  if (demo) {
    settings.height = brickRelief();
    state.selected = demo === 'brick-normals' ? 'normal' : 'height';
    if (demo === 'brick-normals') settings.normal = brickNormals();
  }
  install(
    { ...img, overrides: {}, reference },
    { exampleId: sample.id, name: sample.name, filename: sample.file, category: sample.group },
    settings,
  );
  if (demo === 'brick-normals') showNormalDemo();
  if (sample.id === 'brick' && !reference) toast('Карта сравнения Poly Haven не загрузилась.');
}
async function loadSource(file) {
  if (!file) return;
  const token = ++inputToken,
    img = await decode(file);
  if (token !== inputToken) return;
  install(
    { ...img, overrides: {} },
    { name: file.name.replace(/\.[^.]+$/, '') || 'Материал', filename: file.name, category: 'Свой материал' },
  );
}
function fileHandler(input, handler) {
  input.onchange = run(async () => {
    const file = input.files[0];
    input.value = '';
    if (file) await handler(file);
  });
}
fileHandler($('source-file'), loadSource);
let overrideTarget = 'normal';
fileHandler($('map-file'), async (file) => {
  const img = state.image,
    id = overrideTarget;
  if (!img) return;
  const decoded = await decode(file, [img.width, img.height]);
  if (img !== state.image) return;
  img.overrides[id] = decoded.source;
  renderControls();
  queue(true);
});
$('override').onclick = () => {
  overrideTarget = state.selected;
  $('map-file').click();
};
$('clear-override').onclick = () => {
  delete state.image.overrides[state.selected];
  if (state.selected === 'normal') state.settings.height.fromNormal = false;
  renderControls();
  queue(true);
};
$('import').onclick = () => $('source-file').click();
$('reset-map').onclick = () => {
  state.settings[state.selected] = defaultSettings()[state.selected];
  renderControls();
  queue();
};
$('seamless').onchange = () => {
  view.tile = state.seamless = $('seamless').checked;
  queue();
};
function mode(value) {
  view.mode = value;
  const flat = value === '2d';
  $('stage').classList.toggle('flat', value !== '3d');
  $('map-caption').hidden = !flat;
  $('rotate').disabled = value !== '3d';
  $('mode2d').setAttribute('aria-pressed', String(flat));
  $('mode3d').setAttribute('aria-pressed', String(value === '3d'));
  $('mode-gray').setAttribute('aria-pressed', String(value === 'gray'));
  if (value !== 'gray') {
    view.gray.play = false;
    if (view.zoom > 2) view.setZoom(2);
  }
  updateGrayControls();
  view.update();
  view.schedule();
}
function angleText(value) {
  return value == null
    ? '—'
    : value.toLocaleString('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '°';
}
function updateGrayControls() {
  const gray = view.mode === 'gray';
  $('gray-controls').hidden = !gray;
  $('ref-controls').hidden = !view.gray.reference;
  const labels = $('gray-captions');
  labels.hidden = !gray;
  labels.firstElementChild.textContent = view.gray.source === 'reference' ? 'Poly Haven' : 'Strata';
  labels.lastElementChild.hidden = view.gray.source !== 'both';
}
function showNormalDemo() {
  mode('gray');
  view.gray.source = view.gray.reference ? 'both' : 'strata';
  $('normal-source').value = view.gray.source;
  view.panX = view.panY = 0;
  view.gray.angle = 150;
  view.gray.play = false;
  view.setZoom(1.6);
  updateGrayControls();
}
$('mode-gray').onclick = () => mode('gray');
$('normal-source').onchange = () => {
  view.gray.source = $('normal-source').value;
  updateGrayControls();
  view.schedule();
};
$('light-angle').oninput = () => {
  view.gray.play = false;
  view.gray.angle = Number($('light-angle').value);
  view.update();
  view.schedule();
};
$('play-light').onclick = () => {
  view.gray.play = !view.gray.play;
  view.update();
  view.schedule();
};
$('mode2d').onclick = () => mode('2d');
$('mode3d').onclick = () => mode('3d');
$('shape').onchange = () => {
  view.shape = $('shape').value;
  view.schedule();
};
$('light').onchange = () => {
  view.light = $('light').value;
  view.schedule();
};
$('rotate').onclick = () => {
  view.spin = !view.spin;
  view.update();
  view.schedule();
};
$('smaller').onclick = () => view.setZoom(view.zoom / 1.15);
$('larger').onclick = () => view.setZoom(view.zoom * 1.15);
$('camera-reset').onclick = () => view.reset();
$('expand').onclick = run(async () => {
  const preview = $('preview');
  if (preview.classList.contains('expanded')) preview.classList.remove('expanded');
  else if (document.fullscreenElement) await document.exitFullscreen();
  else {
    try {
      await preview.requestFullscreen();
    } catch {
      preview.classList.add('expanded');
    }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('preview').classList.remove('expanded');
});
const stage = $('stage');
for (const event of ['dragenter', 'dragover'])
  stage.addEventListener(event, (e) => {
    e.preventDefault();
    stage.classList.add('drag-over');
  });
stage.addEventListener('dragleave', () => stage.classList.remove('drag-over'));
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) run(loadSource)(file);
});
document.addEventListener('paste', (e) => {
  if (modal.open || e.target.matches('input,textarea')) return;
  const file = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'));
  if (file) {
    e.preventDefault();
    run(loadSource)(file);
  }
});
$('library').onclick = () => {
  show(
    'Коллекция материалов',
    '<div class="library-list">' +
      examples
        .map(
          (sample, i) =>
            '<button class="sample" data-sample="' +
            i +
            '"><img src="./assets/' +
            sample.file +
            '" alt=""><strong>' +
            sample.name +
            '</strong><small>' +
            sample.group +
            '</small></button>',
        )
        .join('') +
      '</div>',
  );
  body.querySelectorAll('.sample').forEach(
    (button) =>
      (button.onclick = run(async () => {
        modal.close();
        await loadExample(examples[Number(button.dataset.sample)]);
      })),
  );
};
$('workshop').onclick = () => {
  modal.close();
  window.scrollTo({ top: 0, behavior: 'smooth' });
};
$('help').onclick = () =>
  show(
    'Как работать с материалом',
    '<div class="help-text"><p>Начните с образца или загрузите фотографию через «Импорт». Можно также перетащить файл на модель или вставить изображение из буфера обмена.</p><p>Выберите карту в нижней ленте. Режим 2D показывает её пиксели, а 3D объединяет цвет, нормали, гладкость, металличность и окклюзию на модели. Перетаскивайте модель для вращения, используйте колесо для масштаба.</p><p>Высота передаёт крупный рельеф, микрорельеф нормалей добавляет детали цвета. Осветление углублений и блики на фотографии могут исказить оценку. Для металла задайте его долю или загрузите маску вручную.</p><p>Собственную карту можно загрузить в любой канал. Для восстановления высоты из нормалей загрузите нормали OpenGL, выберите «Высота» и включите соответствующий переключатель. Опция DirectX меняет зелёный канал при выводе.</p><p>Бесшовный режим согласует противоположные края. Оцените стыки в режиме 2D. Рабочее разрешение — до 2048 пикселей по длинной стороне.</p><p>В меню «Проект» можно сохранить исходник с настройками, перенести рецепт через XML и обработать несколько фотографий. Изображения обрабатываются в браузере.</p></div>',
  );

function validatedSettings(input) {
  const out = defaultSettings();
  for (const m of maps)
    for (const spec of controls[m.id]) {
      const value = input?.[m.id]?.[spec.key];
      if (value !== undefined) out[m.id][spec.key] = checkedValue(spec, value);
    }
  if (input?.height?.detail !== undefined && input.height.fine === undefined)
    out.height.fine = legacyFine(input.height.detail);
  if (input?.height?.masks !== undefined) out.height.masks = checkedMasks(input.height.masks);
  return out;
}
async function saveProject() {
  if (!state.image) throw Error('Сначала откройте материал.');
  const { image, name, filename, category, seamless } = state;
  const project = {
    format: 'strata',
    exampleId: state.exampleId,
    version: 1,
    name,
    filename,
    category,
    seamless,
    settings: structuredClone(state.settings),
    selected: state.selected,
    overrides: {},
  };
  const encodeMap = async (data) => toDataURL(await encode(data, image.width, image.height));
  project.source = await encodeMap(image.source);
  for (const [id, data] of Object.entries(image.overrides)) project.overrides[id] = await encodeMap(data);
  download(new Blob([JSON.stringify(project)], { type: 'application/json' }), safeName(name) + '.strata');
  modal.close();
}
fileHandler($('project-file'), async (file) => {
  const token = ++inputToken;
  status('Открытие проекта…', true);
  try {
    await openProject(file, token);
  } catch (error) {
    if (token === inputToken)
      status(working ? 'Расчёт карт…' : mapsReady ? 'Готово' : 'Ошибка открытия', working);
    throw error;
  }
});
async function openProject(file, token) {
  let p;
  try {
    p = JSON.parse(await file.text());
  } catch {
    throw Error('Не удалось прочитать файл проекта.');
  }
  if (
    p?.format !== 'strata' ||
    p.version !== 1 ||
    typeof p.name !== 'string' ||
    typeof p.filename !== 'string'
  )
    throw Error('Выберите проект Strata версии 1.');
  const img = await fromDataURL(p.source),
    overrides = {},
    settings = validatedSettings(p.settings);
  for (const m of maps)
    if (p.overrides?.[m.id])
      overrides[m.id] = (await fromDataURL(p.overrides[m.id], [img.width, img.height])).source;
  const isBrick = p.exampleId === 'brick' && img.width === 1024 && img.height === 1024;
  const reference = isBrick ? await readReference() : null;
  if (token !== inputToken) return;
  if (!overrides.normal) settings.height.fromNormal = false;
  state.selected = maps.some((m) => m.id === p.selected) ? p.selected : 'normal';
  install(
    { ...img, overrides, reference },
    {
      name: p.name,
      exampleId: isBrick ? 'brick' : null,
      filename: p.filename,
      category: typeof p.category === 'string' ? p.category : 'Свой материал',
    },
    settings,
    p.seamless === true,
  );
  modal.close();
}
const exportNames = {
  base: 'BaseColor',
  height: 'Height',
  normal: 'Normal',
  metal: 'Metallic',
  smooth: 'Smoothness',
  ao: 'AO',
  edge: 'Edge',
  rough: 'Roughness',
};
async function mapFile(id, output, w, h, format) {
  let pixels = output[id];
  if (id === 'rough') pixels = output.smooth.map((v, i) => (i % 4 === 3 ? 255 : 255 - v));
  return encode(pixels, w, h, 'image/' + (format === 'jpg' ? 'jpeg' : format));
}
function exportDialog() {
  show(
    'Экспорт карт',
    '<div class="check-list">' +
      [...maps, { id: 'rough', name: 'Шероховатость' }]
        .map(
          (m) =>
            '<label><input type="checkbox" value="' +
            m.id +
            '" ' +
            (m.id === 'rough' ? '' : 'checked') +
            '>' +
            m.name +
            '</label>',
        )
        .join('') +
      '</div><label class="dialog-field">Формат изображения<select class="dialog-select" id="format"><option value="png">PNG · без потерь</option><option value="webp">WebP</option><option value="jpg">JPEG</option></select></label><p class="hint">Одна карта сохраняется изображением, несколько карт — ZIP-архивом. Шероховатость равна единице минус гладкость.</p><div class="dialog-actions"><button class="btn" id="only-selected">Только выбранная карта</button><button class="btn primary" id="write-export">' +
      icon('download') +
      'Скачать</button></div>',
  );
  const boxes = Array.from(body.querySelectorAll('[type=checkbox]'));
  $('only-selected').onclick = () => boxes.forEach((c) => (c.checked = c.value === state.selected));
  const button = $('write-export');
  button.onclick = run(async () => {
    const ids = boxes.filter((c) => c.checked).map((c) => c.value);
    if (!ids.length) throw Error('Выберите хотя бы одну карту.');
    const format = $('format').value;
    button.disabled = true;
    button.textContent = 'Подготовка…';
    try {
      await ready();
      const output = mapsReady,
        { width, height } = state.image,
        base = safeName(state.filename.replace(/\.[^.]+$/, ''));
      const entries = [];
      for (const id of ids)
        entries.push({
          name: base + '_' + exportNames[id] + '.' + format,
          blob: await mapFile(id, output, width, height, format),
        });
      if (entries.length === 1) download(entries[0].blob, entries[0].name);
      else download(await zip(entries), base + '_maps.zip');
      modal.close();
      toast('Карты подготовлены для скачивания.');
    } finally {
      button.disabled = false;
      button.textContent = 'Скачать';
    }
  });
}
$('export').onclick = exportDialog;

function recipeText() {
  const rows = ['<strata version="1" seamless="' + state.seamless + '">'];
  for (const map of maps)
    for (const { key } of controls[map.id])
      rows.push(
        '  <set map="' + map.id + '" key="' + key + '" value="' + state.settings[map.id][key] + '"/>',
      );
  for (const [i, mask] of state.settings.height.masks.entries())
    rows.push(
      `  <height-mask slot="${i + 1}" color="${mask.color ?? 'none'}" tolerance="${mask.tolerance}" offset="${mask.offset}"/>`,
    );
  rows.push('</strata>');
  return rows.join('\n');
}
function parseRecipe(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml'),
    root = doc.documentElement;
  if (doc.querySelector('parsererror') || root?.tagName !== 'strata' || root.getAttribute('version') !== '1')
    throw Error('Ожидается XML-рецепт Strata версии 1.');
  const settings = structuredClone(state.settings);
  const bool = (s) => {
    if (s === 'true') return true;
    if (s === 'false') return false;
    throw Error('Используйте true или false.');
  };
  const seamless = root.hasAttribute('seamless') ? bool(root.getAttribute('seamless')) : state.seamless;
  for (const el of root.children) {
    if (el.tagName === 'height-mask') {
      const slot = el.getAttribute('slot'),
        color = el.getAttribute('color');
      if (
        !['1', '2'].includes(slot) ||
        !color ||
        !el.getAttribute('tolerance')?.trim() ||
        !el.getAttribute('offset')?.trim()
      )
        throw Error('Проверьте параметры цветовой маски.');
      settings.height.masks[Number(slot) - 1] = {
        color: color === 'none' ? null : color,
        tolerance: Number(el.getAttribute('tolerance')),
        offset: Number(el.getAttribute('offset')),
      };
      settings.height.masks = checkedMasks(settings.height.masks);
      continue;
    }
    const id = el.getAttribute('map'),
      key = el.getAttribute('key'),
      str = el.getAttribute('value');
    if (el.tagName === 'set' && id === 'height' && key === 'detail' && str?.trim()) {
      settings.height.fine = legacyFine(Number(str));
      continue;
    }
    const spec = maps.some((m) => m.id === id) && controls[id].find((c) => c.key === key);
    if (el.tagName !== 'set' || !spec || str === null || !str.trim())
      throw Error('Неизвестная команда или параметр рецепта.');
    settings[id][key] = checkedValue(spec, typeof spec.value === 'boolean' ? bool(str) : Number(str));
  }
  if (settings.height.fromNormal && !state.image?.overrides.normal)
    throw Error('Для этого рецепта загрузите исходные нормали.');
  return { settings, seamless };
}
function recipeDialog() {
  show(
    'XML-рецепт',
    '<p class="hint">Перенесите параметры между материалами. Скопируйте рецепт или вставьте команды Strata в поле ввода.</p><textarea id="recipe-text" aria-label="Рецепт Strata XML" spellcheck="false"></textarea><div class="dialog-actions"><button class="btn" id="copy-recipe">Копировать</button><button class="btn primary" id="apply-recipe">Применить</button></div>',
  );
  $('recipe-text').value = recipeText();
  $('copy-recipe').onclick = run(async () => {
    const field = $('recipe-text');
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      $('copy-recipe').textContent = 'Скопировано';
    } catch {
      throw Error('Рецепт выделен. Нажмите Ctrl+C для копирования.');
    }
  });
  $('apply-recipe').onclick = run(() => {
    Object.assign(state, parseRecipe($('recipe-text').value));
    $('seamless').checked = view.tile = state.seamless;
    renderControls();
    queue();
    modal.close();
  });
}
function batchDialog() {
  show(
    'Пакетная обработка',
    '<p class="hint">Каждая фотография станет отдельным материалом с текущими параметрами генерации. Семь PNG-карт каждого материала будут сложены в отдельную папку ZIP-архива.</p><label class="dialog-field">Исходные фотографии<input id="batch-files" type="file" accept="image/png,image/jpeg,image/webp,image/bmp" multiple></label><p class="hint" id="batch-status" role="status"></p><div class="dialog-actions"><button class="btn primary" id="batch-run">Обработать и скачать</button></div>',
  );
  const button = $('batch-run'),
    feedback = $('batch-status');
  button.onclick = run(async () => {
    const files = Array.from($('batch-files').files);
    if (!files.length) throw Error('Выберите фотографии.');
    if (state.settings.height.fromNormal)
      throw Error('Для пакетной обработки выберите генерацию высоты из цвета.');
    const config = { settings: structuredClone(state.settings), seamless: state.seamless },
      entries = [];
    const batch = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    let canceled = false,
      rejectPending;
    const cancel = () => {
      canceled = true;
      batch.terminate();
      rejectPending?.(Error('Обработка отменена.'));
    };
    modal.addEventListener('close', cancel, { once: true });
    button.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        feedback.textContent = i + 1 + ' / ' + files.length + ' · ' + file.name;
        const image = await decode(file);
        if (canceled) return;
        const result = await new Promise((resolve, reject) => {
          rejectPending = reject;
          batch.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.maps));
          batch.onerror = (e) => reject(Error(e.message));
          batch.postMessage({ id: i, image, config });
        });
        if (canceled) return;
        const prefix = i + 1 + '_' + safeName(file.name.replace(/\.[^.]+$/, ''));
        for (const m of maps) {
          if (canceled) return;
          entries.push({
            name: prefix + '/' + exportNames[m.id] + '.png',
            blob: await encode(result[m.id], image.width, image.height),
          });
        }
      }
      const archive = await zip(entries);
      if (canceled) return;
      download(archive, 'strata_materials.zip');
      modal.close();
    } catch (error) {
      if (!canceled) throw error;
    } finally {
      batch.terminate();
      modal.removeEventListener('close', cancel);
      button.disabled = false;
    }
  });
}
$('project').onclick = () => {
  const entries = [
    ['save-project', 'save', 'Сохранить проект…', saveProject],
    ['load-project', 'folder', 'Открыть проект…', () => $('project-file').click()],
    ['recipe', 'code', 'XML-рецепт параметров', recipeDialog],
    ['batch', 'batch', 'Пакетная обработка…', batchDialog],
  ];
  show(
    'Проект',
    '<div class="dialog-menu">' +
      entries.map(([id, ic, text]) => '<button id="' + id + '">' + icon(ic) + text + '</button>').join('') +
      '</div>',
  );
  for (const [id, , , fn] of entries) $(id).onclick = run(fn);
};
buildCards();
selectMap('normal');
icons();
const requestedDemo = new URLSearchParams(location.search).get('example');
const demo = ['brick-normals', 'brick-relief'].includes(requestedDemo) ? requestedDemo : '';
loadExample(demo ? examples.find((sample) => sample.id === 'brick') : examples[0], demo).catch((e) => {
  jobError = e.message;
  status('Не удалось открыть образец');
  notifyWaiters();
  report(e);
});
