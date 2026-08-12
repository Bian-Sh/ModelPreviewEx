# Builds the ModelPreviewer MSI end to end.
# Run from the repo root:  powershell -ExecutionPolicy Bypass -File installer/build.ps1

$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot/.."

Write-Host "==> 1/4 viewer bundle"
Push-Location "$root/src/ModelPreviewer.Viewer"
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "viewer build failed" }
    node scripts/copy-to-shell.js
    if ($LASTEXITCODE -ne 0) { throw "copy-to-shell failed" }
} finally { Pop-Location }

Write-Host "==> 2/4 shell (Release)"
dotnet build "$root/src/ModelPreviewer.slnx" -c Release
if ($LASTEXITCODE -ne 0) { throw "shell build failed" }

$shellBin  = "$root/src/ModelPreviewer.Shell/bin/Release"
$webFolder = "$shellBin/Web"

Write-Host "==> 3/4 harvest Web/ bundle"
wix harvest dir "$webFolder" -o "$PSScriptRoot/WebFiles.wxs" -cg WebFiles -dr WEBDIR -scom -sreg -sfrag
if ($LASTEXITCODE -ne 0) { throw "harvest failed" }

Write-Host "==> 4/4 build MSI"
New-Item -ItemType Directory -Force -Path "$PSScriptRoot/bin" | Out-Null
wix build "$PSScriptRoot/ModelPreviewer.wxs" "$PSScriptRoot/WebFiles.wxs" -o "$PSScriptRoot/bin/ModelPreviewer.msi"
if ($LASTEXITCODE -ne 0) { throw "msi build failed" }

Write-Host "==> Done: $PSScriptRoot/bin/ModelPreviewer.msi"
