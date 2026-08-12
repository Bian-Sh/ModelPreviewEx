# Redeploy the ModelPreviewer MSI: rebuild -> uninstall old -> install new -> restart Explorer.
# Run AS ADMINISTRATOR from the repo root:
#     powershell -ExecutionPolicy Bypass -File installer/redeploy.ps1

$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot/.."
$msi  = "$root/installer/bin/ModelPreviewer.msi"

Write-Host "==> 1/5 build MSI"
& powershell -ExecutionPolicy Bypass -File "$root/installer/build.ps1"

Write-Host "==> 2/5 kill shell surrogates (release the DLL)"
Get-Process prevhost, dllhost, msedgewebview2 -ErrorAction SilentlyContinue |
    ForEach-Object { try { $_.Kill() } catch {} }
Start-Sleep -Seconds 1

Write-Host "==> 3/5 uninstall previous version"
$proc = Start-Process msiexec -ArgumentList "/x `"$msi`" /quiet /norestart" -Wait -PassThru
Write-Host "    uninstall exit: $($proc.ExitCode)"
Start-Sleep -Seconds 2

Write-Host "==> 4/5 install new version"
$proc = Start-Process msiexec -ArgumentList "/i `"$msi`" /quiet /norestart" -Wait -PassThru
if ($proc.ExitCode -ne 0) { Write-Error "install failed (exit $($proc.ExitCode))" }
Start-Sleep -Seconds 2

Write-Host "==> 5/5 restart Explorer"
Get-Process explorer -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Kill() } catch {} }
Start-Process explorer

Write-Host "==> Done. Select a 3D file in Explorer to test."
