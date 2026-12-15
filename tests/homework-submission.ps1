$ErrorActionPreference='Stop'
$app=Join-Path (Split-Path $PSScriptRoot -Parent) 'app'
Add-Type -AssemblyName System.Windows.Forms
[void][Reflection.Assembly]::LoadFrom("$app\Microsoft.Web.WebView2.Core.dll")
[void][Reflection.Assembly]::LoadFrom("$app\Microsoft.Web.WebView2.WinForms.dll")
$env:Path="$app;$env:Path"
$assembly=[Reflection.Assembly]::LoadFrom("$app\CourseDesk.exe")
$scriptText=$assembly.GetType('CourseDesk').GetField('HomeworkSubmissionScript','Static,NonPublic').GetRawConstantValue()
$profile=Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$form=New-Object Windows.Forms.Form
$form.ShowInTaskbar=$false
$form.Opacity=0
$view=New-Object Microsoft.Web.WebView2.WinForms.WebView2
$form.Controls.Add($view)
$form.Show()
$deadline=[datetime]::UtcNow.AddSeconds(20)
function Wait-Condition($condition){
    while(!(& $condition)){
        if([datetime]::UtcNow -gt $deadline){throw "Timeout. Messages: $messages"}
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 10
    }
}
$messages=New-Object 'System.Collections.Generic.List[string]'
try {
    $envTask=[Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync($null,$profile,$null)
    Wait-Condition {$envTask.IsCompleted}
    $init=$view.EnsureCoreWebView2Async($envTask.Result)
    Wait-Condition {$init.IsCompleted}
    $core=$view.CoreWebView2
    $receive={param($sender,$eventArgs) $messages.Add($eventArgs.WebMessageAsJson)}
    $core.add_WebMessageReceived($receive)
    $core.add_FrameCreated({param($sender,$eventArgs) $eventArgs.Frame.add_WebMessageReceived($receive)})
    $core.AddWebResourceRequestedFilter('*',[Microsoft.Web.WebView2.Core.CoreWebView2WebResourceContext]::All)
    $core.add_WebResourceRequested({
        param($sender,$eventArgs)
        $url=[uri]$eventArgs.Request.Uri
        $type='application/json'
        $status=200
        $body='{"status":true}'
        if($url.AbsolutePath -eq '/work/test'){
            $type='text/html'
            $body=@"
<script>
async function run(){
 const path='/work/addStudentWorkNewWeb';
 function post(query,json=false){
    return new Promise(resolve=>{
        const xhr=new XMLHttpRequest();
        xhr.open('POST',path+query);
        if(json)xhr.responseType='json';
        xhr.onload=resolve;
        xhr.send('mock');
    });
 }
 await post('?pyFlag=1');
 await post('?failed');
 await post('?error');
 await post('?html');
 await post('',true);
 const r=await fetch(path,{method:'POST'});
 if(!(await r.json()).status)throw Error();
 const frame=document.createElement('iframe');
 frame.src='/work/frame';
 document.body.append(frame);
}
onload=run;
</script><body></body>
"@
        } elseif($url.AbsolutePath -eq '/work/frame'){
            $type='text/html'
            $body=@"
<script>
const xhr=new XMLHttpRequest();
xhr.open('POST','/work/addStudentWorkNewWeb');
xhr.onreadystatechange=()=>{if(xhr.readyState===4)location.replace('/work/done')};
xhr.send('mock');
</script>
"@
        } elseif($url.AbsolutePath -eq '/work/done'){
            $type='text/html'
            $body='<script>setTimeout(()=>chrome.webview.postMessage("done"),300)</script>'
        } elseif($url.Query -eq '?failed'){$body='{"status":false}'}
        elseif($url.Query -eq '?error'){$status=500}
        elseif($url.Query -eq '?html'){$body='<html>login</html>'}
        $stream=[IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($body))
        $eventArgs.Response=$envTask.Result.CreateWebResourceResponse($stream,$status,'Mock',"Content-Type: $type")
    })
    $added=$core.AddScriptToExecuteOnDocumentCreatedAsync($scriptText)
    Wait-Condition {$added.IsCompleted}
    $core.Navigate('https://mock.chaoxing.com/work/test')
    Wait-Condition {$messages.Contains('"done"')}
    if(($messages -join ',') -ne '"homeworkSubmitted","homeworkSubmitted","homeworkSubmitted","done"'){throw "Unexpected messages: $messages"}
    Write-Output "PASS: $messages"
} finally {
    $form.Dispose()
    if([IO.Directory]::Exists($profile)){
        for($i=0;$i -lt 15;$i++){
            try { [IO.Directory]::Delete($profile,$true); break } catch { Start-Sleep -Milliseconds 200 }
        }
    }
}
