# Strata Material Gallery

Откройте `StrataGallery.uproject` в Unreal Engine 5.8. Стартовая карта `/Game/Strata/Maps/KarnacaAlley` содержит переулок по мотивам Карнаки, собранный из шести материалов Strata. Проект проверен в Unreal Engine 5.8.4 на Windows.

## Переулок Карнаки

Нажмите **Play**, щёлкните по окну и используйте **WASD** и мышь. Для осмотра покрытий камера движется в горизонтальной плоскости на высоте 168 см над основной мостовой. **Esc** возвращает в редактор. В Outliner в папке **Cameras** доступны три сохранённых ракурса. Выберите **Pilot** для **Player eye**, **Brick inspection** или **Paving inspection**. Боковой солнечный свет задаёт **Late sun along the wall** в папке **Lighting**.

Для сравнения на месте откройте `/Game/Strata/Alley/Materials/MPC_AlleyRelief` и измените **POM Strength**. Значение **0** показывает базовый PBR с нормалями, **1** возвращает настроенный параллакс. Экземпляры `MI_Brick` и `MI_Paving` в той же папке содержат собственный **Height Ratio** (0,010 и 0,016). В `M_StrataPOM` штатная функция Unreal трассирует карту высоты за 12–40 шагов и передаёт координаты в BaseColor, NormalDX и ORM. Для кирпича используется копия карты высоты с LOD Bias 2 для сглаживания зерна в трассировке. Полная нормаль 1024 × 1024 сохраняет мелкую фактуру. Внешние контуры и отбрасываемые тени задаёт геометрия.

Сравнительные кадры сняты одним объективом при одинаковом положении солнца. В анимации обе камеры проходят один и тот же отрезок длиной 12 см вдоль кладки. [Вид игрока](Previews/Karnaca/Street_POM.png) · [Швы и сколы в двух режимах](Previews/Karnaca/ReliefComparison.jpg) · [Сравнение в движении](Previews/Karnaca/BrickMotion.webp)

## Галерея образцов

Карта `/Game/Strata/Maps/MaterialGallery` показывает каждую поверхность на панели и сфере. Верхний ряд — штукатурка, окрашенный чугун и известняковая мостовая. Нижний — кирпич, деревянные доски и сланец.

Для точного ракурса выберите **Gallery camera** в Outliner и включите **Pilot**. Для осмотра мелких деталей выйдите из камеры и приблизьтесь к панели. Поворот источника **Raking key** меняет направление скользящего света. [Кадр из Unreal](Previews/Gallery.png) · [Смена направления света](Previews/RakingLight.webp)

## Карты и материалы

В `SourceArt` лежат шесть наборов по 1024 × 1024. Каждый содержит шесть отдельных PNG и одну упакованную ORM. Относительные пути перечислены в [манифесте](SourceArt/manifest.json).

| Текстура | Настройка в Unreal | Назначение |
| --- | --- | --- |
| BaseColor | sRGB | Цвет поверхности |
| NormalDX | Normalmap, sRGB выключен | Нормали DirectX. Flip Green Channel выключен |
| ORM | Masks, sRGB выключен | R — Ambient Occlusion, G — Roughness, B — Metallic |
| Height | Grayscale, sRGB выключен | Относительная высота для POM в переулке и BumpOffset в галерее |

В `/Game/Strata/Materials` находятся общий материал `M_StrataSurface` и шесть экземпляров `MI_*`. Параметр `HeightRatio` по умолчанию равен нулю. Для параллакса на плоской поверхности увеличивайте его небольшими шагами, например с 0,01. Исходные отдельные карты AO, Roughness и Metallic также доступны в PNG. Для переноса в другой проект используйте **Asset Actions → Migrate** на нужных экземплярах.

## Происхождение

Три материала Карнаки используют созданные в ImageGen исходники и версию нормалей Strata с усиленным микрорельефом. Кирпич использует пресет `brick` с обработкой выбоин. Для древесины и сланца карты рассчитаны из цветовых фотографий Strata. Кирпич и древесина основаны на материалах Rob Tuytel из Poly Haven, скала — на Rock 026 из ambientCG. [Red Brick 03](https://polyhaven.com/a/red_brick_03) · [Wood Planks Dirt](https://polyhaven.com/a/wood_planks_dirt) · [Rock 026](https://ambientcg.com/view?id=Rock026)

## Пересборка

Готовая сцена открывается из сохранённых ресурсов. Для обновления подготовленных PNG в исходном репозитории выполните `python Tools/prepare_textures.py` из каталога проекта с установленным `strata-material`. В редакторе запустите `Tools/build_gallery.py` через **Tools → Execute Python Script** для импорта карт и обновления сцены. `Tools/capture_gallery.py` сохраняет общий кадр в `Previews`, крупные планы и кадры движения света — в `Saved`.

Для пересборки переулка запустите `Tools/build_alley.py` в редакторе. Скрипт создаёт архитектуру через Geometry Scripting и назначает материалы из импортированных текстур Strata. Затем запустите `Tools/capture_alley.py` на карте переулка для записи шести PNG в `Previews/Karnaca` и пар кадров движения в `Saved/AlleyMotion`. Команда `python Tools/preview_alley.py` с установленным Pillow собирает сравнение и анимацию.
