# ModelPreviewEx

**在 Windows 11 文件资源管理器里直接查看 3D 模型。** 先在文件列表里通过缩略图挑选资产，再到右侧预览窗格检查材质、网格和动画。不用启动 Blender或其他 3D 软件，也不会修改源文件。

[下载 Windows x64 安装包](https://github.com/Bian-Sh/ModelPreviewEx/releases) · [安装与使用](#安装与使用) · [预览交互](#预览交互) · [支持格式](#支持格式)

## 实机演示

[![Windows 11 资源管理器实录：右侧预览模型并显示实时帧率，左侧导航树已打码](docs/media/explorer-demo.gif)](docs/media/explorer-demo.mp4)

点击动图查看 v0.3.10 的完整录屏：带独立贴图的 glTF、GLB 材质与线框切换、正交投影，以及动画播放和时间轴定位。

## 能做什么

- **挑选资产：** 大图标视图可显示模型缩略图；打开预览窗格后，点选文件即可在右侧切换模型。
- **检查材质和拓扑：** 用方向控件切换视角与透视／正交，切换材质、实体、线框和法线，确认贴图或排查网格问题。
- **核对动画姿势：** 带动画的模型会显示片段和时间轴，可播放动作，也可暂停在某个姿势检查细节。

![RobotExpressive 在资源管理器右侧预览窗格中暂停在指定姿势，底部可见片段选择框和时间轴](docs/media/explorer-animation.png)

*动画时间轴位于预览窗格底部；左侧导航树已打码。*

## 支持格式

| 格式            | 扩展名            | 预览支持                                           |
| ------------- | -------------- | ---------------------------------------------- |
| glTF          | `.glb`、`.gltf` | 材质、贴图、动画、Draco 和 Meshopt；glTF 可读取相对路径的 BIN 和贴图 |
| FBX           | `.fbx`         | 静态模型、骨骼动画和动画片段                                 |
| Wavefront OBJ | `.obj`         | 网格、MTL 和相对路径贴图                                 |
| STL           | `.stl`         | 文本及二进制网格                                       |
| 3D Studio     | `.3ds`         | 网格及可解析的材质                                      |

## 安装与使用

从 [GitHub Releases](https://github.com/Bian-Sh/ModelPreviewEx/releases) 下载 Windows x64 MSI，或按下文自行构建。双击安装并接受管理员提示。安装后可双击桌面的 `ModelPreviewEx` 快捷方式启动独立预览窗口，选择「打开模型」。也可以在资源管理器里按 `Alt+P` 开启预览窗格，再选中模型。普通预览不需要联网；Windows 需要安装 Microsoft Edge WebView2 Runtime。

## 预览交互

键盘操作需要先让预览窗格获得焦点。Pivot 是相机环绕和缩放所用的支点；这些操作不会修改源文件。

| 操作 | 效果 |
| --- | --- |
| 单击模型表面 | 将命中点设为 Pivot。 |
| 双击模型 | 将整个预览模型的几何质心设为 Pivot。 |
| `F` | 聚焦鼠标指向的模型局部；指向空白时取景全场。左上复位按钮恢复默认观察方向。 |
| `Alt` + 左键拖动 | 绕当前 Pivot 旋转。透视视图下也可以直接右键拖动。 |
| 中键拖动 | 平移视图。正交视图下也可以用右键拖动平移。 |
| 滚轮 | 微调与 Pivot 的距离。 |
| 左 `Alt` + 右键上下拖动 | 上推靠近、下拉拉远。资源管理器中可越过屏幕上下边缘继续拖动。 |
| 透视下按住右键 + `W` / `S`、`A` / `D`、`Q` / `E` | 分别向前 / 后、左 / 右、下 / 上飞行；同时按住 `Shift` 加速。 |
| 不按右键时按 `W` / `E` / `R` | 分别切换移动、旋转和缩放手柄。 |
| 右上方向控件 | 切换标准方向和透视 / 正交投影。 |
| 左上渲染选项 | 切换材质、实体、线框和法线；工具栏可开关网格和灯光。 |
| 底部动画控件 | 动画模型可选择片段、播放或暂停，也可拖动时间轴检查姿势。 |
| 左上 `?` | 悬停速查；点击或用键盘打开查看操作、版本与项目主页。 |

查看大型场景时，可先指向某栋建筑按 `F`，再用滚轮近看，或按住右键飞行。窗口右下显示渲染帧率和模式。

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

## 发布与升级

向 GitHub 推送形如 `vX.Y.Z` 的稳定 Tag，会触发[发布工作流](.github/workflows/release.yml)。Actions 构建 x64 MSI，实际安装并从桌面快捷方式打开样例模型，验证通过后才发布同一份 MSI 和 `SHA256SUMS.txt`。普通分支推送和手动验收运行不发版。`v0.6.0-r2` 是为修正旧版快捷方式保留的补发 Tag，安装和使用时版本仍为 `0.6.0`。

选版本、推送、下载校验及升级验收使用项目级技能 [`$modelpreviewex-release`](.agents/skills/modelpreviewex-release/SKILL.md)。Tag 版本必须高于已安装版本才能原地升级；正式包是否实际安装通过，需要单独验收。

## 项目结构

- [`src/ModelPreviewer.Shell`](src/ModelPreviewer.Shell)：SharpShell COM 预览与缩略图、WebView2 宿主及本地文件读取。
- [`src/ModelPreviewer.Viewer`](src/ModelPreviewer.Viewer/README.md)：Three.js 渲染、动画、相机和手柄，可在浏览器独立调试。
- [`installer`](installer)：WiX x64 打包脚本和安装定义。日常构建用 `build.ps1`；上游 `redeploy.ps1` 会关闭一批系统进程，不建议直接运行。
- [预览设计](docs/development/design.md)和[相机取景算法](docs/development/camera-framing.md)：交互、生命周期和构图说明。

## 许可证与上游

本项目基于 [AvalaGames/3d-model-preview](https://github.com/AvalaGames/3d-model-preview)，保留上游 Git 历史和版权声明。项目源码遵循 [MIT 许可证](LICENSE)。

Three.js、SharpShell、Draco、WebView2 与随上游附带的测试模型均保留各自的权利和许可；项目的 MIT 许可证不改变第三方内容的条款。

演示模型均采用 CC0 1.0：[Toy Car](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar)（Guido Odendahl、Eric Chadwick）、[Boom Box](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/BoomBox)（Microsoft）和 [RobotExpressive](https://github.com/mrdoob/three.js/tree/r185/examples/models/gltf/RobotExpressive)（Tomás Laulhé，Don McCurdy 修改）。仓库只收录演示画面，不分发这些模型源文件。
