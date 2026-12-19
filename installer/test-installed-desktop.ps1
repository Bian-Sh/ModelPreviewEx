[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Model,
    [Parameter(Mandatory)][string]$EvidenceDirectory,
    [string]$PreviousInstaller
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$msi = (Resolve-Path -LiteralPath $Installer).Path
$modelPath = (Resolve-Path -LiteralPath $Model).Path
$evidence = (New-Item -Path $EvidenceDirectory -ItemType Directory -Force).FullName
$desktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
$installFolder = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'ModelPreviewer'
$exePath = Join-Path $installFolder 'ModelPreviewEx.exe'
$linkPath = Join-Path $desktop 'ModelPreviewEx.lnk'
$previewLog = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'ModelPreviewer/preview.log'
$windowsInstaller = New-Object -ComObject WindowsInstaller.Installer
$shell = New-Object -ComObject WScript.Shell

function Get-ProductCode([string]$path) {
    $db = $windowsInstaller.OpenDatabase($path, 0)
    $view = $db.OpenView('SELECT `Value` FROM `Property` WHERE `Property` = ''ProductCode''')
    try {
        $null = $view.Execute()
        $view.Fetch().StringData(1)
    } finally { $null = $view.Close() }
}

function Invoke-Msi([string]$action, [string]$path, [string]$step) {
    $log = Join-Path $evidence "$step.log"
    $process = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -WindowStyle Hidden -PassThru -Wait `
        -ArgumentList "$action `"$path`" /qn /norestart /l*v `"$log`""
    if ($process.ExitCode -ne 0) { throw "$step 安装器返回 $($process.ExitCode)，详见 $log。" }
    Write-Host "${step}：Windows Installer 返回 0。"
}

function Wait-For([scriptblock]$read, [string]$failure, [int]$seconds = 30) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($value = & $read) { return $value }
        Start-Sleep -Milliseconds 250
    } while ($timer.Elapsed.TotalSeconds -lt $seconds)
    throw $failure
}

function New-UiCondition([Windows.Automation.AutomationProperty]$property, $value) {
    [Windows.Automation.PropertyCondition]::new($property, $value)
}

function Test-ShortcutLaunch([string]$scenario) {
    $links = @(Get-ChildItem -LiteralPath $desktop -File -Force | Where-Object BaseName -eq 'ModelPreviewEx')
    if ($links.Count -ne 1 -or $links[0].FullName -ine $linkPath) { throw '公共桌面应只有一个产品快捷方式。' }
    $link = $shell.CreateShortcut($linkPath)
    if ($link.TargetPath -ine $exePath -or $link.Arguments -or !(Test-Path -LiteralPath $exePath -PathType Leaf)) {
        throw "错误的桌面入口：$($link.TargetPath) $($link.Arguments)"
    }

    $sample = Join-Path $evidence "$scenario-$([IO.Path]::GetFileName($modelPath))"
    Copy-Item -LiteralPath $modelPath -Destination $sample
    $app = Start-Process -FilePath $linkPath -PassThru
    try {
        $windowHandle = Wait-For {
            $app.Refresh()
            if ($app.HasExited) { throw "桌面程序提前退出：$($app.ExitCode)。" }
            $app.MainWindowHandle
        } '从桌面快捷方式启动后，没有出现产品窗口。'
        if ($app.Path -ine $exePath -or $app.MainWindowTitle -cne 'ModelPreviewEx') { throw '启动的进程或窗口不是安装的产品。' }

        $element = [Windows.Automation.AutomationElement]
        $window = $element::FromHandle([IntPtr]$windowHandle)
        $invoke = [Windows.Automation.InvokePattern]::Pattern
        $name = $element::NameProperty
        $id = $element::AutomationIdProperty
        $children = [Windows.Automation.TreeScope]::Children
        $descendants = [Windows.Automation.TreeScope]::Descendants
        $openButton = Wait-For { $window.FindFirst($descendants, (New-UiCondition $name '打开模型')) } '找不到「打开模型」按钮。'
        $openButton.GetCurrentPattern($invoke).Invoke()

        $dialogCondition = [Windows.Automation.AndCondition]::new(
            (New-UiCondition $element::ProcessIdProperty $app.Id), (New-UiCondition $name '选择模型'))
        $dialog = Wait-For { $element::RootElement.FindFirst($children, $dialogCondition) } '未出现模型文件选择对话框。'
        $fileNameCondition = [Windows.Automation.AndCondition]::new(
            (New-UiCondition $element::ControlTypeProperty ([Windows.Automation.ControlType]::Edit)),
            [Windows.Automation.OrCondition]::new((New-UiCondition $id '1001'), (New-UiCondition $id '1148')))
        $fileName = $dialog.FindFirst($descendants, $fileNameCondition)
        $confirm = $dialog.FindFirst($descendants, (New-UiCondition $id '1'))
        if (!$fileName -or !$confirm) { throw '未找到文件名输入或打开按钮。' }
        $fileName.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($sample)
        $confirm.GetCurrentPattern($invoke).Invoke()

        $frame = Wait-For {
            if (Test-Path -LiteralPath $previewLog) {
                $lines = Get-Content -LiteralPath $previewLog -Tail 100 -Encoding utf8
                $selection = $lines | Where-Object { $_.EndsWith("：$sample") } | Select-Object -Last 1
                if ($selection -match '(窗格 [0-9a-f]+ 选择 \d+)，WebView') {
                    $prefix = $Matches[1]
                    $lines | Where-Object { $_.EndsWith("$prefix 首帧已显示。") } | Select-Object -Last 1
                }
            }
        } '通过窗口打开样例后，未收到对应模型的首帧。' 60
        [pscustomobject]@{ Scenario = $scenario; Shortcut = $linkPath; Target = $link.TargetPath; Process = $app.Path;
            Window = $app.MainWindowTitle; Sample = $sample; FirstFrame = $frame } |
            ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidence "$scenario.json") -Encoding utf8
        Write-Host "$scenario 通过：$($link.TargetPath)；$frame"
    } finally {
        if (Test-Path -LiteralPath $previewLog) {
            Get-Content -LiteralPath $previewLog -Tail 100 -Encoding utf8 |
                Set-Content -LiteralPath (Join-Path $evidence "$scenario-preview.log") -Encoding utf8
        }
        if (!$app.HasExited) {
            $null = $app.CloseMainWindow()
            if (!$app.WaitForExit(10000)) { Stop-Process -Id $app.Id -ErrorAction SilentlyContinue }
        }
    }
}

function Assert-Uninstalled([string]$productCode) {
    if ($windowsInstaller.ProductState($productCode) -in 3, 4, 5 -or
        (Test-Path -LiteralPath $linkPath) -or (Test-Path -LiteralPath $exePath)) {
        throw '卸载后仍存在安装记录、快捷方式或桌面程序。'
    }
}

# 仅在专用干净测试环境执行，不移除已有安装或其他任务的产物。
if ((Test-Path -LiteralPath $installFolder) -or (Test-Path -LiteralPath $linkPath) -or
    (Get-Process -Name ModelPreviewEx -ErrorAction SilentlyContinue)) { throw '测试机不是干净安装环境。' }
$productCode = Get-ProductCode $msi
Invoke-Msi /i $msi 'clean-install'
Test-ShortcutLaunch 'clean'
Invoke-Msi /x $productCode 'clean-uninstall'
Assert-Uninstalled $productCode

if ($PreviousInstaller) {
    $old = (Resolve-Path -LiteralPath $PreviousInstaller).Path
    $oldCode = Get-ProductCode $old
    if ($oldCode -eq $productCode) { throw '旧包与候选包的 ProductCode 相同，无法验收覆盖安装。' }
    Invoke-Msi /i $old 'previous-install'
    if (!(Test-Path -LiteralPath $linkPath) -or $shell.CreateShortcut($linkPath).TargetPath -ine "$env:SystemRoot\explorer.exe") {
        throw '旧包未复现错误的资源管理器快捷方式。'
    }
    Invoke-Msi /i $msi 'upgrade-install'
    if ($windowsInstaller.ProductState($oldCode) -in 3, 4, 5) { throw '覆盖安装后旧产品仍注册在系统中。' }
    Test-ShortcutLaunch 'upgrade'
    Invoke-Msi /x $productCode 'upgrade-uninstall'
    Assert-Uninstalled $productCode
}
