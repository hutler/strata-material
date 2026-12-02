# Strata

Strata превращает фотографию или сгенерированную текстуру поверхности в PBR-материал. Браузерная мастерская, Python-библиотека и CLI используют одно ядро и обрабатывают изображения локально.

## От фотографии кирпича до шести карт

Пресет `brick` выделяет раствор по цвету и опускает швы на карте высоты. По рельефу Strata рассчитывает нормали, а на лицевой стороне кирпича отдельно подчёркивает мелкие выбоины.

![Слева исходная кладка Red Brick 03. Справа карты Base Color, Normal DirectX, Height, Roughness, Ambient Occlusion и Metallic для того же участка.](docs/images/brick-pbr.jpg)

На карте Height тёмные участки соответствуют углублениям. Кирпич и раствор — диэлектрики, поэтому карта Metallic целиком чёрная. Цветовой исходник — Red Brick 03, автор Rob Tuytel (CC0). [Исходник на Poly Haven](https://polyhaven.com/a/red_brick_03) · [Карты в полном разрешении](unreal/StrataGallery/SourceArt/RedBrick)

## Воспроизвести через CLI

Понадобятся Python 3.10+ и Node.js 20+ в `PATH`. Обе команды запускаются из корня репозитория.

```sh
python -m pip install ./strata
strata bake strata/dist/assets/brick.jpg --preset brick --max-size 1024 --normal-y dx --maps base normal height rough ao metal --out .strata-output/brick
```

Команда записывает шесть PNG размером 1024 × 1024. Пути к ним перечислены в `.strata-output/brick/manifest.json`. Нормаль уже в формате DirectX для Unreal, поэтому при импорте оставьте **Flip Green Channel** выключенным. [Параметры CLI и Python API](strata/README.md)

## Материал в Unreal Engine

Кирпич виден на фасаде слева. Кадр из переулка по мотивам Карнаки снят в Unreal Engine 5.8.4 с высоты глаз игрока (168 см). Под боковым светом видны кромки кладки и стыки плит. При движении вдоль стены глубину швов передаёт parallax occlusion mapping (POM).

![Слева освещённая кирпичная кладка, в центре мощёная улица с аркой. Кадр переулка из Unreal Engine.](unreal/StrataGallery/Previews/Karnaca/Street_POM.png)

[Кирпич в движении с POM и без него](unreal/StrataGallery/Previews/Karnaca/BrickMotion.webp) · [Как открыть сцену и пройти по переулку](unreal/StrataGallery/README.md)

## Лицензия

Код, документация и оригинальные материалы Strata, включая версию 0.2.0, доступны по [лицензии MIT](LICENSE).

Исходные текстуры Red Brick 03 и Wood Planks Dirt от Poly Haven, эталонная карта нормалей кирпича и Rock 026 от ambientCG распространяются по CC0. [Источники и авторы](strata/README.md#источники) · [Условия Poly Haven](https://polyhaven.com/license) · [Условия ambientCG](https://docs.ambientcg.com/license/)
