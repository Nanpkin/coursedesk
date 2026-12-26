# Run with Windows PowerShell after building. No user profile or network needed.
param([string]$App = (Join-Path $PSScriptRoot '..\app'))
$ErrorActionPreference = 'Stop'
$App = (Resolve-Path -LiteralPath $App).Path
Add-Type -AssemblyName System.Windows.Forms,System.Web.Extensions,System.Drawing
[void][Reflection.Assembly]::LoadFrom("$App\Microsoft.Web.WebView2.Core.dll")
[void][Reflection.Assembly]::LoadFrom("$App\Microsoft.Web.WebView2.WinForms.dll")
$env:Path = "$App;$env:Path"
$assembly = [Reflection.Assembly]::LoadFrom("$App\CourseDesk.exe")
$reader = $assembly.GetType('AssignmentReader')
$flags = [Reflection.BindingFlags]'Static,NonPublic'
$parse = $reader.GetMethod('Parse',$flags)
$run = $reader.GetMethod('RunAssignment',$flags)
$json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$tmp = [IO.Directory]::CreateDirectory((Join-Path $env:TEMP ([guid]::NewGuid().ToString('N')))).FullName
$html = [IO.File]::ReadAllBytes("$PSScriptRoot\assignment-page.html")
$picture = New-Object Drawing.Bitmap(3,2)
$picture.Save("$tmp\image.png", [Drawing.Imaging.ImageFormat]::Png)
$picture.Dispose()
$png = [IO.File]::ReadAllBytes("$tmp\image.png")
[IO.File]::WriteAllBytes("$tmp\other.png", $png)
[IO.File]::WriteAllBytes("$tmp\bad.jpg", $png)
$previousOptions = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$previousContext = [Threading.SynchronizationContext]::Current
$form = New-Object Windows.Forms.Form
$form.ShowInTaskbar = $false
$form.Opacity = 0
$form.Show()
$uiContext = New-Object Windows.Forms.WindowsFormsSynchronizationContext
function Wait-WebTask($task) {
    $deadline = [datetime]::UtcNow.AddSeconds(35)
    while (!$task.IsCompleted) {
        if ([datetime]::UtcNow -gt $deadline) { throw 'Offline WebView2 test timed out.' }
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 10
    }
    if ($task.IsFaulted) { throw $task.Exception.InnerException }
}
function Test-Assignment([string]$scenario, [string]$mode, [string]$expected) {
    $url = "https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?courseId=1&classId=2&workId=3&answerId=4&scenario=$scenario"
    $draft = @{url=$url; title='Example'; workId='3'; answerId='4'; answers=@(
        @{id='17'; images=@('image.png')}, @{id='11'; text="a < b & c'`nsecond line"}
    )}
    if ($scenario -eq 'wrong') { $draft.answerId = '9' }
    if ($scenario -eq 'duplicate') { $draft.answers[0].id = '11' }
    if ($scenario -eq 'path') { $draft.answers[0].images = @('..\image.png') }
    if ($scenario -eq 'unknown') { $draft.submit = $true }
    if ($scenario -eq 'format') { $draft.answers[0].images = @('bad.jpg') }
    if ($scenario -eq 'mixed') {
        $draft.answers[0].images = @('image.png','other.png')
        $draft.answers[0].text = 'two  images'
    }
    if ($scenario -eq 'text') { $draft.answers[0] = @{id='17'; text='Plain text only'} }
    if ($scenario -eq 'missing') { $draft.answers[0].images = @('missing.jpg') }
    if ($scenario -eq 'questions') { $draft.answers[0].id = '18' }
    if ($scenario -like 'radio*') {
        $draft.answers[0] = @{id='17'; stem='Question 17'; choice='blue'}
        if ($scenario -eq 'radioAll') { $draft.answers[1] = @{id='11'; stem='Question 11'; choice='green'} }
        if ($scenario -eq 'radioWrong') { $draft.answers[0].stem = 'Changed' }
        if ($scenario -eq 'radioLabel') { $draft.answers[0].choice = 'A' }
        if ($scenario -eq 'radioConflict') { $draft.answers[0].text = 'blue' }
    }
    $draft | ConvertTo-Json -Depth 6 | Set-Content "$tmp\draft.json" -Encoding UTF8
    $command = [string[]]@("--$mode-assignment-draft","$tmp\draft.json","$tmp\out.json")
    if ($mode -eq 'inspect') { $command = [string[]]@('--inspect-assignment','--images',$url,"$tmp\$scenario.json") }
    try {
        $request = $parse.Invoke($null, @($command, $json.PSObject.BaseObject))
    } catch {
        if ($expected -ne 'invalid_input' -or !($_.Exception.GetBaseException() -is [ArgumentException]) -or
            !$_.Exception.GetBaseException().StackTrace.Contains('AssignmentDraft')) { throw }
        Write-Output "PASS $scenario invalid_input"
        return
    }
    if ($json.Serialize($request.Draft).Contains('Files')) { throw 'Local file paths exposed.' }
    $view = New-Object Microsoft.Web.WebView2.WinForms.WebView2
    $form.Controls.Add($view)
    $counts = @{page=0; save=0}
    try {
        Wait-WebTask ($view.EnsureCoreWebView2Async($environment))
        $core = $view.CoreWebView2
        $core.AddWebResourceRequestedFilter('*',[Microsoft.Web.WebView2.Core.CoreWebView2WebResourceContext]::All)
        $core.add_WebResourceRequested({
            param($sender,$eventArgs)
            $u = [uri]$eventArgs.Request.Uri
            $bytes = [byte[]]@()
            $type = 'text/plain'
            $status = 404
            if ($u.AbsolutePath.EndsWith('/work/task')) {
                $counts.page++
                $bytes = $html; $type = 'text/html'; $status = 200
            } elseif ($u.AbsolutePath.EndsWith('.png')) {
                $bytes = $png; $type = 'image/png'; $status = 200
            } elseif ($u.AbsolutePath.EndsWith('/addStudentWorkNewWeb')) {
                if ($u.Query.Contains('pyFlag=1')) { $counts.save++ }
                $status = 200
            }
            $eventArgs.Response = $environment.CreateWebResourceResponse([IO.MemoryStream]::new($bytes),
                $status, 'Mock', "Content-Type: $type")
        })
        [Threading.SynchronizationContext]::SetSynchronizationContext($uiContext)
        $task = $run.Invoke($null, @($core, $environment, $json.PSObject.BaseObject, $request))
        try {
            Wait-WebTask $task
        } catch {
            $err = $task.Exception.InnerException
            if (!$err.Data['code'] -or $err.Data['code'] -ne $expected) { throw }
            if ($expected -notin 'save_failed','save_unknown' -and $counts.save) { throw 'Unexpected save.' }
            Write-Output "PASS $scenario $expected"
            return
        }
        if ($expected -ne 'ok') { throw "Should have failed: $scenario" }
        $result = $task.Result
        if (!$result.ok) { throw 'Missing success result.' }
        if ($scenario -eq 'radioCheck' -and ($result.choices[0].label -ne 'A' -or
            $result.choices[0].choice -ne 'blue')) { throw 'Incorrect preflight mapping.' }
        if ($mode -eq 'save') {
            # The page intentionally attempts invalid requests. Only one must receive HTTP 200.
            if (!$result.verified -or !$result.saved -or $counts.page -ne 2 -or $counts.save -ne 3) { throw 'Save not verified.' }
            if ($scenario -eq 'mixed' -and $result.answers[0].imageCount -ne 2) { throw 'Missing image.' }
        } elseif ($counts.save) { throw 'Read operation attempted a save.' }
        if ($scenario -eq 'review') {
            if ($result.canDraft -or $result.questions[0].answer.choice -ne 'green') { throw 'Wrong review answer.' }
        } elseif ($scenario -eq 'radioImage' -and $mode -eq 'inspect') {
            if ($result.canDraft -or !(Test-Path $result.questions[1].options[0].images[0].file)) { throw 'Option image missing.' }
        } elseif ($mode -eq 'inspect' -and (!$result.canDraft -or !$result.imagesComplete -or
            $result.draftTemplate.answers[1].id -ne '17' -or !(Test-Path $result.questions[0].images[0].file))) {
            throw 'Failed to read question images or draft template.'
        }
        if ($scenario -eq 'radioRead' -and ($result.questions[1].options[0].text -ne 'blue' -or
            $result.draftTemplate.answers[1].stem -ne 'Question 17')) { throw 'Missing radio options.' }
        Write-Output "PASS $scenario $mode"
    } finally {
        $view.Dispose()
    }
}
try {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--disable-background-networking --proxy-server=127.0.0.1:9'
    $envTask = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync($null,"$tmp\profile",$null)
    Wait-WebTask $envTask
    $environment = $envTask.Result
    foreach ($name in 'duplicate','path','missing','unknown','format') { Test-Assignment $name check invalid_input }
    Test-Assignment read inspect ok
    Test-Assignment empty check ok
    Test-Assignment wrong save wrong_assignment
    Test-Assignment questions save wrong_questions
    Test-Assignment existing save draft_exists
    Test-Assignment closed save not_editable
    Test-Assignment choice save unsupported_question
    Test-Assignment review inspect ok
    Test-Assignment radioRead inspect ok
    Test-Assignment radioImage inspect ok
    Test-Assignment radioCheck check ok
    Test-Assignment radioAll save ok
    Test-Assignment radioMixed save ok
    Test-Assignment radioConflict check invalid_input
    Test-Assignment radioImage save unsupported_choice
    Test-Assignment radioDuplicate save unsupported_choice
    Test-Assignment radioExisting save draft_exists
    Test-Assignment radioWrong save wrong_questions
    Test-Assignment radioLabel save choice_not_found
    Test-Assignment radioLost save save_unknown
    Test-Assignment delayed save ok
    Test-Assignment mixed save ok
    Test-Assignment text save ok
    Test-Assignment failure save save_failed
    Test-Assignment lost save save_unknown
    Test-Assignment swapped save save_unknown
} finally {
    $form.Dispose()
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previousOptions
    [Threading.SynchronizationContext]::SetSynchronizationContext($previousContext)
    for ($i=0; $i -lt 15; $i++) {
        try { [IO.Directory]::Delete($tmp,$true); break } catch { Start-Sleep -Milliseconds 200 }
    }
}
