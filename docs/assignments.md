# 作业接口

在 Windows 上用 `.\build.ps1` 构建，先在课序登录并同步。下列脚本使用源码目录中的 `app\CourseDesk.exe`，复用当前 Windows 用户的登录会话。无需操作桌面或导出 Cookie。课程链接、题目、草稿和原始 HTML 都可能包含个人信息，请保存在本地。

## 找作业和读取题目

```powershell
$cli = '.\scripts\Invoke-Assignment.ps1'
$list = & $cli -Course '概率论' -Pending
$list.syncedAt
$list.assignments | Format-Table course,title,status,deadline,estimated
if ($list.assignments.Count -ne 1) { throw '请按课程和标题确认具体作业。' }
$item = $list.assignments[0]
$page = & $cli -Url $item.url -Images -OutputFile .\questions.json
$page.questions | Select-Object number,id,type,text,answer
$page.questions.images | Select-Object file,width,height,error
```

- 列表来自上次同步的缓存。省略 `-Course` 搜索全部课程，课程名按子串匹配。省略 `-Pending` 返回全部匹配项，包括已隐藏课程。加上它时只返回工作台选中课程中待处理的超星作业，不含个人待办。
- `status` 是平台原文，`group` 是工作台分组。即使状态是“未交”，已过期的作业也不会混入待处理。截止时间未知的作业仍可能待处理。`dueAt` 是 UTC 时间或 `null`，`deadline` 是便于阅读的时间标签，`estimated` 标记推算时间。
- 读题访问实时页面。`questions[].id` 是题目 ID，`number` 是页面顺序。已有的简答题内容在 `answer.text` 和 `answer.images` 中。无法读取编辑器时 `answer` 为 `null`，不能视作空白。
- 只读结构化信息可省略 `-Images -OutputFile ...`。导出题图时需指定新文件名。脚本把浏览器已加载的超星题干图片保存到同级的 `questions.json.images\`，保留原始字节和题序。若 `imagesComplete` 为 `false`，查看各图的 `error`，不要根据缺图的题干猜题。附件、外站图片、嵌套页面及部分题型可能需要回到原页或查看原始 HTML。

## 只检查或暂存

支持标准作答页的单选题、简答题以及两者混排的作业。整份作业需要为空白。确认 `canDraft` 为真后，以 `draftTemplate` 为准生成草稿，保留所有标识字段。

单选题的 `options` 包含当前显示字母 `label`、原文 `text`、图片 `images` 和选中状态 `selected`。本人选中的原文在 `answer.choice`。批阅页也会尝试读取本人的答案，无法确认时返回 `answer: null`。导出题图时选项图片也会保存。

单选题模板保留 `id` 和题干 `stem`，只需把目标选项原文填入 `choice`。例如下面这行表示选中 TCP，页面上的选项字母可以变化。

```json
{"id":"17","stem":"2. (单选题) 哪种协议面向连接？","choice":"TCP"}
```

预检和回读均忽略题干开头的题号差异，合并连续空白，其余文字区分大小写。请直接复制 `options[].text`。同一题的选项文字重复、为空或含图片时仅支持读取。单选题不能附带 `text` 或 `images` 答案字段。

下面示例适用于两道简答题，先给出文字答案，再给另一题附上两张图。

```powershell
if (!$page.canDraft -or $page.questions.Count -ne 2) { throw '此示例需要两道空白简答题。' }
$draft = $page.draftTemplate
$draft.answers[0] | Add-Member -NotePropertyName text -NotePropertyValue "第一行`n第二行"
$draft.answers[1] | Add-Member -NotePropertyName images -NotePropertyValue @('2a.png','2b.png')
$draft | ConvertTo-Json -Depth 8 | Out-File .\draft.json -Encoding utf8 -NoClobber
& $cli -Draft .\draft.json
```

每个 `id` 必须出现一次，禁止用题目序号代替。每条简答题答案至少有 `text` 或 `images`，两者并用时先插入纯文本，再按数组顺序插图。图片须与 JSON 同目录，只填写文件名。支持 PNG、JPEG、GIF，单图上限 20 MB，JSON 上限 1 MB。

默认只检查输入文件、页面身份、题目和已有答案，**不会上传或保存**。预检结果的 `choices` 列出每道单选的题目 ID、当前字母和匹配的原文，便于暂存前核对。获得暂存授权后才运行下一条命令。暂存期间避免在其他窗口编辑同一作业。

```powershell
$result = & $cli -Draft .\draft.json -Save
$result | Select-Object saved,verified,answers
```

暂存会再次检查整页，等图片加载后调用超星的暂时保存功能。课序重新打开作业并逐题比对文字、图片数量、地址路径和尺寸，全部匹配才返回 `saved=true` 和 `verified=true`。接口不提供正式提交。已上传的图片在保存失败后仍可能留在超星。

## 直接调用可执行文件

```text
CourseDesk.exe --list-assignments [--pending] [--course 名称] output.json
CourseDesk.exe --inspect-assignment [--images] URL output.json
CourseDesk.exe --check-assignment-draft draft.json output.json
CourseDesk.exe --save-assignment-draft draft.json output.json
CourseDesk.exe --read-assignment URL output.json
```

原有 `--read-assignment` 仍返回 `page` 和 `frames` 的原始 HTML。可通过 `& $cli -Url $item.url -Raw` 调用，不能和 `-Images` 同用。输出为 UTF-8 JSON，始终新建文件。自写调用器时等主进程退出后再读文件，避免用 `Start-Process -Wait` 等待整个 WebView2 进程树。

退出码 0 表示命令成功，1 表示 JSON 含 `code`、`error` 和可能的 `questionId`，2 表示参数不完整或无法创建输出。PowerShell 脚本遇到失败会抛出异常，指定 `-OutputFile` 可保留结果。常见处理方式如下。

| 错误码 | 处理方式 |
| --- | --- |
| `invalid_input` | 检查草稿字段、文件名、格式和大小。 |
| `wrong_assignment`、`wrong_questions` | 重新读取目标页，核对作业及题目 ID。 |
| `draft_exists` | 保留现有答案，重新读题查看内容。 |
| `unsupported_choice`、`choice_not_found`、`choice_mismatch` | 核对题干和选项原文。选项存在歧义或页面状态异常时请打开原页检查。 |
| `not_editable`、`unsupported_page`、`unsupported_question` | 检查作答状态和题型，必要时查看原页。 |
| `save_failed`、`save_unknown`、`timeout` | 先重新读题确认服务器上的内容，不要盲目重试。 |
