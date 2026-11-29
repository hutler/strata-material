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
    slider('detail', 'Детализация', 0.5, 0, 1, 0.01),
    toggle('invert', 'Инвертировать высоту'),
    toggle('fromNormal', 'Высота из загруженных нормалей'),
  ],
  normal: [
    slider('strength', 'Интенсивность', 3.2, 0, 8, 0.1),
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
export const defaultSettings = () =>
  Object.fromEntries(
    maps.map(({ id }) => [id, Object.fromEntries(controls[id].map(({ key, value }) => [key, value]))]),
  );

export function checkedValue(spec, value) {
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
