[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Model,
    [Parameter(Mandatory)][string]$EvidenceDirectory,
    [string]$PreviousInstaller
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$nativeMethods = @(
    'using System;'
    'using System.Runtime.InteropServices;'
    'public static class DesktopWindowInput {'
    '  [DllImport("user32.dll", SetLastError = true)]'
    '  private static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);'
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]'
    '  private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, IntPtr wParam, string text, uint flags, uint timeout, out IntPtr result);'
    '  public static bool Click(IntPtr hwnd) => hwnd != IntPtr.Zero && PostMessage(hwnd, 0x00F5, IntPtr.Zero, IntPtr.Zero);'
    '  public static bool SetText(IntPtr hwnd, string text) => hwnd != IntPtr.Zero &&'
    '    SendMessageTimeout(hwnd, 0x000C, IntPtr.Zero, text, 0x0002, 2000, out var result) != IntPtr.Zero && result != IntPtr.Zero;'
    '}'
) -join "`n"
# 标准 WinForms 控件不一定提供 UIA 调用模式；输入只发送给已定位的本应用控件。
Add-Type -TypeDefinition $nativeMethods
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
            if ($app.MainWindowHandle -ne [IntPtr]::Zero) { $app.MainWindowHandle }
        } '从桌面快捷方式启动后，没有出现产品窗口。'
        if ($app.Path -ine $exePath -or $app.MainWindowTitle -cne 'ModelPreviewEx') {
            throw "启动的进程或窗口不是安装的产品：$($app.Path)，标题：$($app.MainWindowTitle)。"
        }

        $element = [Windows.Automation.AutomationElement]
        $window = $element::FromHandle([IntPtr]$windowHandle)
        $name = $element::NameProperty
        $id = $element::AutomationIdProperty
        $class = $element::ClassNameProperty
        $descendants = [Windows.Automation.TreeScope]::Descendants
        $openButton = Wait-For { $window.FindFirst($descendants, (New-UiCondition $name '打开模型')) } '找不到「打开模型」按钮。'
        if (![DesktopWindowInput]::Click($openButton.Current.NativeWindowHandle)) { throw '无法点击「打开模型」。' }

        $dialogCondition = [Windows.Automation.AndCondition]::new(
            (New-UiCondition $element::ProcessIdProperty $app.Id), (New-UiCondition $name '选择模型'))
        $dialog = Wait-For { $window.FindFirst($descendants, $dialogCondition) } '未出现模型文件选择对话框。'
        $fileNameCondition = [Windows.Automation.AndCondition]::new(
            (New-UiCondition $class 'Edit'),
            [Windows.Automation.OrCondition]::new((New-UiCondition $id '1001'), (New-UiCondition $id '1148')))
        $fileName = $dialog.FindFirst($descendants, $fileNameCondition)
        $confirmCondition = [Windows.Automation.AndCondition]::new((New-UiCondition $class 'Button'), (New-UiCondition $id '1'))
        $confirm = $dialog.FindFirst($descendants, $confirmCondition)
        if (!$fileName -or !$confirm -or ![DesktopWindowInput]::SetText($fileName.Current.NativeWindowHandle, $sample) -or
            ![DesktopWindowInput]::Click($confirm.Current.NativeWindowHandle)) { throw '无法在文件对话框选择样例。' }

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
        $app.Refresh()
        if ($app.MainWindowTitle -cne "ModelPreviewEx - $([IO.Path]::GetFileName($sample))") {
            throw '产品窗口没有显示已打开的模型名称。'
        }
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
