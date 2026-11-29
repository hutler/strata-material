# Strata Material Gallery

Откройте `StrataGallery.uproject` в Unreal Engine 5.8. Проект проверен в 5.8.4 на Windows. Стартовая карта `/Game/Strata/Maps/MaterialGallery` показывает каждую поверхность на панели и сфере. Верхний ряд — штукатурка, окрашенный чугун и известняковая мостовая. Нижний — кирпич, деревянные доски и сланец.

Для точного ракурса выберите **Gallery camera** в Outliner и включите **Pilot**. Для осмотра мелких деталей выйдите из камеры и приблизьтесь к панели. Поворот источника **Raking key** меняет направление скользящего света. [Кадр из Unreal](Previews/Gallery.png) · [Смена направления света](Previews/RakingLight.webp)

## Карты и материалы

В `SourceArt` лежат шесть наборов по 1024 × 1024. Каждый содержит шесть отдельных PNG и одну упакованную ORM. Относительные пути перечислены в [манифесте](SourceArt/manifest.json).

| Текстура | Настройка в Unreal | Назначение |
| --- | --- | --- |
| BaseColor | sRGB | Цвет поверхности |
| NormalDX | Normalmap, sRGB выключен | Нормали DirectX. Flip Green Channel выключен |
| ORM | Masks, sRGB выключен | R — Ambient Occlusion, G — Roughness, B — Metallic |
| Height | Grayscale, sRGB выключен | Относительная высота для BumpOffset |

В `/Game/Strata/Materials` находятся общий материал `M_StrataSurface` и шесть экземпляров `MI_*`. Параметр `HeightRatio` по умолчанию равен нулю. Для параллакса на плоской поверхности увеличивайте его небольшими шагами, например с 0,01. Исходные отдельные карты AO, Roughness и Metallic также доступны в PNG. Для переноса в другой проект используйте **Asset Actions → Migrate** на нужных экземплярах.

## Происхождение

Три материала Карнаки используют созданные в ImageGen исходники и версию нормалей Strata с усиленным микрорельефом. Кирпич использует пресет `brick` с обработкой выбоин. Для древесины и сланца карты рассчитаны из цветовых фотографий Strata. Кирпич и древесина основаны на материалах Rob Tuytel из Poly Haven, скала — на Rock 026 из ambientCG. [Red Brick 03](https://polyhaven.com/a/red_brick_03) · [Wood Planks Dirt](https://polyhaven.com/a/wood_planks_dirt) · [Rock 026](https://ambientcg.com/view?id=Rock026)

## Пересборка

Готовая сцена открывается из сохранённых ресурсов. Для обновления подготовленных PNG в исходном репозитории выполните `python Tools/prepare_textures.py` из каталога проекта с установленным `strata-material`. В редакторе запустите `Tools/build_gallery.py` через **Tools → Execute Python Script** для импорта карт и обновления сцены. `Tools/capture_gallery.py` сохраняет общий кадр в `Previews`, крупные планы и кадры движения света — в `Saved`.
