# 3D Preview Handler — Phase 2a Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Windows shell COM server (`IPreviewHandler`) that embeds the Phase 1 three.js viewer into the Explorer preview pane, so selecting a 3D model shows an interactive, orbitable preview.

**Architecture:** A .NET Framework 4.8 COM DLL (SharpShell `SharpPreviewHandler`) runs in Explorer's `prevhost.exe` surrogate. When a model file is selected, it hosts a WebView2 control, maps two virtual hosts (the Phase 1 viewer bundle + the model's folder), and navigates the unchanged Phase 1 viewer to a URL pointing at the model. The pure URL-building logic is unit-tested; COM/WebView2 integration is verified manually.

**Tech Stack:** .NET Framework 4.8 (WinForms), SharpShell 2.7.2 (`SharpPreviewHandler`), Microsoft.Web.WebView2 1.0.4129.50, xUnit 2.9.3. Built with VS2022 MSBuild / `dotnet`.

**Spec:** `docs/superpowers/specs/2026-08-12-3d-preview-handler-phase2a-design.md`

---

## Spec deviation (registered during planning)

The spec said "per-user registration, no admin". **SharpShell has no per-user registration** — `RegistrationType` is only `OS32Bit`/`OS64Bit`, and its `PreviewHandlerRegistrar` writes to `HKLM`. Preview-handler registration is therefore **machine-wide and requires admin** (standard for COM preview handlers; the Phase 3 MSI will do the same). The spec's per-user claim is superseded by this plan.

---

## File structure

```
src/
├── ModelPreviewer.sln
├── ModelPreviewer.Shell/                      # the COM server DLL (net48, x64)
│   ├── ModelPreviewer.Shell.csproj
│   ├── Hosting/
│   │   └── WebView2Host.cs                    # WebView2 lifecycle + static BuildPreviewUrl [tested]
│   ├── Preview/
│   │   ├── ModelPreviewControl.cs             # UserControl hosting WebView2 + status/error UI
│   │   └── ModelPreviewHandler.cs             # SharpPreviewHandler subclass + attributes
│   └── Web/                                   # gitignored; staged Phase 1 bundle → copied to output
├── ModelPreviewer.Shell.Register/             # console tool: (un)register the handler (admin)
│   ├── ModelPreviewer.Shell.Register.csproj
│   ├── Program.cs
│   └── app.manifest                           # requireAdministrator
tests/
└── ModelPreviewer.Shell.Tests/                # xUnit, net48
    ├── ModelPreviewer.Shell.Tests.csproj
    └── WebView2HostTests.cs                   # tests BuildPreviewUrl
```

**Module boundaries:** `WebView2Host` knows WebView2 + URL building, nothing about COM. `ModelPreviewControl` owns the WebView2 control instance + status UI, delegates lifecycle to `WebView2Host`. `ModelPreviewHandler` is a thin COM shim that creates the control and passes `SelectedFilePath`.

---

## Task 1: Scaffold the solution and shell project

**Files:**
- Create: `src/ModelPreviewer.sln`
- Create: `src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj`

- [ ] **Step 1: Create `ModelPreviewer.Shell.csproj`**

`src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj`:
```xml
<Project Sdk="Microsoft.NET.Sdk">

  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
    <UseWindowsForms>true</UseWindowsForms>
    <Platforms>x64</Platforms>
    <PlatformTarget>x64</PlatformTarget>
    <AssemblyName>ModelPreviewer.Shell</AssemblyName>
    <RootNamespace>ModelPreviewer.Shell</RootNamespace>
    <Version>0.1.0</Version>
    <GenerateAssemblyInfo>true</GenerateAssemblyInfo>
    <AppendTargetFrameworkToOutputPath>false</AppendTargetFrameworkToOutputPath>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Microsoft.Web.WebView2" Version="1.0.4129.50" />
    <PackageReference Include="SharpShell" Version="2.7.2" />
  </ItemGroup>

  <!-- Copy the staged Phase 1 viewer bundle (Web/) next to the DLL on build. -->
  <Target Name="CopyViewerBundle" BeforeTargets="Build">
    <ItemGroup>
      <ViewerFiles Include="$(ProjectDir)Web\**\*" />
    </ItemGroup>
    <Copy SourceFiles="@(ViewerFiles)"
          DestinationFolder="$(OutDir)Web\%(RecursiveDir)"
          Condition="Exists('$(ProjectDir)Web')"
          SkipUnchangedFiles="true" />
    <Warning Text="Web/ viewer bundle is missing — run the Phase 1 viewer build + scripts/copy-to-shell.js first."
             Condition="!Exists('$(ProjectDir)Web\index.html')" />
  </Target>

</Project>
```

- [ ] **Step 2: Create the solution**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet new sln -n ModelPreviewer -o src
```
Expected: creates a valid `src/ModelPreviewer.sln` (empty). Projects are added to it in later tasks with `dotnet sln add`.

- [ ] **Step 3: Add the shell project to the solution and restore**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet sln src/ModelPreviewer.sln add src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj
dotnet restore src/ModelPreviewer.sln
```
Expected: `dotnet restore` completes restoring SharpShell and WebView2; exit 0.

- [ ] **Step 4: Build the empty project**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug
```
Expected: build succeeds (a library with no code yet compiles); the `Web/` warning is shown because the bundle isn't staged yet — that's fine here.

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.sln src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj
git commit -m "feat(shell): scaffold net48 com server project"
```

---

## Task 2: URL builder (TDD) + test project

`WebView2Host.BuildPreviewUrl` is the pure, unit-tested core.

**Files:**
- Create: `tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj`
- Create: `tests/ModelPreviewer.Shell.Tests/WebView2HostTests.cs`
- Create: `src/ModelPreviewer.Shell/Hosting/WebView2Host.cs`

- [ ] **Step 1: Create the test project csproj**

`tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj`:
```xml
<Project Sdk="Microsoft.NET.Sdk">

  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
    <Platforms>x64</Platforms>
    <IsPackable>false</IsPackable>
    <GenerateAssemblyInfo>true</GenerateAssemblyInfo>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.11.1" />
    <PackageReference Include="xunit" Version="2.9.3" />
    <PackageReference Include="xunit.runner.visualstudio" Version="2.8.2">
      <IncludeAssets>runtime; build; native; contentfiles; analyzers; buildtransitive</IncludeAssets>
      <PrivateAssets>all</PrivateAssets>
    </PackageReference>
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="..\..\src\ModelPreviewer.Shell\ModelPreviewer.Shell.csproj" />
  </ItemGroup>

</Project>
```

- [ ] **Step 2: Write the failing test**

`tests/ModelPreviewer.Shell.Tests/WebView2HostTests.cs`:
```csharp
using ModelPreviewer.Shell.Hosting;
using Xunit;

namespace ModelPreviewer.Shell.Tests;

public class WebView2HostTests
{
    [Fact]
    public void BuildPreviewUrl_BuildsExpectedUrlForSimplePath()
    {
        var url = WebView2Host.BuildPreviewUrl(@"C:\models\duck.glb");
        Assert.Equal(
            "https://viewer.app/index.html?mode=interactive&model=https%3A%2F%2Fmodel.local%2Fduck.glb",
            url);
    }

    [Fact]
    public void BuildPreviewUrl_AlwaysUsesInteractiveMode()
    {
        var url = WebView2Host.BuildPreviewUrl(@"D:\stuff\a.fbx");
        Assert.Contains("mode=interactive", url);
    }

    [Fact]
    public void BuildPreviewUrl_EncodesSpacesAndNonAscii()
    {
        var url = WebView2Host.BuildPreviewUrl(@"C:\my models\модель.gltf");
        // No raw spaces or non-ascii survive in the query string.
        Assert.DoesNotContain(" ", url);
        Assert.DoesNotContain("модель", url);
        // The model host origin is still present (encoded).
        Assert.Contains("model.local", url);
    }

    [Fact]
    public void BuildPreviewUrl_HandlesFileInRoot()
    {
        var url = WebView2Host.BuildPreviewUrl(@"C:\duck.glb");
        Assert.EndsWith("duck.glb", url);
        Assert.Contains("https%3A%2F%2Fmodel.local%2Fduck.glb", url);
    }
}
```

- [ ] **Step 3: Add the test project to the solution**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet sln src/ModelPreviewer.sln add tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```

- [ ] **Step 4: Run the test to verify it fails**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet test tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```
Expected: FAIL — `WebView2Host` does not exist (compile error).

- [ ] **Step 5: Implement `WebView2Host.cs` (URL part only)**

`src/ModelPreviewer.Shell/Hosting/WebView2Host.cs`:
```csharp
using System;
using Microsoft.Web.WebView2.WinForms;

namespace ModelPreviewer.Shell.Hosting
{
    /// <summary>
    /// Owns the WebView2 lifecycle for the preview handler: async init, virtual
    /// host mapping, navigation. Also exposes the pure URL builder used to point
    /// the Phase 1 viewer at the selected model file.
    /// </summary>
    public sealed class WebView2Host
    {
        // The Phase 1 viewer bundle is served from this virtual host.
        public const string ViewerOrigin = "https://viewer.app";
        // The selected model's parent folder is served from this virtual host.
        public const string ModelOrigin = "https://model.local";

        private readonly WebView2 webView;

        public WebView2Host(WebView2 webView)
        {
            this.webView = webView;
        }

        /// <summary>
        /// Builds the viewer URL for a model file path. Pure function (unit-tested).
        /// </summary>
        public static string BuildPreviewUrl(string filePath)
        {
            var fileName = System.IO.Path.GetFileName(filePath);
            var modelUrl = ModelOrigin + "/" + Uri.EscapeDataString(fileName);
            return ViewerOrigin + "/index.html?mode=interactive&model="
                + Uri.EscapeDataString(modelUrl);
        }
    }
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet test tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```
Expected: PASS (4 tests).

- [ ] **Step 7: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Hosting/WebView2Host.cs tests/ModelPreviewer.Shell.Tests src/ModelPreviewer.sln
git commit -m "feat(shell): webview2 host url builder (tdd)"
```

---

## Task 3: WebView2 lifecycle (init, virtual hosts, navigate)

**Files:**
- Modify: `src/ModelPreviewer.Shell/Hosting/WebView2Host.cs` (add lifecycle methods)

- [ ] **Step 1: Add lifecycle methods to `WebView2Host`**

Append these members to the `WebView2Host` class (inside the class body, after the constructor and `BuildPreviewUrl`):

```csharp
        /// <summary>
        /// Creates the WebView2 environment and registers the viewer-app virtual
        /// host (mapped to the Web/ bundle next to the DLL). Must be awaited
        /// before navigation.
        /// </summary>
        public async System.Threading.Tasks.Task InitializeAsync()
        {
            // WebView2 needs a writable user-data folder; prevhost.exe's default
            // location may not be writable, so use a per-app folder in LOCALAPPDATA.
            webView.CreationProperties = new CoreWebView2CreationProperties
            {
                UserDataFolder = System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "ModelPreviewer", "EBWebView"),
            };

            await webView.EnsureCoreWebView2Async();

            // Web/ is copied next to the DLL at build time. Use the assembly
            // location (NOT AppDomain.BaseDirectory, which is the prevhost.exe
            // system folder inside the COM surrogate).
            var webFolder = System.IO.Path.Combine(
                System.IO.Path.GetDirectoryName(typeof(WebView2Host).Assembly.Location),
                "Web");

            webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "viewer.app", webFolder,
                Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind.Allow);
        }

        /// <summary>
        /// Maps the model's parent folder to the model.local virtual host, so the
        /// viewer can load the model file and any sibling textures/.bin/.mtl.
        /// </summary>
        public void RegisterModelFolder(string modelFolder)
        {
            webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "model.local", modelFolder,
                Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind.Allow);
        }

        /// <summary>
        /// Navigates the viewer to the preview URL for the given model file.
        /// </summary>
        public void NavigatePreview(string filePath)
        {
            webView.CoreWebView2.Navigate(BuildPreviewUrl(filePath));
        }
```

- [ ] **Step 2: Build to verify it compiles**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug
```
Expected: build succeeds (the `Web/` warning is still expected — bundle not staged yet).

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Hosting/WebView2Host.cs
git commit -m "feat(shell): webview2 init + virtual host mapping + navigate"
```

---

## Task 4: ModelPreviewControl (WinForms host + status/error UI)

**Files:**
- Create: `src/ModelPreviewer.Shell/Preview/ModelPreviewControl.cs`

- [ ] **Step 1: Implement `ModelPreviewControl`**

`src/ModelPreviewer.Shell/Preview/ModelPreviewControl.cs`:
```csharp
using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using SharpShell.SharpPreviewHandler;

namespace ModelPreviewer.Shell.Preview
{
    /// <summary>
    /// Hosts the WebView2 control that renders the three.js viewer, with a status
    /// label for the "loading" and error states. Created and returned by
    /// ModelPreviewHandler.DoPreview.
    /// </summary>
    public class ModelPreviewControl : PreviewHandlerControl
    {
        private readonly WebView2 webView = new WebView2 { Dock = DockStyle.Fill };
        private readonly Label statusLabel = new Label
        {
            Dock = DockStyle.Fill,
            Text = "Загрузка модели…",
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 12F),
            BackColor = Color.FromArgb(28, 28, 28),
            ForeColor = Color.White,
        };

        public ModelPreviewControl()
        {
            BackColor = Color.FromArgb(28, 28, 28);
            // webView first (bottom), statusLabel added last (on top until hidden).
            Controls.Add(webView);
            Controls.Add(statusLabel);
        }

        /// <summary>
        /// Initializes WebView2, maps the model folder, and navigates to the
        /// viewer. Fire-and-forget from DoPreview; updates statusLabel on outcome.
        /// </summary>
        public async void LoadModel(string filePath)
        {
            try
            {
                var host = new Hosting.WebView2Host(webView);
                await host.InitializeAsync();
                host.RegisterModelFolder(Path.GetDirectoryName(filePath) ?? string.Empty);
                statusLabel.Visible = false;
                host.NavigatePreview(filePath);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                statusLabel.Text = "Не найден WebView2 Runtime. Установите его с aka.ms/webview2.";
                statusLabel.Visible = true;
            }
            catch (Exception ex)
            {
                statusLabel.Text = "Ошибка предпросмотра: " + ex.Message;
                statusLabel.Visible = true;
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                // Best-effort WebView2 teardown; ignore failures during shutdown.
                try
                {
                    if (webView.CoreWebView2 != null)
                    {
                        webView.CoreWebView2.Close();
                    }
                }
                catch { /* ignore */ }
                webView.Dispose();
                statusLabel.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
```

- [ ] **Step 2: Build to verify it compiles**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug
```
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Preview/ModelPreviewControl.cs
git commit -m "feat(shell): model preview control with webview2 + status ui"
```

---

## Task 5: ModelPreviewHandler (SharpShell COM shim)

**Files:**
- Create: `src/ModelPreviewer.Shell/Preview/ModelPreviewHandler.cs`

- [ ] **Step 1: Implement `ModelPreviewHandler`**

`src/ModelPreviewer.Shell/Preview/ModelPreviewHandler.cs`:
```csharp
using System.Runtime.InteropServices;
using SharpShell.Attributes;
using SharpShell.SharpPreviewHandler;

namespace ModelPreviewer.Shell.Preview
{
    /// <summary>
    /// Shell preview handler for 3D model files. SharpShell implements
    /// IPreviewHandler / IInitializeWithFile plumbing; we only override DoPreview
    /// to create and configure the preview control.
    /// </summary>
    [ComVisible(true)]
    [Guid("8F3B7E2A-1C4D-4E5F-9A6B-7C8D9E0F1A2B")]
    [DisplayName("3D Model Preview")]
    [COMServerAssociation(AssociationType.FileExtension,
        ".obj", ".stl", ".gltf", ".glb", ".fbx", ".3ds")]
    public class ModelPreviewHandler : SharpPreviewHandler
    {
        protected override PreviewHandlerControl DoPreview()
        {
            var control = new ModelPreviewControl();
            control.LoadModel(SelectedFilePath);
            return control;
        }
    }
}
```

- [ ] **Step 2: Build the shell project**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug
```
Expected: build succeeds; produces `src/ModelPreviewer.Shell/bin/ModelPreviewer.Shell.dll`.

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Preview/ModelPreviewHandler.cs
git commit -m "feat(shell): sharpshell preview handler for 3d models"
```

---

## Task 6: Registration console tool (register/unregister, admin)

`ServerRegistrationManager` has no per-user mode, so registration is machine-wide (HKLM) and requires admin. The tool's manifest requests elevation.

**Files:**
- Create: `src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj`
- Create: `src/ModelPreviewer.Shell.Register/app.manifest`
- Create: `src/ModelPreviewer.Shell.Register/Program.cs`

- [ ] **Step 1: Create the register project csproj**

`src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj`:
```xml
<Project Sdk="Microsoft.NET.Sdk">

  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net48</TargetFramework>
    <Platforms>x64</Platforms>
    <PlatformTarget>x64</PlatformTarget>
    <AssemblyName>ModelPreviewer.Shell.Register</AssemblyName>
    <RootNamespace>ModelPreviewer.Shell.Register</RootNamespace>
    <ApplicationManifest>app.manifest</ApplicationManifest>
    <GenerateAssemblyInfo>true</GenerateAssemblyInfo>
    <AppendTargetFrameworkToOutputPath>false</AppendTargetFrameworkToOutputPath>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="SharpShell" Version="2.7.2" />
    <ProjectReference Include="..\ModelPreviewer.Shell\ModelPreviewer.Shell.csproj" />
  </ItemGroup>

</Project>
```

- [ ] **Step 2: Create the admin manifest**

`src/ModelPreviewer.Shell.Register/app.manifest`:
```xml
<?xml version="1.0" encoding="utf-8"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
  <assemblyIdentity version="0.1.0.0" name="ModelPreviewer.Shell.Register" />
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v2">
    <security>
      <requestedPrivileges xmlns="urn:schemas-microsoft-com:asm.v3">
        <requestedExecutionLevel level="requireAdministrator" uiAccess="false" />
      </requestedPrivileges>
    </security>
  </trustInfo>
</assembly>
```

- [ ] **Step 3: Implement `Program.cs`**

`src/ModelPreviewer.Shell.Register/Program.cs`:
```csharp
using System;
using System.Threading;
using ModelPreviewer.Shell.Preview;
using SharpShell.ServerRegistration;

namespace ModelPreviewer.Shell.Register
{
    internal static class Program
    {
        // STA: instantiating the handler creates a WinForms host control whose
        // handle must be created on an STA thread.
        [STAThread]
        private static int Main(string[] args)
        {
            var action = args.Length > 0 ? args[0].ToLowerInvariant() : "register";
            var server = new ModelPreviewHandler();

            try
            {
                if (action == "unregister")
                {
                    ServerRegistrationManager.UnregisterServer(server, RegistrationType.OS64Bit);
                    ServerRegistrationManager.UninstallServer(server, RegistrationType.OS64Bit);
                    Console.WriteLine("Unregistered 3D Model Preview handler.");
                }
                else
                {
                    ServerRegistrationManager.InstallServer(server, RegistrationType.OS64Bit, codeBase: true);
                    ServerRegistrationManager.RegisterServer(server, RegistrationType.OS64Bit);
                    Console.WriteLine("Registered 3D Model Preview handler (machine-wide, x64).");
                }
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Registration failed: " + ex.Message);
                return 1;
            }
        }
    }
}
```

- [ ] **Step 4: Add to the solution and build**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet sln src/ModelPreviewer.sln add src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj
dotnet build src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj -c Debug
```
Expected: build succeeds; produces `ModelPreviewer.Shell.Register.exe` next to `ModelPreviewer.Shell.dll`.

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell.Register src/ModelPreviewer.sln
git commit -m "feat(shell): registration tool (machine-wide, admin)"
```

---

## Task 7: End-to-end build, bundle wiring, manual test doc

Wires the Phase 1 bundle into the shell output and documents the manual verification (register → open Explorer → preview a model).

**Files:**
- Create: `docs/manual-test.md`

- [ ] **Step 1: Stage the Phase 1 viewer bundle into the shell's Web/ folder**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npm run build
node scripts/copy-to-shell.js
ls "../ModelPreviewer.Shell/Web/index.html"
```
Expected: `index.html` exists under `ModelPreviewer.Shell/Web/` (the copy-to-shell script stages `dist/` there). The viewer's `Web/` is gitignored.

- [ ] **Step 2: Build the whole solution**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.sln -c Debug
```
Expected: all three projects build; no `Web/` warning (bundle now present); `Web/` is copied into each project's output folder by the `CopyViewerBundle` target. Verify:
```bash
ls "src/ModelPreviewer.Shell/bin/ModelPreviewer.Shell.dll"
ls "src/ModelPreviewer.Shell/bin/Web/index.html"
ls "src/ModelPreviewer.Shell/bin/ModelPreviewer.Shell.Register.exe"
```

- [ ] **Step 3: Run the unit tests**

Run:
```bash
cd "D:/projects/3D Preview"
dotnet test src/ModelPreviewer.sln
```
Expected: 4 `WebView2HostTests` pass.

- [ ] **Step 4: Write the manual test checklist**

`docs/manual-test.md`:
```markdown
# Manual test: 3D Model Preview (Phase 2a)

## One-time install (admin)

Build everything, then run the registration tool elevated:

    cd "D:/projects/3D Preview"
    dotnet build src/ModelPreviewer.sln -c Debug
    src/ModelPreviewer.Shell/bin/ModelPreviewer.Shell.Register.exe register

(UAC prompt appears — machine-wide COM registration.)

To remove:

    src/ModelPreviewer.Shell/bin/ModelPreviewer.Shell.Register.exe unregister

## Verify in Explorer

1. Open Explorer and enable the Preview Pane (View → Preview Pane).
2. Put test models where Explorer can see them, e.g. copy a few from
   `src/ModelPreviewer.Viewer/public/test-models/` to a local folder.
3. Select each file in turn and confirm a 3D preview appears in the pane:

   - [ ] `.glb`  — renders, drag to rotate, wheel to zoom (DRACO path exercised)
   - [ ] `.gltf` — renders (external textures beside it load)
   - [ ] `.obj`  — renders
   - [ ] `.stl`  — renders
   - [ ] `.fbx`  — renders
   - [ ] `.3ds`  — renders (untextured is OK)

4. Toolbar: the four render-mode buttons and "toggle light" work.
5. Resize the Preview Pane — the canvas resizes with it.

## Troubleshooting

- Blank pane / no preview: re-run `register`; restart Explorer
  (`taskkill //f //im explorer.exe && start explorer.exe`).
- "Не найден WebView2 Runtime" message: install the Evergreen Runtime from
  https://aka.ms/webview2.
- Build fails on `Web/` missing: run the Phase 1 viewer `npm run build` +
  `node scripts/copy-to-shell.js` first.
```

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add docs/manual-test.md
git commit -m "docs(shell): manual test checklist for preview handler"
```

---

## Phase 2a completion checklist

- [ ] `dotnet build src/ModelPreviewer.sln` succeeds (3 projects).
- [ ] `dotnet test` passes 4 `WebView2HostTests`.
- [ ] Phase 1 bundle staged into `ModelPreviewer.Shell/Web/` and copied to output.
- [ ] Register tool runs elevated and reports "Registered" (no exception).
- [ ] In Explorer, at least `.glb` shows an interactive, orbitable preview in the pane.
- [ ] Unregister tool cleanly removes the handler.

## Known integration risks (verify in Task 7 manual step)

- **WebView2 inside `prevhost.exe`:** WebView2 needs a thread with a message pump. SharpShell's preview host thread is STA with a pump, so this is expected to work, but it is the real unknown — confirmed only by the manual Explorer test.
- **`new ModelPreviewHandler()` in the register tool:** constructs a WinForms host control handle on the STA thread. If handle creation fails in the console host, fall back to making the register tool `OutputType=WinExe` (same code, just no console window).

---

## Integration notes (post-implementation)

Phase 2a was built per the tasks above, then **validated in a live Explorer** — which surfaced six issues the plan/spec didn't anticipate. Each was fixed and committed:

1. **`[PreviewHandler]` attribute is required.** Without it, `PreviewHandlerRegistrar.Register` throws *after* `InstallServer` already wrote the COM class + extension associations, so the handler never entered the approved `PreviewHandlers` list and Explorer wouldn't invoke it. Fix: `[PreviewHandler(...)]` on the class.
2. **`DisableLowILProcessIsolation = true`.** Preview handlers default to a low-integrity surrogate; WebView2 cannot launch its browser process or write its user-data folder there (white/empty preview, and the diagnostic log was silently unwritable). Fix: `[PreviewHandler(DisableLowILProcessIsolation = true)]` (re-registration required — it's a registry value).
3. **Machine-wide registration only, admin required.** SharpShell's `RegistrationType` has only `OS32Bit`/`OS64Bit` (no per-user); `PreviewHandlerRegistrar` writes to HKLM. The spec's "per-user, no admin" claim was wrong and is superseded.
4. **Web/ viewer bundle must be next to the registered DLL.** The register tool registers the Shell DLL from *its own* output folder (that's the CodeBase), so `CopyViewerBundle` was added to the Register project too — otherwise the runtime `Web/` lookup misses the viewer.
5. **One shared WebView2 environment per process.** Preview handlers are instantiated many times in one `prevhost.exe`; each creating its own environment on the same user-data folder failed with `ERROR_BUSY (0x800700AA)`. Fix: process-wide static environment, reused.
6. **`--disable-gpu` (the decisive one).** In the Explorer preview-pane surrogate the page rendered internally (model loaded, frames drawn) but the surface stayed **white** and `requestAnimationFrame` was starved (~5 frames / 3 s) — GPU compositing fails in that host. Fix: `CoreWebView2EnvironmentOptions { AdditionalBrowserArguments = "--disable-gpu" }`. (The file-open common dialog worked *without* this — only the Explorer pane needed it.)

Other findings: large FBX/GLB models were clipped by the camera's fixed `far` plane → adaptive `near/far` from the model bounding box (Phase 1 viewer). Test models downloaded via curl carry Mark-of-the-Web and Windows blocks previewing them — `Unblock-File` first.

### Diagnostic scaffolding left in place (harmless, useful)

`PreviewLog` writes to `%LOCALAPPDATA%\ModelPreviewer\preview.log`; the viewer exposes `window.__viewerStatus` / `window.__frames`; the shell probes page state via `ExecuteScriptAsync` after navigation. These can be trimmed in a future cleanup but do not affect functionality.
