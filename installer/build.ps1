# Builds the ModelPreviewer MSI end to end.
# Run from the repo root:  powershell -ExecutionPolicy Bypass -File installer/build.ps1

param(
    [string]$ProductVersion = '0.3.7',
    [switch]$AllowSameVersionUpgrades
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot/.."

Write-Host "==> 1/5 viewer bundle"
$previousViewerVersion = $env:VITE_PRODUCT_VERSION
Push-Location "$root/src/ModelPreviewer.Viewer"
try {
    $env:VITE_PRODUCT_VERSION = $ProductVersion
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "viewer build failed" }
    node scripts/copy-to-shell.js
    if ($LASTEXITCODE -ne 0) { throw "copy-to-shell failed" }
} finally {
    $env:VITE_PRODUCT_VERSION = $previousViewerVersion
    Pop-Location
}

Write-Host "==> 2/5 shell and desktop (Release, x64)"
dotnet build "$PSScriptRoot/PreviewHostActions/ModelPreviewer.Installer.csproj" -c Release -p:Platform=x64
if ($LASTEXITCODE -ne 0) { throw "安装器动作构建失败。" }

# Build the Register project directly with -p:Platform=x64 so the output is
# deterministically bin/x64/Release (the .wxs Source paths expect it). The
# solution has no Release|x64 config, and building it without a platform lands
# in bin/Release — a mismatch that previously packaged a stale DLL.
dotnet build "$root/src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj" -c Release -p:Platform=x64
if ($LASTEXITCODE -ne 0) { throw "shell build failed" }

dotnet build "$root/src/ModelPreviewer.Desktop/ModelPreviewer.Desktop.csproj" -c Release -p:Platform=x64 "-p:Version=$ProductVersion"
if ($LASTEXITCODE -ne 0) { throw '桌面程序构建失败。' }

# 直接打包本次重新暂存的 Viewer，避免编译输出残留旧哈希资源。
$webFolder = Join-Path $root 'src/ModelPreviewer.Shell/Web'

Write-Host "==> 3/5 generate WebFiles.wxs (Web/ bundle, excluding test-models)"
function Gen-WebFiles($folder, $outFile) {
    $files = Get-ChildItem -LiteralPath $folder -Recurse -File |
        Where-Object { $_.FullName -notmatch '[\\/]test-models[\\/]' }

    # Map each relative subdir (e.g. 'assets', 'draco') to a Directory Id.
    $dirIds = @{ '' = 'WEBDIR' }
    foreach ($f in $files) {
        $relDir = $f.DirectoryName.Substring($folder.Length).TrimStart('\','/')
        if (-not $dirIds.ContainsKey($relDir)) {
            $dirIds[$relDir] = 'web.' + ($relDir.Replace('\','.').Replace('/','.'))
        }
    }

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine('<?xml version="1.0" encoding="UTF-8"?>')
    [void]$sb.AppendLine('<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">')
    [void]$sb.AppendLine('  <Fragment>')
    [void]$sb.AppendLine('    <DirectoryRef Id="WEBDIR">')
    foreach ($k in ($dirIds.Keys | Where-Object { $_ -ne '' })) {
        $leaf = ($k -split '[/\\]')[-1]
        [void]$sb.AppendLine('      <Directory Id="' + $dirIds[$k] + '" Name="' + $leaf + '" />')
    }
    [void]$sb.AppendLine('    </DirectoryRef>')
    [void]$sb.AppendLine('    <ComponentGroup Id="WebFiles">')
    $i = 0
    foreach ($f in $files) {
        $relDir = $f.DirectoryName.Substring($folder.Length).TrimStart('\','/')
        $dirId  = $dirIds[$relDir]
        $guid   = [guid]::NewGuid().ToString().ToUpper()
        [void]$sb.AppendLine('      <Component Id="webcomp' + $i + '" Guid="{' + $guid + '}" Directory="' + $dirId + '">')
        [void]$sb.AppendLine('        <File Id="webfile' + $i + '" Source="' + $f.FullName + '" />')
        [void]$sb.AppendLine('      </Component>')
        $i++
    }
    [void]$sb.AppendLine('    </ComponentGroup>')
    [void]$sb.AppendLine('  </Fragment>')
    [void]$sb.AppendLine('</Wix>')
    $sb.ToString() | Set-Content -LiteralPath $outFile -Encoding UTF8
}
Gen-WebFiles $webFolder "$PSScriptRoot/WebFiles.wxs"
Write-Host "    generated $((Get-ChildItem $webFolder -Recurse -File | Where-Object { $_.FullName -notmatch 'test-models' }).Count) web file entries"

Write-Host "==> 4/5 ensure WebView2 Evergreen bootstrapper (cached)"
$bootstrapper = "$PSScriptRoot/assets/MicrosoftEdgeWebview2Setup.exe"
if (-not (Test-Path $bootstrapper)) {
    New-Item -ItemType Directory -Force -Path "$PSScriptRoot/assets" | Out-Null
    Invoke-WebRequest -Uri "https://go.microsoft.com/fwlink/?linkid=2124703" -OutFile $bootstrapper
}

Write-Host "==> 5/5 build MSI"
New-Item -ItemType Directory -Force -Path "$PSScriptRoot/bin" | Out-Null
$sameVersion = if ($AllowSameVersionUpgrades) { 'yes' } else { 'no' }
$wixArguments = @('build', "$PSScriptRoot/ModelPreviewer.wxs", "$PSScriptRoot/WebFiles.wxs", '-o', "$PSScriptRoot/bin/ModelPreviewer.msi", '-arch', 'x64', '-d', "ProductVersion=$ProductVersion", '-d', "AllowSameVersionUpgrades=$sameVersion")
wix @wixArguments
if ($LASTEXITCODE -ne 0) { throw "msi build failed" }

Write-Host "==> Done: $PSScriptRoot/bin/ModelPreviewer.msi"
