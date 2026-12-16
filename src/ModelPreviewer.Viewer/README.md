# ModelPreviewer.Viewer

文件资源管理器扩展内嵌的 Three.js 查看器。支持 OBJ、STL、glTF／GLB、FBX 和 3DS。可以在浏览器独立调试，不依赖 Windows COM。

## 本地调试

在本目录运行：

```powershell
npm ci
npm run dev
```

打开 [交互式 GLB 示例](http://localhost:5173/?mode=interactive&model=/test-models/duck.glb)。`mode` 为 `interactive` 或 `thumbnail`；`model` 为同站点下的模型路径；`size` 为缩略图目标尺寸，范围 16–1024，默认 256。

```powershell
npm test
npm run build
node scripts/copy-to-shell.js
```

浏览器测试脚本 `scripts/verify-preview.mjs` 需要独立工具目录里的 `playwright`、`meshoptimizer`，以及已安装的 Chrome。向脚本依次传入工具目录和输出目录。完整交互验收需先在输出目录的 `fixtures/animated-fbx.fbx` 放入一个可重新分发或由测试者自行提供、至少含两个动画片段的 FBX；该样本不随仓库发布。

第三个参数设为 `--navigation-only` 可单独验证局部聚焦、Pivot 缩放、宿主回绕协议和帮助面板，脚本自动生成分散场景样本，无需动画 FBX。第四个参数可指定构建目录；使用带版本的候选构建时，以 `EXPECTED_PRODUCT_VERSION` 指定预期版本。

使用第三个参数 `--render-quality-only` 可单独检查软件预览的画布分辨率、帧率状态和窄窗布局；同样需要准备动画 FBX 样本。

## 模块职责

- `src/model-loader.js`、`src/model-resources.js`：解析模型，限制资源请求范围；Draco 解码器从本地 `/draco/` 加载。
- `src/interactive-viewer.js`：管理渲染器、场景和模型热切换；缩略图模式绘制一帧后发出 `thumbnail-ready`。
- `src/camera-framing.js`、`src/view-controls.js`：按包围盒取景、控制相机与视角过渡。
- `src/animation-preview.js`、`src/pivot-handle.js`：动画时间轴与表面 Pivot 交互。
