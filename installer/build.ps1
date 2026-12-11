param([string]$WixBin)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
if (!$WixBin) {
    $package = & "$project\scripts\Get-NuGetPackage.ps1" -Id 'wix' -Version '3.14.1'
    $WixBin = Join-Path $package 'tools'
}
$dist = Join-Path $project 'dist'
$work = Join-Path $env:TEMP ('CourseDesk-package-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $work 'app'
New-Item -ItemType Directory -Force $dist,$stage | Out-Null
& "$project\build.ps1" -OutputDirectory $stage
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$version = (Get-Item "$stage\CourseDesk.exe").VersionInfo.FileVersion
& "$WixBin\candle.exe" -nologo -arch x64 "-dVersion=$version" "-dProject=$project" "-dStage=$stage" -out "$work\CourseDesk.wixobj" "$PSScriptRoot\CourseDesk.wxs"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$WixBin\light.exe" -nologo -ext WixUIExtension -cultures:zh-CN -spdb -out "$dist\CourseDesk.msi" "$work\CourseDesk.wixobj"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
