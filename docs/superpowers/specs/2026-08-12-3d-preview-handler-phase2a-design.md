# 3D Model Preview Handler — Phase 2a Design Spec

- **Дата:** 2026-08-12
- **Статус:** Approved (design)
- **Предыдущая фаза:** Фаза 1 (`ModelPreviewer.Viewer`, three.js вьюер) — завершена, валидирована.
- **Родительская спека:** `docs/superpowers/specs/2026-08-12-3d-model-explorer-preview-design.md`

## 1. Цель и область применения

Встроить готовый three.js-вьюер (Фаза 1) в Windows Explorer как **интерактивную панель предпросмотра** (`IPreviewHandler`): пользователь выделяет файл 3D-модели → в панели предпросмотра Explorer появляется вращаемая/зумируемая модель с тулбаром режимов рендера и освещения.

### Это Фаза 2a (из двух)

Фаза 2 декомпозирована по уровню риска:
- **Фаза 2a (эта спека):** `IPreviewHandler` — низкий риск, WebView2 в видимом HWND. Даёт немедленную ценность.
- **Фаза 2b (отдельная спека позже):** `IThumbnailProvider` — риск №1 (асинхронная генерация миниатюр через WebView2 без видимого окна).

### Поддерживаемые форматы

OBJ, STL, glTF (`.gltf`/`.glb`, включая DRACO), FBX, 3DS — через готовый вьюер Фазы 1.

### Целевая платформа

- Windows 10 (1809+) / Windows 11, x64.
- WebView2 Runtime (предустановлен на Win11; на Win10 — определяется в рантайме, при отсутствии показывается сообщение).
- .NET Framework 4.8 (предустановлен; targeting pack и VS2022 MSBuild присутствуют в среде сборки).

## 2. Архитектура

COM-сервер (DLL) на .NET Framework 4.8 + SharpShell. Explorer создаёт наш `IPreviewHandler` в суррогатном процессе `prevhost.exe`; тот размещает WebView2 со встроенным бандлом вьюера.

```
Explorer выделяет duck.glb
   │  Shell вызывает IPreviewHandler в prevhost.exe
   ▼
ModelPreviewHandler : SharpPreviewHandler        ← COM-обёртка (SharpShell)
   │  SelectedFilePath = C:\models\duck.glb
   ▼
ModelPreviewControl : UserControl                ← WinForms-хост для WebView2
   │  создаёт WebView2 в HWND панели, показывает «Загрузка…»
   ▼
WebView2Host                                      ← жизненный цикл WebView2 + маппинги + URL
   │  1) EnsureCoreWebView2Async (рантайм Edge)
   │  2) SetVirtualHostToFolderMapping("https://viewer.app", …, Web/)   ← бандл Фазы 1
   │  3) SetVirtualHostToFolderMapping("https://model.local", …, папка файла)
   │  4) Navigate(BuildPreviewUrl(filePath))
   ▼
Three.js-вьюер (Фаза 1) грузит модель → OrbitControls + тулбар
```

### Границы модулей

Каждый модуль можно понять без чтения его внутренностей; внутренности можно менять, не ломая потребителей.

- **`ModelPreviewHandler`** — тонкая COM-обёртка (наследник SharpShell `SharpPreviewHandler`). Получает `SelectedFilePath`, создаёт `ModelPreviewControl`, передаёт путь. Не знает про WebView2.
- **`ModelPreviewControl`** — WinForms `UserControl`, владеет компонентом `WebView2`. Делегирует настройку в `WebView2Host`. Обрабатывает resize и `Dispose`. Показывает состояние «Загрузка…» до готовности WebView2 и сообщение об ошибке при сбое.
- **`WebView2Host`** — инкапсулирует: async-инициализацию WebView2, регистрацию виртуальных хостов, построение URL просмотра (`BuildPreviewUrl` — чистая логика), навигацию. Не знает про COM/Shell.
- **`Web/`** — staged-бандл Фазы 1 (результат `copy-to-shell.js`), копируется в выходной каталог сборки как content.

### Технологический стек

- **.NET Framework 4.8** + WinForms (рантайм предустановлен; не нужно тащить .NET 8 в `prevhost.exe`).
- **SharpShell** (NuGet) — убирает рутину COM/реестра: базовый класс `SharpPreviewHandler`, атрибуты ассоциаций расширений, авто-регистрация через `ServerRegistrationManager`.
- **Microsoft.Web.WebView2** (NuGet) — рендер на движке Edge Chromium; hosts three.js-вьюер без изменений.

## 3. Ключевая техника — виртуальные хосты WebView2

Вьюер (источник `https://viewer.app`) должен загрузить и **себя** (index.html, JS-бандл, DRACO-декодер), и **файл модели + соседние текстуры**. Прямой `file://` из https-источника блокируется безопасностью WebView2. Решение — два виртуальных хоста:

| Виртуальный хост | Папка на диске | Что отдаёт |
|---|---|---|
| `https://viewer.app` | `<каталог DLL>\Web\` (бандл Фазы 1) | Вьюер: `index.html`, ассеты, `/draco/draco_decoder.wasm` |
| `https://model.local` | родительская папка выделенного файла модели | Сам файл (`.glb` и т.д.) + внешние `.png`/`.bin`/`.mtl` рядом с ним |

Вьюер Фазы 1 остаётся **без изменений**:
- `loadModel('https://model.local/duck.glb')` → `setPath('https://model.local/')` → внешние текстуры резолвятся туда же.
- DRACO-декодер грузится с `https://viewer.app/draco/` (абсолютный путь `/draco/` резолвится от origin вьюера).
- Оба виртуальных хоста разрешают cross-origin доступ ресурсов (`CoreWebView2.SetVirtualHostToFolderMapping` с `Allow`), чтобы вьюер (`viewer.app`) мог читать файлы модели с `model.local`.

## 4. Построение URL (тестируемое ядро)

Чистая функция, не зависящая от WebView2/COM — единица unit-тестирования:

```
const VIEWER_ORIGIN = "https://viewer.app";
const MODEL_ORIGIN  = "https://model.local";

BuildPreviewUrl(string filePath)
  → folder    = Path.GetDirectoryName(filePath)            // "C:\models"
  → modelName = Path.GetFileName(filePath)                  // "duck.glb"
  → modelUrl  = MODEL_ORIGIN + "/" + urlEncode(modelName)
  → return VIEWER_ORIGIN + "/index.html?mode=interactive&model=" + urlEncode(modelUrl)
```

Пример: `BuildPreviewUrl("C:\models\duck.glb")` →
`https://viewer.app/index.html?mode=interactive&model=https%3A%2F%2Fmodel.local%2Fduck.glb`

`VIEWER_ORIGIN` и `MODEL_ORIGIN` — именованные константы (не строковая замена origin'ов). Кодируется имя файла (пробелы/кириллица в путях). Папка модели передаётся отдельным аргументом в `WebView2Host.InitializeAsync` для регистрации виртуального хоста.

## 5. Поток данных

1. Shell → `ModelPreviewHandler.DoPreview()` (вызывается при показе панели).
2. Handler создаёт `ModelPreviewControl`, передаёт `SelectedFilePath`.
3. Control показывает «Загрузка модели…» и вызывает `WebView2Host.InitializeAsync(parentHWND, modelFolder)`.
4. `WebView2Host`:
   a. `EnsureCoreWebView2Async()` — запуск рантайма Edge (async; Control остаётся в состоянии «Загрузка…»).
   b. Регистрирует `https://viewer.app` → папка `Web/` рядом с DLL.
   c. Регистрирует `https://model.local` → `modelFolder` (родительская папка файла).
   d. Навигация: `controller.CoreWebView2.Navigate(BuildPreviewUrl(filePath))`.
5. Вьюер Фазы 1 загружает модель, включает OrbitControls и тулбар.
6. `IPreviewHandler.SetFocus()` / `SetWindow(rect)` передаются в WebView2 (фокус ввода, resize).
7. При закрытии панели — `Dispose()` освобождает WebView2 (controller.Close(), environment корректно завершается).

## 6. Жизненный цикл WebView2 в prevhost.exe

WebView2 требует HWND и message pump. Суррогат `prevhost.exe` имеет цикл сообщений для COM; WinForms-`UserControl` предоставляет HWND и интегрируется с этим циклом. Async-инициализация (`EnsureCoreWebView2Async`) завершается в этом контексте.

Особые случаи:
- Повторный показ/скрытие панели — `prevhost.exe` может переиспользовать процесс; handler должен корректно пересоздавать контрол или переиспользовать WebView2.
- Рантайм WebView2 отсутствует — `EnsureCoreWebView2Async` бросает; Control показывает сообщение об установке Evergreen Runtime.

## 7. Обработка ошибок и граничные случаи

| Случай | Поведение |
|---|---|
| WebView2 Runtime не установлен | В панели: сообщение «Установите WebView2 Runtime» со ссылкой на Microsoft. |
| Нет доступа к папке модели | Вьюер Фазы 1 уже показывает свою ошибку загрузки (реализовано в Фазе 1). |
| Нераспознанное/битое расширение | Вьюер Фазы 1: сообщение «Файл модели не найден или недоступен» (Фаза 1, formatLoadError). |
| Очень большая модель | Вьюер рендерит с задержкой; индикатор «Загрузка…» показывается до первого кадра. |
| Файл без расширения или неподдерживаемого типа | SharpShell регистрирует handler только на целевые расширения; для прочих Shell его не вызовет. |
| Модель на сетевом/несколько папок текстур | Только родительская папка доступна через `model.local` (текстуры должны лежать рядом — стандарт для glTF/FBX). |

## 8. Стратегия тестирования

- **xUnit (.NET Framework 4.8):**
  - `WebView2Host.BuildPreviewUrl(path)` — чистая логика: корректный URL, корректный urlencode имени файла (пробелы, кириллица), обработка пути без папки, замена origin в model-URL.
  - Это тестируемое ядро Фазы 2a.
- **Интеграционно (ручное):** зарегистрировать DLL per-user (`ServerRegistrationManager`), открыть Explorer, включить панель предпросмотра, выделить по очереди `.glb .gltf .obj .stl .fbx .3ds` — проверить, что модель отображается, вращается, зумится, тулбар работает. Чек-лист в `docs/manual-test.md`.
- **COM/WebView2-интеграцию не автоматизируем** (нужен живой Explorer) — осознанный компромисс, как и в Фазе 1.

## 9. Сборка и регистрация

- **Сборка:** MSBuild (VS2022, полный путь, т.к. не на PATH) собирает `src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj` (target `net48`, `Platform = x64`, packages: SharpShell, Microsoft.Web.WebView2). Pre-build: копирование `Web/` (staged-бандл Фазы 1) в выходной каталог как content; если `Web/` пуст — предупреждение.
- **Регистрация (dev):** машинная (HKLM), **требует прав админа** — SharpShell не имеет per-user режима (`RegistrationType` только `OS32Bit`/`OS64Bit`, его `PreviewHandlerRegistrar` пишет в HKLM). Это стандарт для COM preview-handler'ов. Выполняется консольным инструментом `ModelPreviewer.Shell.Register.exe` (запуск с UAC) через `ServerRegistrationManager.InstallServer`+`RegisterServer`. Ассоциации: `.obj .stl .gltf .glb .fbx .3ds`.
- **Per-machine регистрация** через MSI — Фаза 3 (инсталлятор).
- **Bitness:** x64 (под современный `explorer.exe`/`prevhost.exe`).

## 10. Структура проекта (Phase 2a)

```
src/ModelPreviewer.Shell/
├── ModelPreviewer.Shell.csproj          # net48, x64, SharpShell + WebView2
├── Packages/                            # (восстановляется NuGet)
├── Preview/
│   ├── ModelPreviewHandler.cs           # SharpPreviewHandler — COM-обёртка
│   └── ModelPreviewControl.cs           # UserControl, владеющий WebView2
├── Hosting/
│   └── WebView2Host.cs                  # init + виртуальные хосты + BuildPreviewUrl
├── Web/                                 # staged-бандл Фазы 1 (gitignored) → копируется в output
└── Properties/AssemblyInfo.cs           # COM-видимость, GUID, AssemblyVersion
tests/ModelPreviewer.Shell.Tests/        # xUnit, net48
└── WebView2HostTests.cs                 # тесты BuildPreviewUrl
```

## 11. За пределами scope (out of scope)

- **`IThumbnailProvider` (миниатюры в списке файлов)** — Фаза 2b (отдельная спека).
- **Анимация моделей** — рендерим статический кадр (наследовано из Фазы 1).
- **Per-machine регистрация и MSI-инсталлятор** — Фаза 3.
- **32-битный Windows/Explorer.**
- **Редактирование/экспорт моделей.**
- **Сетевые источники моделей** (только локальные файлы).
