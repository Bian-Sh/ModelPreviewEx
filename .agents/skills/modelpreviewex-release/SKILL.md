---
name: modelpreviewex-release
description: 当需要为 ModelPreviewEx 选版本、准备中文发布说明、通过 Tag 发布 GitHub Release、校验 Windows x64 MSI 或验收旧版原地升级时使用。不用于普通 Git 提交或日常 Viewer 开发。
---

# ModelPreviewEx 发布与升级

以[发布工作流](../../../.github/workflows/release.yml)和[打包校验脚本](../../../installer/release-package.ps1)为准。发布和 Git 操作不走 Comet / SPEC。只准备流程、草稿或本地验证时，不创建或推送 Tag，不改远端 Release，也不安装到宿主。发布、安装验收和清理分别需要用户授权。

## 选版本和候选

1. 核对仓库根目录、分支、工作区、暂存区和 `origin`。此项目发布到 `Bian-Sh/ModelPreviewEx`，不推上游 `AvalaGames/3d-model-preview`。记录目标分支和完整 `$ReleaseSha`，确认该提交已在预期远端分支并包含工作流；未提交代码不进 Tag。打 Tag 前再次核对 SHA。
2. 分别查最新正式 Release、目标 SHA 可达的稳定 Tag、本地和远端重名 Tag，以及同 Tag 的 Release 或草稿。根据实际差异选 `vX.Y.Z`：补丁修复递增补丁，兼容功能递增次版本，不兼容变更递增主版本。MSI 不接受前导零或后缀，三段最大分别为 `255`、`255`、`65535`。原地升级的新 MSI 前三段必须更高；只改第四段不构成升级。保留 WiX `UpgradeCode` 与 COM CLSID，不移动或复用已用 Tag。
3. 用 `git log` 和实际差异确定比较范围。写中文 Markdown，合并重复记录，先写重要变更和升级注意，再写新增、修复与下载说明。保存到带版本和时间的 `outputs/<本次目录>/`。用已校对的文案做附注 Tag；无附注 Tag 时工作流回退到提交消息。
4. 对核定 SHA 跑受影响的测试。需要本地候选包时，用 `pwsh -File installer/release-package.ps1 -Tag $Tag -Directory $OutputDirectory`。脚本去掉 Tag 的 `v`，用三段 `X.Y.Z` 作为 MSI `ProductVersion` 和「关于」版本，读回版本、位数并生成校验和，不改默认版本和程序集。`-VerifyOnly` 仍可校验历史的 `X.Y.Z.0` 包。不要用本地包通过来代替 GitHub Release 或实际升级验收。

## 触发和核对

用户确认发布该版本和提交后，只推这个带附注的 Tag：

```powershell
git tag -a $Tag $ReleaseSha -F $NotesFile
git rev-parse "${Tag}^{commit}"
git push origin "refs/tags/${Tag}:refs/tags/${Tag}"
git ls-remote origin "refs/tags/${Tag}^{}"
```

本地和远端解引用都必须等于 `$ReleaseSha`。不使用 `--tags`、强推或手动预建同 Tag Release。查看 `release.yml` 对应 Tag 和 SHA 的 Actions；失败先查步骤、已有草稿和归档包，不盲目重推或覆盖。成功后用 `gh release view $Tag --repo $Repo` 核对正式状态和 `ModelPreviewEx-Setup-X.Y.Z-win-x64.msi`、`SHA256SUMS.txt` 两个附件。

## 安装与升级验收

- 用 `gh release download` 把正式 MSI 和清单下载到本次 `outputs/`。执行 `pwsh -File installer/release-package.ps1 -Tag $Tag -Directory $OutputDirectory -VerifyOnly`，核对命名、MSI 实际版本、x64 与 SHA-256；在来宾机测试时，传输后再校验一次。
- 优先用已获授权的隔离 Windows 11 x64 会话。干净安装和覆盖旧版是两项检查。升级使用正式 MSI 的 `/i`、`/norestart` 和详细日志，不先卸载旧版。保留用户偏好；不要运行会批量结束 Explorer、`dllhost` 等进程的 `installer/redeploy.ps1`。退出 `3010` 表示仍需重启，不自动重启，也不当作已完成生效。
- 安装后读回卸载项 `DisplayVersion`、安装目录中的新版 DLL 和 Viewer、GLB 或 FBX 预览关联。用专用 Explorer 窗在 `Alt+P` 预览测试模型；若仍运行缓存旧 DLL，优先重开窗格，必要时经授权且核对路径、用户和项目 CLSID 后只刷新本扩展的专用 `prevhost.exe`。区分文件已安装和新版预览确实已加载。
- 留存安装日志、版本和实际预览证据，分别报告是否已构建、已发布、下载已校验、全新安装已通过、旧版升级已通过。默认保留旧版本、Tag 和本地产物；不把发版当作清理授权。
