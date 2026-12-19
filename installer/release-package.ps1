[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Tag,
    [Parameter(Mandatory)][string]$Directory,
    [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
$isDesktopReissue = $Tag -ceq 'v0.6.0-r2'
$versionTag = if ($isDesktopReissue) { 'v0.6.0' } else { $Tag }
$parts = [regex]::Match($versionTag, '\Av(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,4})\z')
if (!$parts.Success -or [int]$parts.Groups[1].Value -gt 255 -or [int]$parts.Groups[2].Value -gt 255 -or [int]$parts.Groups[3].Value -gt 65535) {
    throw '发布 Tag 必须为 vX.Y.Z，无前导零；MSI 各段上限为 255、255、65535。'
}

$version = $versionTag.Substring(1)
$assetName = "ModelPreviewEx-Setup-$version-win-x64.msi"
$asset = Join-Path $Directory $assetName
$checksum = Join-Path $Directory 'SHA256SUMS.txt'

if (!$VerifyOnly) {
    if ((Test-Path -LiteralPath $asset) -or (Test-Path -LiteralPath $checksum)) {
        throw '输出目录已有安装包或校验清单，请使用新的目录。'
    }
    & (Join-Path $PSScriptRoot 'build.ps1') -ProductVersion $version -AllowSameVersionUpgrades:$isDesktopReissue | Out-Host
    New-Item -ItemType Directory -Path $Directory -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'bin/ModelPreviewer.msi') -Destination $asset
}

$file = Get-Item -LiteralPath $asset
$installer = New-Object -ComObject WindowsInstaller.Installer
$database = $installer.OpenDatabase($file.FullName, 0)
$query = $database.OpenView('SELECT `Value` FROM `Property` WHERE `Property` = ''ProductVersion''')
$null = $query.Execute()
$record = $query.Fetch()
$productVersion = if ($record) { $record.StringData(1) }
# 新包严格用三段，单独验包时仍兼容历史发布包的第四段 0。
$legacyVersion = $VerifyOnly -and !$isDesktopReissue -and $productVersion -ceq "$version.0"
if ($productVersion -cne $version -and !$legacyVersion) { throw "MSI 的 ProductVersion 与 $Tag 不一致。" }
$summary = $database.SummaryInformation(0)
if (($summary.Property(7) -split ';')[0] -cne 'x64') { throw '安装包不是 x64。' }

$hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$line = "$hash  $assetName"
if ($VerifyOnly) {
    if ((Get-Content -LiteralPath $checksum -Raw -Encoding ascii).Trim() -cne $line) { throw '安装包与 SHA-256 清单不一致。' }
} else {
    Set-Content -LiteralPath $checksum -Value "$line`n" -Encoding ascii -NoNewline
}

[pscustomobject]@{
    Version = $version
    ProductVersion = $productVersion
    Installer = $file.FullName
    SHA256 = $hash
}
