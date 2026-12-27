# Orvi Launcher

Главный экран для Android в стиле Omarchy: темы, виджеты, строка для приложений и ИИ, а по желанию
полноценный Arch Linux внутри телефона без root. Нужен arm64 и Android 10+.

Это изменённая версия [Omalauncher](https://github.com/SimonSchubert/omalauncher) 2.3.0 Саймона Шуберта (MIT).
Orvi Launcher не связан с автором Omalauncher, Omarchy или Arch Linux.

## Скачать

[Releases](https://github.com/daringat629-ai/marin/releases) → `OrviLauncher.apk`. Ставится рядом с оригиналом,
данные у них раздельные. Обновления ставятся поверх.

## Что здесь своё

- **Нова в строке.** Нижняя строка спрашивает Нову через мост `novapanel` в Termux (`127.0.0.1:8787`), Linux для этого
  не нужен. Есть экран чата с потоковым ответом, состоянием сервисов, запуском и остановкой.
- **Чёрно-белая тема** Vantablack по умолчанию, остальные 22 темы на месте.
- Своё имя, иконка, пакет `kg.orvi.launcher` и проверка обновлений в этом репозитории.
- Убраны объявления автора Omalauncher и его «зал славы» из настроек.

## Подключить Нову

1. Запусти `novapanel` в Termux.
2. Там же: `cat ~/nova/etc/panel.token`.
3. В лаунчере: настройки → нова → связь, вставь токен.

Токен хранится только в данных приложения и не попадает ни в экспорт, ни в облачную копию Android.

## Как устроено

| Папка | Что внутри |
| --- | --- |
| `app/` | приложение: Kotlin, Jetpack Compose, C через JNI |
| `app/.../nova/`, `ui/settings/NovaScreen.kt` | связь с Новой и её экран |
| `app/.../wayland/` | Wayland-сервер: окна Linux как отдельные задачи Android |
| `app/.../linux/` | proot, установка Arch, pacman, ИИ-агенты |
| `app/.../widgets/`, `owl/` | движок виджетов и язык OWL |
| `app/.../theme/` | темы Omarchy |
| `scripts/`, `patches/` | сборка proot, терминала и распознавания речи |

Подробно: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Язык виджетов:
[app/src/main/assets/widgets/README.md](app/src/main/assets/widgets/README.md).

## Сборка

GitHub Actions собирает APK при каждом push в ветку `orvi-launcher`. Вручную:

```sh
./scripts/fetch-proot.sh
./scripts/fetch-ghostty-vt.sh
JAVA_HOME=<JDK 17> ./scripts/fetch-sherpa.sh
./gradlew :app:assembleFossRelease
```

Ключ подписи `app/orvi.jks` лежит в открытом репозитории, чтобы сборки ставились поверх друг друга. Он не секретный:
ставь APK только отсюда. Для своего ключа создай `keystore.properties`.

## Лицензия

MIT, см. [LICENSE](LICENSE); чужие файлы перечислены в [THIRD_PARTY.md](THIRD_PARTY.md). В APK входит proot (GPL-2.0),
его исходники собираются `scripts/fetch-proot.sh` с патчами из `patches/proot`.
