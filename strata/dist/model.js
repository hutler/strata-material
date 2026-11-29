export const maps = [
  { id: 'base', name: 'Базовый цвет', en: 'Base Color', channels: 'RGB', icon: 'palette' },
  { id: 'height', name: 'Высота', en: 'Height', channels: 'Gray', icon: 'layers' },
  { id: 'normal', name: 'Нормали', en: 'Normal', channels: 'RGB', icon: 'normal' },
  { id: 'metal', name: 'Металличность', en: 'Metallic', channels: 'Gray', icon: 'metal' },
  { id: 'smooth', name: 'Гладкость', en: 'Smoothness', channels: 'Gray', icon: 'drop' },
  { id: 'ao', name: 'Окклюзия', en: 'Ambient Occlusion', channels: 'Gray', icon: 'shadow' },
  { id: 'edge', name: 'Кромки', en: 'Edge', channels: 'Gray', icon: 'edge' },
];

// The same spec drives the inspector, project validation and recipe import.
const slider = (key, name, value, min, max, step) => ({ key, name, value, min, max, step });
const toggle = (key, name, value = false) => ({ key, name, value });
export const controls = {
  base: [
    slider('exposure', 'Экспозиция', 0, -1.5, 1.5, 0.05),
    slider('sat', 'Насыщенность', 1, 0, 2, 0.05),
    slider('delight', 'Убрать тени', 0, 0, 1, 0.01),
  ],
  height: [
    slider('contrast', 'Контраст', 1.3, 0.1, 4, 0.05),
    slider('coarse', 'Крупная форма', 1, 0, 3, 0.05),
    slider('medium', 'Средние детали', 1, 0, 3, 0.05),
    slider('fine', 'Мелкое зерно', 1, 0, 3, 0.05),
    toggle('invert', 'Инвертировать высоту'),
    toggle('fromNormal', 'Высота из загруженных нормалей'),
  ],
  normal: [
    slider('strength', 'Интенсивность', 3.2, 0, 8, 0.1),
    toggle('profile', 'Скос и детали по маске'),
    {
      key: 'maskSlot',
      name: 'Образец раствора',
      value: 1,
      options: ['Образец 1', 'Образец 2'],
      min: 1,
      max: 2,
    },
    slider('bevel', 'Ширина скоса, px при 1K', 4.5, 0, 12, 0.25),
    slider('faceChips', 'Сколы кирпича', 1, 0, 3, 0.05),
    slider('faceGrain', 'Зерно кирпича', 0.4, 0, 3, 0.05),
    slider('facePits', 'Мелкие выбоины', 0, 0, 2, 0.05),
    slider('mortarChips', 'Сколы раствора', 0, 0, 3, 0.05),
    slider('mortarGrain', 'Зерно раствора', 0, 0, 3, 0.05),
    slider('detail', 'Микрорельеф', 0.35, 0, 1, 0.01),
    toggle('dx', 'Инверсия Y (DirectX)'),
  ],
  metal: [
    slider('amount', 'Доля металла', 0, 0, 1, 0.01),
    slider('threshold', 'Порог яркости', 0.4, 0, 1, 0.01),
    slider('softness', 'Ширина перехода', 0.35, 0.02, 1, 0.01),
  ],
  smooth: [
    slider('level', 'Гладкость', 0.35, 0, 1, 0.01),
    slider('variation', 'Влияние цвета', 0.45, 0, 1, 0.01),
    toggle('invert', 'Инвертировать маску'),
  ],
  ao: [
    slider('strength', 'Глубина затенения', 1.6, 0, 5, 0.1),
    slider('radius', 'Радиус выборки', 12, 2, 48, 1),
  ],
  edge: [
    slider('gain', 'Выраженность', 2.5, 0, 8, 0.1),
    slider('width', 'Ширина кромки', 2, 1, 8, 1),
    toggle('invert', 'Инвертировать маску'),
  ],
};
export const defaultMask = (index) => ({ color: null, tolerance: 20, offset: index === 0 ? -0.55 : 0.25 });
export const defaultSettings = () => {
  const settings = Object.fromEntries(
    maps.map(({ id }) => [id, Object.fromEntries(controls[id].map(({ key, value }) => [key, value]))]),
  );
  settings.height.masks = [defaultMask(0), defaultMask(1)];
  return settings;
};

export function checkedMasks(masks) {
  if (!Array.isArray(masks) || masks.length !== 2) throw Error('Ожидаются два слота цветовых образцов.');
  return masks.map((mask) => {
    if (
      !mask ||
      !(mask.color === null || (typeof mask.color === 'string' && /^#[\da-f]{6}$/i.test(mask.color))) ||
      !Number.isFinite(mask.tolerance) ||
      mask.tolerance < 1 ||
      mask.tolerance > 100 ||
      !Number.isFinite(mask.offset) ||
      Math.abs(mask.offset) > 1
    )
      throw Error('Некорректные параметры цветовой маски.');
    return { color: mask.color?.toLowerCase() ?? null, tolerance: mask.tolerance, offset: mask.offset };
  });
}

export function legacyFine(detail) {
  return 0.25 + 1.5 * checkedValue({ name: 'Детализация', value: 0.5, min: 0, max: 1 }, detail);
}

export function checkedValue(spec, value) {
  if (spec.options && !Number.isInteger(value)) throw Error('Неизвестный вариант для «' + spec.name + '».');
  if (typeof spec.value === 'boolean' && typeof value === 'boolean') return value;
  if (typeof spec.value === 'number' && Number.isFinite(value) && value >= spec.min && value <= spec.max)
    return value;
  throw new Error('Недопустимое значение параметра «' + spec.name + '».');
}

export const examples = [
  { id: 'slate', name: 'Слоистая скала', file: 'slate.jpg', group: 'Камень' },
  { id: 'wood', name: 'Древесина', file: 'wood.jpg', group: 'Дерево' },
  { id: 'brick', name: 'Кирпичная кладка', file: 'brick.jpg', group: 'Кирпич' },
];

export function brickRelief() {
  const settings = defaultSettings().height;
  Object.assign(settings, { coarse: 0.7, medium: 2.1, fine: 0.35 });
  // A 3×3 sample from the vertical mortar joint at (194, 404) in brick.jpg.
  settings.masks[0] = { color: '#7f7b75', tolerance: 20, offset: -0.76 };
  return settings;
}

export function brickNormals() {
  return { ...defaultSettings().normal, profile: true, strength: 2, facePits: 1 };
}

export function resolveSettings(input = {}, preset = 'generic', strict = true) {
  const out = defaultSettings();
  if (preset === 'brick') {
    out.height = brickRelief();
    out.normal = brickNormals();
  } else if (preset === 'surface') {
    out.normal = { ...out.normal, profile: true, strength: 2 };
  } else if (preset !== 'generic') throw Error('Unknown preset: ' + preset);
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('Settings must be a JSON object.');
  if (strict)
    for (const id of Object.keys(input)) {
      if (!Object.hasOwn(controls, id)) throw Error('Unknown map in settings: ' + id);
      if (!input[id] || typeof input[id] !== 'object' || Array.isArray(input[id]))
        throw Error('Expected settings object for ' + id);
      for (const key of Object.keys(input[id])) {
        if (
          !controls[id].some((spec) => spec.key === key) &&
          !(id === 'height' && ['masks', 'detail'].includes(key))
        )
          throw Error('Unknown setting: ' + id + '.' + key);
      }
    }
  for (const { id } of maps)
    for (const spec of controls[id]) {
      const value = input[id]?.[spec.key];
      if (value !== undefined) out[id][spec.key] = checkedValue(spec, value);
    }
  if (input.height?.detail !== undefined && input.height.fine === undefined)
    out.height.fine = legacyFine(input.height.detail);
  if (input.height?.masks !== undefined) out.height.masks = checkedMasks(input.height.masks);
  return out;
}
