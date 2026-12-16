# ModelPreviewEx

**在 Windows 11 文件资源管理器里直接查看 3D 模型。** 先在文件列表里通过缩略图挑选资产，再到右侧预览窗格检查材质、网格和动画。不用启动 Blender或其他 3D 软件，也不会修改源文件。

[下载 Windows x64 安装包](https://github.com/Bian-Sh/ModelPreviewEx/releases) · [安装与使用](#安装与使用) · [支持格式](#支持格式)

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

从 [GitHub Releases](https://github.com/Bian-Sh/ModelPreviewEx/releases) 下载 Windows x64 MSI，或按下文自行构建。双击安装并接受管理员提示。打开资源管理器，用 `Alt+P` 启用预览窗格，再选中模型。普通预览不需要联网；Windows 需要安装 Microsoft Edge WebView2 Runtime。

- `Alt`+左键或透视下右键绕当前 Pivot 旋转，中键平移。滚轮微调与 Pivot 的距离；左 `Alt`+右键上下拖动快速缩放，Explorer 中可越过屏幕上下边缘继续拖动。
- 透视视图下按住右键飞行：`W` / `S` 前后，`A` / `D` 左右，`Q` 下降、`E` 上升；按住 `Shift` 加速。
- 单击模型表面设 Pivot，双击将模型几何质心设为 Pivot。`F` 聚焦鼠标指向的模型局部，指向空白则取景全场；复位按钮恢复默认观察方向。`W` / `E` / `R` 切换移动、旋转与缩放手柄；操作只改变预览。
- 左上 `?` 可悬停速查，点击或用键盘打开同一面板。面板底部显示当前版本及项目主页。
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

## 发布与升级

向 GitHub 推送形如 `vX.Y.Z` 的稳定 Tag，会触发[发布工作流](.github/workflows/release.yml)。Actions 按 Tag 构建并测试 x64 MSI，读回安装包版本，生成 `SHA256SUMS.txt`，再发布 `ModelPreviewEx-Setup-X.Y.Z-win-x64.msi` 和校验清单。普通分支推送不发版，不需要额外配置 PAT。建议用中文发布说明作为带附注 Tag 的正文。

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
