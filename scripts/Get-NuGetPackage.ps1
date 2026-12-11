param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9.]+$')][string]$Id,
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+(\.\d+)?$')][string]$Version
)

$ErrorActionPreference = 'Stop'
$packageRoot = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $env:USERPROFILE '.nuget\packages' }
$package = Join-Path $packageRoot "$Id\$Version"
if (Test-Path -LiteralPath $package -PathType Container) { return $package }

# Keep staged packages on the same volume so the completed directory can be renamed into place.
$parent = Join-Path $PSScriptRoot "..\.build\packages\$Id"
New-Item -ItemType Directory -Path $parent -Force | Out-Null
$parent = (Resolve-Path -LiteralPath $parent).Path
$package = Join-Path $parent $Version
if (Test-Path -LiteralPath $package -PathType Container) { return $package }

# Keep incomplete downloads outside the build tree.
$work = Join-Path $parent ('download-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $archive = Join-Path $work "$Id.$Version.zip"
    $expanded = Join-Path $work 'package'
    $url = "https://api.nuget.org/v3-flatcontainer/$Id/$Version/$Id.$Version.nupkg"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive
    } catch {
        throw "Unable to download $Id $Version from NuGet. Check network access or prepopulate the NuGet package cache. $($_.Exception.Message)"
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $expanded
    try {
        [IO.Directory]::Move($expanded, $package)
    } catch [IO.IOException] {
        if (!(Test-Path -LiteralPath $package -PathType Container)) { throw }
    }
    return $package
} finally {
    # Only remove the files created by this invocation.
    if (Test-Path -LiteralPath $archive) { [IO.File]::Delete($archive) }
    if (Test-Path -LiteralPath $expanded) { [IO.Directory]::Delete($expanded, $true) }
    [IO.Directory]::Delete($work)
}
