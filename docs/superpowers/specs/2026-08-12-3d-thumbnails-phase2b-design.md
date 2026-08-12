# 3D Model Thumbnails — Phase 2b Design Spec

- **Дата:** 2026-08-12
- **Статус:** Approved (design)
- **Предыдущие фазы:** Фаза 1 (three.js viewer, с thumbnail-режимом) и Фаза 2a (`IPreviewHandler`, работает в Explorer) — завершены.
- **Родительская спека:** `docs/superpowers/specs/2026-08-12-3d-model-explorer-preview-design.md`

## 1. Цель и область применения

Показывать **миниатюры 3D-моделей в списке файлов Explorer** (иконки в видах «Огромные/Крупные значки») через `IThumbnailProvider`. Миниатюра — отрендеренный кадр модели на **прозрачном фоне** (32bpp ARGB), вращаемой/масштабируемой не требуется (статичный кадр).

Это **Фаза 2b** — оставшаяся точка интеграции из спеки. Вместе с Фазой 2a (панель предпросмотра) даёт полное расширение.

### Поддерживаемые форматы

OBJ, STL, glTF (`.gltf`/`.glb`, включая DRACO), FBX, 3DS — через готовый viewer Фазы 1.

### Целевая платформа

Windows 10 (1809+) / Windows 11, x64. WebView2 Runtime. .NET Framework 4.8.

## 2. Главный риск и его разрешение

`IThumbnailProvider.GetThumbnail(uint cx)` — **синхронный** COM-метод: Shell вызывает его в суррогате `dllhost.exe` и ждёт `HBITMAP`. WebView2 асинхронен и требует message pump.

**Решение:** `GetThumbnail` запускает отдельный STA-рабочий поток с WinForms message pump (`Application.Run`), на котором создаётся скрытая (offscreen) WebView2 размера `cx×cx`; навигация viewer'ом в thumbnail-режиме; ожидание загрузки модели (polling через `ExecuteScriptAsync`); `CapturePreview` → PNG → 32bpp ARGB Bitmap → premultiplied-alpha DIB → HBITMAP. Главный поток суррогата блокирует `Task.Wait(таймаут 5 с)`; при таймауте/ошибке возвращается `null` (Explorer показывает дефолт-иконку типа файла).

## 3. Архитектура

```
Explorer (список файлов) → IThumbnailProvider.GetThumbnail(cx)   [поток суррогата, STA]
   │
   ▼
ModelThumbnailProvider : SharpThumbnailServer        ← COM-обёртка (SharpShell)
   │  делегирует в ThumbnailCapture; возвращает HBITMAP (или null)
   ▼
ThumbnailCapture                                       ← оркестрация захвата на рабочем STA-потоке
   │  1) скрытая форма cx×cx + WebView2 (DefaultBackgroundColor=Transparent, --disable-gpu)
   │  2) виртуальные хосты: viewer.app → Web/, model.local → папка файла
   │  3) navigate: viewer.app/index.html?mode=thumbnail&model=model.local/<file>&size=cx
   │  4) poll ExecuteScriptAsync window.__viewerStatus === 'loaded' (до таймаута)
   │  5) CoreWebView2.CapturePreview → PNG stream
   │  6) PNG → Bitmap(32bpp ARGB) → premultiply alpha → DIB section → HBITMAP
   │  таймаут 5 c → null
   ▼
возврат HBITMAP в Explorer (Windows кеширует в thumbcache.db)
```

### Границы модулей

- **`ModelThumbnailProvider`** — тонкая COM-обёртка (наследник SharpShell `SharpThumbnailServer`). Получает путь к файлу + `cx`, вызывает `ThumbnailCapture`, возвращает HBITMAP/null. Не знает про WebView2 напрямую.
- **`ThumbnailCapture`** — оркестрация захвата: рабочий STA-поток + message pump, скрытая WebView2, виртуальные хосты, polling, CapturePreview, конвертация в HBITMAP. Не знает про COM.
- **`WebView2Host`** (расширяется из Фазы 2a) — переиспользуется для thumbnail-варианта: общий `GetEnvironmentAsync` (shared env, `--disable-gpu`), виртуальные хосты, `BuildThumbnailUrl`. Добавляется `CapturePreviewAsync` + режим `DefaultBackgroundColor=Transparent`.
- **Viewer (Фаза 1)** — thumbnail-режим: одно небольшое расширение для прозрачного фона (см. §5).

### Технологический стек

Тот же, что в Фазе 2a: .NET Framework 4.8 + WinForms + SharpShell (`SharpThumbnailServer`) + Microsoft.Web.WebView2. Тот же `Web/`-бандл Фазы 1.

## 4. Ключевые решения (на базе уроков Фазы 2a)

| Решение | Обоснование |
|---|---|
| Отдельный STA-рабочий поток + `Application.Run`/`ExitThread` | Запускает message pump для WebView2; главный поток суррогата блокирует `Task.Wait`. Чистое разделение sync↔async. |
| Скрытая (offscreen) WebView2 размера cx×cx | `CapturePreview` захватывает кадр независимо от видимости HWND. |
| `--disable-gpu` (уже в shared env) | Урок 2a: без него композитинг в суррогате ломается (белый экран, душится rAF). |
| `CoreWebView2Controller.DefaultBackgroundColor = Transparent` | Прозрачный фон миниатюры — ваш выбор. |
| Polling `window.__viewerStatus` через `ExecuteScriptAsync` | Урок 2a: `WebMessageReceived`/postMessage в суррогате ненадёжен; `ExecuteScriptAsync` работает стабильно. |
| 32bpp **premultiplied-alpha DIB** → HBITMAP | Explorer уважает альфу миниатюр только у такого HBITMAP. Обычный `Bitmap.GetHbitmap` теряет альфу. |
| Таймаут 5 с → `null` | Проще плейсхолдера; Explorer → дефолт-иконка. Windows кеширует миниатюры, повторных запросов мало. |

## 5. Изменения в viewer (минимальные)

- `WebGLRenderer({ alpha: true })` — для прозрачного захвата.
- **thumbnail-режим:** `scene.background = null`, `renderer.setClearColor(0x000000, 0)`, CSS `#app`/`body` прозрачный → кадр содержит только модель с альфой.
- **interactive-режим:** без изменений — тёмный фон (`scene.background`/CSS), прозрачный canvas поверх него выглядит так же.
- Параметр `size` уже поддерживается в Фазе 1 (`parseViewerParams`); viewer в thumbnail-режиме использует его для размера canvas.

## 6. Построение URL миниатюры (тестируемое ядро)

Чистая функция (unit-тест):

```
BuildThumbnailUrl(filePath, cx)
  → modelName = Path.GetFileName(filePath)
  → modelUrl  = MODEL_ORIGIN + "/" + urlEncode(modelName)
  → return VIEWER_ORIGIN + "/index.html?mode=thumbnail&model=" + urlEncode(modelUrl) + "&size=" + cx
```

Пример: `BuildThumbnailUrl(@"C:\models\duck.glb", 256)` →
`https://viewer.app/index.html?mode=thumbnail&model=https%3A%2F%2Fmodel.local%2Fduck.glb&size=256`

## 7. Поток данных

1. `GetThumbnail(cx)` → `ThumbnailCapture.RunAsync(filePath, cx)` (запускает STA-поток, возвращает `Task<HBITMAP>`).
2. Рабочий STA-поток: скрытая форма `cx×cx`; WebView2 с `alpha`, `--disable-gpu`, `DefaultBackgroundColor=Transparent`.
3. Регистрируются виртуальные хосты `viewer.app` (→ `Web/`) и `model.local` (→ папка файла).
4. `Navigate(BuildThumbnailUrl(filePath, cx))`.
5. Цикл polling: каждые ~100 мс `ExecuteScriptAsync` читать `window.__viewerStatus`; до `'loaded'` или истечения таймаута.
6. По `'loaded'`: короткая пауза (~50 мс) на финальный рендер, затем `CoreWebView2.CapturePreview` (формат PNG) → stream.
7. PNG → `System.Drawing.Bitmap` (32bpp ARGB) → premultiply alpha → `CreateDIBSection` (32bpp) → HBITMAP.
8. `Application.ExitThread()`; `tcs.SetResult(hbitmap)`.
9. Главный поток: `tcs.Task.Wait(5000)` → вернуть HBITMAP; иначе `null`.

## 8. Обработка ошибок и граничные случаи

| Случай | Поведение |
|---|---|
| WebView2 Runtime отсутствует | `null` (Explorer → дефолт-иконка). В лог пишется причина. |
| Модель не загрузилась за таймаут | `null`. |
| `CapturePreview` не отдал PNG | `null`. |
| Очень большая модель | Таймаут 5 с → `null` (модель не успела отрендериться). Допустимо: повторный запрос может попасть в кеш Windows позже. |
| Concurrency: несколько миниатюр сразу | Каждый `GetThumbnail` создаёт свой рабочий поток + WebView2; общий shared-environment на процесс (урок 2a про `ERROR_BUSY`). |
| Суррогат `dllhost` перезапускается | Свежий процесс → свежий environment; проблем нет. |
| Файл занят/недоступен | Модель не грузится → таймаут → `null`. |
| Mark-of-the-Web | На миниатюры влияет так же, как на предпросмотр (урок 2a) — `Unblock-File` для тестовых файлов. |

## 9. Стратегия тестирования

- **xUnit (.NET Framework 4.8):**
  - `BuildThumbnailUrl(path, cx)` — корректный URL, urlencode, размер.
  - Premultiply-alpha преобразование + ARGB→DIB → HBITMAP — на синтетическом 32bpp Bitmap (пиксель с известной альфой → проверить, что HBITMAP 32bpp и альфа прошла).
  - Это тестируемое ядро Фазы 2b.
- **Интеграционно (ручное):** после регистрации и перезапуска Explorer (`taskkill explorer & start`), открыть папку с `.glb .gltf .obj .stl .fbx .3ds`, вид «Огромные значки» — проверить, что иконки стали 3D-моделями на прозрачном фоне. Чек-лист пополняется в `docs/manual-test.md`.

## 10. Регистрация и сборка

- Тот же `ModelPreviewer.Shell.dll`. `ModelThumbnailProvider` — отдельный COM-класс (свой `[Guid]`, `[COMServerAssociation(AssociationType.FileExtension, …)]`, `[DisplayName]`) в той же сборке.
- Регистрируется тем же `ModelPreviewer.Shell.Register.exe` (`InstallServer` + `RegisterServer`) — он инстанцирует и превью-, и thumbnail-серверы (или два `new`).
- Сборка: `dotnet build`; `Web/`-бандл уже копируется рядом с DLL (Фаза 2a).
- x64, .NET Framework 4.8.

## 11. Структура проекта (Phase 2b — дополнения)

```
src/ModelPreviewer.Shell/
├── Thumbnails/
│   ├── ModelThumbnailProvider.cs     # SharpThumbnailServer — COM-обёртка
│   └── ThumbnailCapture.cs           # STA-поток + WebView2 + CapturePreview + HBITMAP
├── Hosting/
│   └── WebView2Host.cs               # + CapturePreviewAsync, BuildThumbnailUrl, прозрачный bg
├── Interop/
│   └── ArgbBitmap.cs                 # 32bpp premultiplied-alpha DIB → HBITMAP (чистая, тестируемая)
└── Preview/…                         # (без изменений из 2a)
tests/ModelPreviewer.Shell.Tests/
├── ThumbnailUrlTests.cs              # BuildThumbnailUrl
└── ArgbBitmapTests.cs                # premultiply + DIB
```

## 12. За пределами scope (out of scope)

- Интерактивность миниатюр (вращение в иконке) — статичный кадр.
- Кастомный плейсхолдер-битмап при ошибке (`null` → дефолт-иконка).
- Ленивая генерация + ручной кеш миниатюр (упомянутый в родительской спеке fallback) — не нужен: таймаут→null проще, Windows кеширует.
- Анимация скелетных моделей в миниатюре.
- MSI-инсталлятор — Фаза 3.
