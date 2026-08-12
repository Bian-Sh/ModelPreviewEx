# Redeploy the ModelPreviewer MSI: rebuild -> uninstall old -> install new -> restart Explorer.
# Run AS ADMINISTRATOR from the repo root:
#     powershell -ExecutionPolicy Bypass -File installer/redeploy.ps1

$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot/.."
$msi  = Join-Path $root "installer\bin\ModelPreviewer.msi"   # backslashes, no mixed slashes
$log  = Join-Path $env:TEMP "mp_install.log"

Write-Host "==> 1/5 build MSI"
& powershell -ExecutionPolicy Bypass -File "$root/installer/build.ps1"

if (-not (Test-Path $msi)) { Write-Error "MSI not found: $msi" }
Write-Host "    MSI: $msi"

Write-Host "==> 2/5 kill shell surrogates (release the DLL)"
Get-Process prevhost, dllhost, msedgewebview2 -ErrorAction SilentlyContinue |
    ForEach-Object { try { $_.Kill() } catch {} }
Start-Sleep -Seconds 1

# -Verb RunAs forces a UAC prompt so msiexec runs elevated (required for a
# per-machine MSI) even if this script's host isn't elevated.
Write-Host "==> 3/5 uninstall previous version"
$p = Start-Process msiexec.exe -Verb RunAs -ArgumentList "/x `"$msi`" /quiet /norestart" -Wait -PassThru
Write-Host "    uninstall exit: $($p.ExitCode)  (1605 = nothing installed, OK)"
Start-Sleep -Seconds 2

Write-Host "==> 4/5 install new version"
$p = Start-Process msiexec.exe -Verb RunAs -ArgumentList "/i `"$msi`" /quiet /norestart /l*v `"$log`"" -Wait -PassThru
Write-Host "    install exit: $($p.ExitCode)"
if ($p.ExitCode -ne 0) {
    Write-Host "    --- last 20 lines of $log ---"
    Get-Content $log -Tail 20 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "    $_" }
    Write-Error "install failed (exit $($p.ExitCode)); see $log"
}
Start-Sleep -Seconds 2

Write-Host "==> 5/5 restart Explorer"
Get-Process explorer -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Kill() } catch {} }
Start-Process explorer

Write-Host "==> Done. Select a 3D file in Explorer to test."
