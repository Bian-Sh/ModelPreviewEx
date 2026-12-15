# ModelPreviewEx

为 Windows 11 文件资源管理器添加交互式 3D 模型预览和缩略图。选中文件即可查看模型、贴图与动画，不必打开独立的 3D 应用。预览仅用于查看，不修改模型文件。

## 支持格式

| 格式 | 扩展名 | 预览支持 |
| --- | --- | --- |
| glTF | `.glb`、`.gltf` | 材质、贴图、动画、Draco 和 Meshopt；glTF 可读取相对路径的 BIN 和贴图 |
| FBX | `.fbx` | 静态模型、骨骼动画和动画片段 |
| Wavefront OBJ | `.obj` | 网格、MTL 和相对路径贴图 |
| STL | `.stl` | 文本及二进制网格 |
| 3D Studio | `.3ds` | 网格及可解析的材质 |

## 安装与使用

构建或取得 x64 MSI 后，双击安装并接受管理员提示。打开资源管理器，用 `Alt+P` 启用预览窗格，再选中模型。普通预览不需要联网；Windows 需要安装 Microsoft Edge WebView2 Runtime。

- `Alt`+左键或透视下右键：绕当前 Pivot 旋转。中键平移，滚轮或 `Alt`+右键缩放。
- 单击模型表面选 Pivot，双击取几何质心。`W` / `E` / `R` 切换移动、旋转与缩放手柄；操作只改变预览。`F` 取景，工具栏的复位按钮恢复默认观察方向。
- 右上角切换轴向及透视／正交；左上角可切换材质、实体、线框、法线，以及网格和灯光。
- 有动画的模型显示片段选择、播放／暂停和时间轴；拖动时间轴可检查姿势。窗口右下显示渲染帧率。

同一窗格切换模型时复用 WebView2 和渲染器，新模型首帧就绪前保留上一帧。加载阶段分别提示读取、解析、准备场景和首帧渲染。若资源管理器临时移除整个预览宿主，交接期间仍可能露出系统底色。缩略图接口只提供主文件流，依赖旁置文件的模型应以交互预览为准。

## 从源码构建

准备 PowerShell 7、Node.js 22.12 或更高版本、.NET SDK 与 .NET Framework 4.8 开发包、WiX Toolset 4（`wix` 在 `PATH` 中）。首次构建需要下载 NuGet、npm 依赖和 WebView2 引导程序。

在仓库根目录运行：

```powershell
Push-Location .\src\ModelPreviewer.Viewer
npm ci
npm test
Pop-Location

$env:npm_config_script_shell = (Get-Command pwsh.exe).Source
$env:PATH = (Join-Path $PWD 'src/ModelPreviewer.Viewer/node_modules/.bin') + ';' + $env:PATH
pwsh -File .\installer\build.ps1
dotnet test .\tests\ModelPreviewer.Shell.Tests\ModelPreviewer.Shell.Tests.csproj -p:Platform=x64
```

安装包输出到 `installer/bin/ModelPreviewer.msi`。如升级后资源管理器仍显示旧界面，先关闭并重新打开预览窗格。不要为了更新预览而批量终止正在运行的 Explorer、WebView2 或其他预览进程。

## 项目结构

- [`src/ModelPreviewer.Shell`](src/ModelPreviewer.Shell)：SharpShell COM 预览与缩略图、WebView2 宿主及本地文件读取。
- [`src/ModelPreviewer.Viewer`](src/ModelPreviewer.Viewer/README.md)：Three.js 渲染、动画、相机和手柄，可在浏览器独立调试。
- [`installer`](installer)：WiX x64 打包脚本和安装定义。日常构建用 `build.ps1`；上游 `redeploy.ps1` 会关闭一批系统进程，不建议直接运行。
- [预览设计](docs/development/design.md)和[相机取景算法](docs/development/camera-framing.md)：交互、生命周期和构图说明。

## 许可证与上游

本项目基于 [AvalaGames/3d-model-preview](https://github.com/AvalaGames/3d-model-preview)，保留上游 Git 历史和版权声明。项目源码遵循 [MIT 许可证](LICENSE)。

Three.js、SharpShell、Draco、WebView2 与随上游附带的测试模型均保留各自的权利和许可；项目的 MIT 许可证不改变第三方内容的条款。
