# 3D Model Preview Installer — Phase 3 Design Spec

- **Дата:** 2026-08-12
- **Статус:** Approved (design)
- **Предыдущие фазы:** Фаза 1 (viewer), Фаза 2a (панель), Фаза 2b (миниатюры) — завершены и работают в Explorer.
- **Родительская спека:** `docs/superpowers/specs/2026-08-12-3d-model-explorer-preview-design.md`

## 1. Цель и область применения

Превратить проект в **устанавливаемый продукт**: один MSI, который ставит COM-сервер + вьюер-бандл и регистрирует все 7 shell-серверов (1 preview-handler + 6 thumbnail-провайдеров), а при удалении — чисто дерегистрирует и удаляет. Заменяет ручной запуск `ModelPreviewer.Shell.Register.exe` из dev-сборки.

### Это Фаза 3 (финальная)

Фазы 1/2a/2b доставили функциональность. Фаза 3 — только упаковка/дистрибуция (упаковка + регистрация на install/uninstall).

## 2. Нефункциональные требования

| Категория | Требование |
|---|---|
| Область установки | **Per-machine** (админ) — соответствует машинной COM-регистрации SharpShell (HKLM). |
| Платформа | Windows 10 (1809+) / Windows 11, x64. |
| WebView2 Runtime | **Не бандлится** — полагаемся на системный (Win11 предустановлен; на Win10 — отдельная установка; handler показывает понятную ошибку при отсутствии). MSI остаётся маленьким. |
| Размер MSI | ~пара МБ (DLL + JS-бандл + SharpShell + WebView2 loader; без WebView2 Runtime). |
| Upgrade | Major-upgrade по фиксированному `UpgradeCode`. |

## 3. Архитектура

WiX v5 (через `wix` dotnet-tool). Регистрация COM — **custom action, вызывающий `ModelPreviewer.Shell.Register.exe`** (переиспользует протестированную логику Фаз 2a/2b), а не дублирование registry-записей в WiX.

```
MSI install (elevated)
  ├─ InstallFiles → ProgramFiles\ModelPreviewer\
  │     ModelPreviewer.Shell.dll, ModelPreviewer.Shell.Register.exe,
  │     Web\** (вьюер), SharpShell.dll, WebView2Loader.dll, *.Core dll
  ├─ CustomAction "Register"  (deferred, Impersonate=no): Register.exe register
  └─ Explorer подхватит при следующей сессии/ребуте

MSI uninstall (elevated)
  ├─ CustomAction "Unregister" (deferred, Impersonate=no): Register.exe unregister
  └─ RemoveFiles
```

### Компоненты и границы

- **`installer/ModelPreviewer.wixproj`** — WiX-проект (SDK-style, WiX v5). Содержит определение `Product`, `Directory`, `ComponentGroup` (файлы), `CustomAction`, `MajorUpgrade`.
- **`installer/ModelPreviewer.wxs`** — основная разметка MSI.
- **`installer/build.ps1`** — оркеструет весь конвейер: viewer → shell → MSI.
- `ModelPreviewer.Shell.Register.exe` (из Фазы 2b) — переиспользуется как custom action; НЕ модифицируется.

### Технологический стек

- **WiX Toolset v5** (`wix` dotnet global tool; ставится `dotnet tool install -g wix`).
- Harvest файлов — вручную (явный `<File>` для каждого, без heat.exe) для предсказуемости.

## 4. Что ставится (ComponentGroup)

| Файл/группа | Источник (Release bin) | Назначение |
|---|---|---|
| `ModelPreviewer.Shell.dll` | `src/ModelPreviewer.Shell/bin/Release/` | COM-сервер |
| `ModelPreviewer.Shell.Register.exe` | `src/ModelPreviewer.Shell.Register/bin/Release/` | custom-action регистратор |
| `Web\**` | staged рядом с DLL (`copy-to-shell.js`) | three.js-вьюер Фазы 1 |
| `SharpShell.dll` | bin (NuGet) | зависимости |
| `Microsoft.Web.WebView2.Core.dll`, `WebView2Loader.dll` | bin (NuGet) | WebView2 loader (не Runtime) |

Папка установки: `[ProgramFiles64Folder]ModelPreviewer\`. `Web\` — как подкаталог. Все файлы — `Permanent="no"`, удаляются при uninstall.

## 5. Custom actions регистрации

```xml
<CustomAction Id="Register" ExeCommand="register"
    FileRef="ModelPreviewer.Shell.Register.exe"
    Execute="deferred" Impersonate="no" Return="check" />
<CustomAction Id="Unregister" ExeCommand="unregister"
    FileRef="ModelPreviewer.Shell.Register.exe"
    Execute="deferred" Impersonate="no" Return="ignore" />
```

- Срабатывают в elevated-контексте MSI (LocalSystem при `Impersonate="no"`); `requireAdministrator`-манифест Register.exe удовлетворён, повторного UAC нет.
- **InstallSequence:** `Register` — после `InstallFiles`, условие `(NOT Installed) AND (NOT UPGRADINGPRODUCTCODE)` (на свежей установке новой версии). `Unregister` — перед `RemoveFiles`, условие `REMOVE="ALL"` (полное удаление). При major-upgrade WiX отдельно запускает uninstall старой версии (её `Unregister`) и install новой (её `Register`).
- **Rollback:** при сбое install MSI откатит файлы, но COM-записи custom action останутся — известная шероховатость v1 (при повторной установке перерегистрируются). Полноценный rollback-CustomAction (unregister-on-rollback) — вне scope.
- **Перезапуск Explorer:** MSI его НЕ убивает (недопустимо для установщика). Пользователь перезапускает Explorer сам или ребутом; отмечено в manual-test.

## 6. Версионирование и upgrade

- `Product Id="*"` (auto per build), `UpgradeCode` — фиксированный константный GUID.
- `<MajorUpgrade Schedule="afterInstallExecute" DowngradeErrorMessage="...">` — новая версия заменяет старую; WiX сам гонит uninstall старой → install новой (т.е. unregister старой → register новой).
- `Product Version` = версия продукта (стартует `0.1.0`).

## 7. Сборка (pipeline)

`installer/build.ps1`:
```
1. pushd src/ModelPreviewer.Viewer; npm ci; npm run build; node scripts/copy-to-shell.js; popd
2. dotnet build src/ModelPreviewer.slnx -c Release
3. wix build installer/ModelPreviewer.wixproj -o installer/bin/ModelPreviewer.msi
```
Release-конфигурация гарантирует, что `Web/` staged и DLL собрана без debug-инструментации.

## 8. Обработка ошибок и граничные случаи

| Случай | Поведение |
|---|---|
| WebView2 Runtime отсутствует | MSI ставится без ошибок (Runtime — runtime-зависимость, не build). Handler при запуске показывает понятное сообщение. |
| Сбой custom action `Register` | `Return="check"` → MSI откатывает установку (InstallFinalize rollback). Пользователь видит ошибку. |
| Сбой `Unregister` | `Return="ignore"` — не блокирует удаление (записи в реестре могут остаться, но无害ны без DLL). |
| Повторная установка той же версии | major-upgrade заменяет (unregister→install→register). |
| Установка без админа | MSI требует повышения (per-machine, `InstallScope="perMachine"`). |
| Файлы заняты (prevhost/dllhost держат DLL) | MSI может потребовать закрыть Explorer / ребут. WiX по умолчанию ставит в Use\Retry. |

## 9. Структура проекта (Phase 3 — дополнения)

```
installer/
├── ModelPreviewer.wixproj        # WiX v5 SDK-style проект
├── ModelPreviewer.wxs            # Product/Directory/Components/CustomActions/MajorUpgrade
└── build.ps1                     # оркестрация viewer→shell→MSI
docs/manual-test.md               # + секция «Installer»
```

## 10. Стратегия тестирования

- **Сборка MSI** проходит — артефакт `installer/bin/ModelPreviewer.msi`.
- **Установка** (`msiexec /i ModelPreviewer.msi` или двойной клик, UAC): файлы в `ProgramFiles\ModelPreviewer\`, 7 CLSID + ассоциации в реестре (проверка `reg query` на нескольких CLSID).
- **Деинсталляция** (`msiexec /x`): файлы удалены, ключи CLSID/ассоциаций очищены.
- **UI в Explorer** после install + перезапуска Explorer: панель + миниатюры работают через **установленный** продукт (как в Фазах 2a/2b).
- **Upgrade**: установка более новой версии поверх старой — корректная замена.
- Всё — ручное тестирование (как COM-интеграция в Фазах 2).

## 11. За пределами scope (out of scope)

- Бандл WebView2 Runtime (fixed-version или Evergreen-бутстраппер) — полагаемся на системный.
- Полноценный rollback-CustomAction (unregister при откате установки).
- Цифровая подпись MSI / DLL (code signing) — отдельная задача (нужен сертификат).
- Локализация UI установщика — английский/системный по умолчанию.
- Ярлыки/меню Пуск — не нужны (расширение без GUI).
- Автоматический перезапуск Explorer после установки.
