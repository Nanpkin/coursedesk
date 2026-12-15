param([string]$OutputDirectory = (Join-Path $PSScriptRoot 'app'), [switch]$UpdateInstalled)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$bundled = Join-Path $PSScriptRoot 'app'
if ($UpdateInstalled -and [IO.Path]::GetFullPath($OutputDirectory) -ne [IO.Path]::GetFullPath($bundled)) {
    throw '-UpdateInstalled requires the default app output directory.'
}
New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
$packageRoot = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $env:USERPROFILE '.nuget\packages' }
$sdk = Join-Path $packageRoot 'microsoft.web.webview2\1.0.3179.45'
if (!(Test-Path "$sdk/lib/net462") -and !(Test-Path "$bundled/Microsoft.Web.WebView2.Core.dll")) {
    $sdk = & (Join-Path $PSScriptRoot 'scripts/Get-NuGetPackage.ps1') -Id 'microsoft.web.webview2' -Version '1.0.3179.45'
}
if (Test-Path "$sdk/lib/net462") {
    $runtimeFiles = @("$sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll","$sdk/lib/net462/Microsoft.Web.WebView2.Core.dll","$sdk/runtimes/win-x64/native/WebView2Loader.dll","$sdk/LICENSE.txt","$sdk/NOTICE.txt")
} else {
    $runtimeFiles = @('Microsoft.Web.WebView2.WinForms.dll','Microsoft.Web.WebView2.Core.dll','WebView2Loader.dll','WebView2-LICENSE.txt','WebView2-NOTICE.txt') | ForEach-Object { Join-Path $bundled $_ }
}
foreach ($source in $runtimeFiles) {
    $target = Join-Path $OutputDirectory (Split-Path $source -Leaf)
    if ((Split-Path $source -Leaf) -in 'LICENSE.txt','NOTICE.txt') { $target = Join-Path $OutputDirectory ('WebView2-' + (Split-Path $source -Leaf)) }
    if (!(Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing build dependency: $source" }
    if (!(Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $target).Hash) {
        Copy-Item -LiteralPath $source -Destination $target -Force
    }
}
Copy-Item ui $OutputDirectory -Recurse -Force
$winmd = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\UnionMetadata" -Directory -ErrorAction SilentlyContinue | Where-Object Name -Match '^\d+\.' | Sort-Object { [version]$_.Name } -Descending | ForEach-Object { Join-Path $_.FullName 'Windows.winmd' } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (!$winmd) { throw 'Install the Windows 10 or 11 SDK to build the notification integration.' }
$contractRoot = Join-Path "${env:ProgramFiles(x86)}\Windows Kits\10\References" (Split-Path (Split-Path $winmd -Parent) -Leaf)
$contracts = @('Windows.Foundation.UniversalApiContract','Windows.Foundation.FoundationContract') | ForEach-Object {
    $contract = Get-ChildItem (Join-Path $contractRoot $_) -Recurse -Filter "$_.winmd" | Select-Object -First 1
    if (!$contract) { throw "Missing Windows SDK contract: $_" }
    "/r:$($contract.FullName)"
}
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:winexe /win32icon:CourseDesk.ico /platform:x64 "/out:$OutputDirectory/CourseDesk.exe" /r:System.Net.Http.dll /r:System.Web.Extensions.dll /r:Microsoft.CSharp.dll /r:System.Runtime.dll /r:System.Runtime.WindowsRuntime.dll /r:System.Runtime.InteropServices.WindowsRuntime.dll @contracts "/r:$OutputDirectory/Microsoft.Web.WebView2.Core.dll" "/r:$OutputDirectory/Microsoft.Web.WebView2.WinForms.dll" /resource:HomeworkImagePaste.js,HomeworkImagePaste.js `
    /resource:ui/sync.js,sync.js /resource:AssignmentList.js,AssignmentList.js /resource:AssignmentPage.js,AssignmentPage.js `
    CourseDesk.cs Notifications.cs FileCache.cs HomeworkImagePaste.cs AssignmentReader.cs AssignmentDraft.cs
if ($LASTEXITCODE) { exit $LASTEXITCODE }
if ($UpdateInstalled) { & (Join-Path $PSScriptRoot 'installer/update-local.ps1') }
