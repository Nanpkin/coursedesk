# Use from the source checkout after build.ps1. Returns the parsed CLI result.
[CmdletBinding(DefaultParameterSetName='List')]
param(
    [Parameter(ParameterSetName='List')][string]$Course,
    [Parameter(ParameterSetName='List')][switch]$Pending,
    [Parameter(ParameterSetName='Inspect', Mandatory)][string]$Url,
    [Parameter(ParameterSetName='Inspect')][switch]$Images,
    [Parameter(ParameterSetName='Inspect')][switch]$Raw,
    [Parameter(ParameterSetName='Draft', Mandatory)][string]$Draft,
    [Parameter(ParameterSetName='Draft')][switch]$Save,
    [string]$OutputFile
)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot '..\app\CourseDesk.exe'
$temporary = !$OutputFile
if ($Images -and $temporary) { throw 'Specify -OutputFile for the question images directory.' }
if ($temporary) {
    $OutputFile = Join-Path ([IO.Path]::GetTempPath()) ("CourseDesk-" + [guid]::NewGuid().ToString('N') + '.json')
} else {
    $OutputFile = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFile)
}
$arguments = switch ($PSCmdlet.ParameterSetName) {
    List {
        '--list-assignments'
        if ($Pending) { '--pending' }
        if ($Course) { '--course'; $Course }
    }
    Inspect {
        if ($Raw -and $Images) { throw 'Choose either -Raw or -Images.' }
        if ($Raw) { '--read-assignment' } else { '--inspect-assignment' }
        if ($Images) { '--images' }
        $Url
    }
    Draft {
        if ($Save) { '--save-assignment-draft' } else { '--check-assignment-draft' }
        (Get-Item -LiteralPath $Draft).FullName
    }
}
$quoted = foreach ($value in (@($arguments) + $OutputFile)) {
    if ($value -match '["\r\n]|\\$') { throw 'Invalid argument.' }
    '"' + $value + '"'
}
# Start-Process -Wait also waits on unrelated long-lived WebView2 helpers.
$process = Start-Process -FilePath $exe -ArgumentList $quoted -WindowStyle Hidden -PassThru
try {
    $process.WaitForExit()
    if ($process.ExitCode -notin 0,1) { throw "CLI exit $($process.ExitCode). Check arguments and use a new output path." }
    try {
        $result = Get-Content -LiteralPath $OutputFile -Encoding UTF8 -Raw | ConvertFrom-Json
        if ($process.ExitCode -ne 0) {
            $id = if ($result.questionId) { " (question $($result.questionId))" } else { '' }
            throw "[$($result.code)]$id $($result.error)"
        }
        $result
    } finally {
        if ($temporary) { [IO.File]::Delete($OutputFile) }
    }
} finally {
    $process.Dispose()
}
