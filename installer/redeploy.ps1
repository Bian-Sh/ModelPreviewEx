# Redeploy the ModelPreviewer MSI: rebuild -> stop Explorer -> uninstall old ->
# install new -> start Explorer. Run AS ADMINISTRATOR from the repo root:
#     powershell -ExecutionPolicy Bypass -File installer/redeploy.ps1

$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot/.."
$msi  = Join-Path $root "installer\bin\ModelPreviewer.msi"
$log  = Join-Path $env:TEMP "mp_install.log"
$deployedDll = Join-Path $env:ProgramFiles "ModelPreviewer\ModelPreviewer.Shell.dll"

function Kill-Tree($names) {
    foreach ($n in $names) {
        Get-Process -Name $n -ErrorAction SilentlyContinue |
            ForEach-Object { try { $_.Kill() } catch {} }
    }
}

Write-Host "==> 1/6 build MSI"
& powershell -ExecutionPolicy Bypass -File "$root/installer/build.ps1"
if (-not (Test-Path $msi)) { Write-Error "MSI not found: $msi" }

Write-Host "==> 2/6 stop Explorer + shell surrogates (so they release the DLL)"
Kill-Tree @('explorer','prevhost','dllhost','msedgewebview2')
Start-Sleep -Seconds 2

# -Verb RunAs forces a UAC prompt so msiexec runs elevated.
Write-Host "==> 3/6 uninstall previous version"
$p = Start-Process msiexec.exe -Verb RunAs -ArgumentList "/x `"$msi`" /quiet /norestart" -Wait -PassThru
Write-Host "    uninstall exit: $($p.ExitCode)  (1605 = nothing installed, OK)"
Start-Sleep -Seconds 2

Write-Host "==> 4/6 install new version"
$p = Start-Process msiexec.exe -Verb RunAs -ArgumentList "/i `"$msi`" /quiet /norestart /l*v `"$log`"" -Wait -PassThru
Write-Host "    install exit: $($p.ExitCode)"
if ($p.ExitCode -ne 0) {
    Get-Content $log -Tail 15 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "    $_" }
    Write-Error "install failed (exit $($p.ExitCode)); see $log"
}
Start-Sleep -Seconds 1

Write-Host "==> 5/6 verify deployed DLL is fresh"
if (Test-Path $deployedDll) {
    Write-Host "    $deployedDll  ->  $((Get-Item $deployedDll).LastWriteTime)"
} else {
    Write-Host "    deployed DLL not found"
}

Write-Host "==> 6/6 start Explorer"
Start-Process explorer

Write-Host "==> Done. Select a 3D file in Explorer to test."
