# Update the installed copy used by the existing Start menu shortcut.
$ErrorActionPreference = 'Stop'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) '课序.lnk'
if (!(Test-Path -LiteralPath $shortcut)) { throw '未找到当前用户的课序开始菜单快捷方式。' }
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
$exe = Get-Item -LiteralPath $link.TargetPath
if ($exe.Name -ne 'CourseDesk.exe') { throw "快捷方式指向了意外的程序：$exe" }
$source = Join-Path (Split-Path $PSScriptRoot -Parent) 'app'
$files = @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll',
    'WebView2-LICENSE.txt','WebView2-NOTICE.txt','ui\index.html','ui\style.css','ui\desk.js',
    'ui\planner.js','ui\library.js','ui\sync.js','ui\reminders.js','CourseDesk.exe')
$changes = @(
    foreach ($file in $files) {
        $from = Join-Path $source $file
        $to = Join-Path $exe.DirectoryName $file
        $hash = (Get-FileHash -LiteralPath $from).Hash
        if (!(Test-Path -LiteralPath $to) -or (Get-FileHash -LiteralPath $to).Hash -ne $hash) {
            [pscustomobject]@{ From=$from; To=$to; Hash=$hash; Existed=[IO.File]::Exists($to) }
        }
    }
)
if (!$changes.Count) { Write-Output '开始菜单指向的安装已是当前构建。'; return }
$running = Get-Process -Name CourseDesk -ErrorAction SilentlyContinue | Where-Object Path -eq $exe.FullName
if ($running -and @($changes | Where-Object To -ne $exe.FullName).Count) {
    throw '请从托盘菜单退出课序，再运行更新。'
}
$token = [guid]::NewGuid().ToString('N')
$applied = @()
try {
    foreach ($change in $changes) {
        [IO.File]::Copy($change.From, "$($change.To).new.$token")
        if ((Get-FileHash -LiteralPath "$($change.To).new.$token").Hash -ne $change.Hash) { throw '更新文件校验失败。' }
    }
    try {
        foreach ($change in $changes) {
            $stage = "$($change.To).new.$token"
            if ($change.Existed) { [IO.File]::Replace($stage,$change.To,"$($change.To).previous.$token") }
            else { [IO.File]::Move($stage,$change.To) }
            $applied += $change
        }
        foreach ($change in $changes) {
            if ((Get-FileHash -LiteralPath $change.To).Hash -ne $change.Hash) { throw '安装文件校验失败。' }
        }
    } catch {
        [array]::Reverse($applied)
        foreach ($change in $applied) {
            if ($change.Existed) {
                [IO.File]::Copy("$($change.To).previous.$token",$change.To,$true)
                [IO.File]::Delete("$($change.To).previous.$token")
            }
            else { [IO.File]::Delete($change.To) }
        }
        throw
    }
    foreach ($change in $applied) {
        if ($change.Existed) {
            try { [IO.File]::Delete("$($change.To).previous.$token") }
            catch [UnauthorizedAccessException] { if (!$running -or $change.To -ne $exe.FullName) { throw } }
            catch [IO.IOException] { if (!$running -or $change.To -ne $exe.FullName) { throw } }
        }
    }
} finally {
    foreach ($change in $changes) { [IO.File]::Delete("$($change.To).new.$token") }
}
Write-Output "已更新并校验开始菜单指向的安装：$($exe.FullName)"
