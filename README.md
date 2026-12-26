<p align="center"><img src="CourseDesk-source.webp" alt="课序图标" width="88"></p>

<h1 align="center">课序 · CourseDesk</h1>

<p align="center">把超星里散落在各门课的作业和资料，放到一个 Windows 工作台里。</p>

<p align="center"><a href="../../releases">下载 Windows 安装包</a> · <a href="CHANGELOG.md">更新记录</a> · <a href="LICENSE">MIT</a></p>

![课序待办界面，使用虚构的课程和作业数据](docs/workbench.png)

到周末想看下周要交什么，在课序打开日历就能扫一遍。课程作业和自己记的待办排在一起。要交作业时，从详情跳回超星原页；要找讲义，就进课程资料按课找。

## 平时怎么用

- **看作业。** 按截止时间、课程和完成状态找待办，也可以在月历里查看某天的安排。
- **记自己的事。** 个人待办可以写备注、设截止时间和提醒。还没登录也能用。
- **找课程资料。** 按课程和目录浏览，收藏常用资料，也能把文件直接拖到支持文件拖放的应用。
- **收提醒。** 可以订阅临近截止、批改结果和资料更新。支持 Windows 通知、托盘后台同步与全局快捷键。

## 安装

需要 Windows 10 或 11（x64）和 Microsoft Edge WebView2 Runtime。从 [Releases](../../releases) 下载 `CourseDesk-版本号-windows-x64.msi`，安装后在开始菜单打开「课序」。首次使用课程同步时，点「登录超星」，在打开的超星页面完成登录。

课序是个人维护的第三方客户端。作业提交和访问权限以超星页面为准，平台页面调整时同步功能也可能受影响。

登录会话、同步快照和工作台设置保存在当前 Windows 用户的 WebView2 浏览器资料中，默认位于 `%LOCALAPPDATA%\CourseDesk\Browser`。课程文件缓存位置可在设置中查看或更改。反馈问题时，请用示例数据重现，提交前遮住姓名、学号、课程链接和页面里的账号信息。

## 给脚本和 AI 助手用的作业接口

在源码目录构建后，用 `.\scripts\Invoke-Assignment.ps1 -Pending` 查询待处理作业。支持读取题干、选项和已有答案，导出题图，预检并暂存空白的单选题、简答题及两者混排的作业。单选题按选项原文匹配，适应选项乱序。接口没有正式提交命令。用法和回读校验见[作业接口说明](docs/assignments.md)。

## 从源码构建

准备 Windows x64、Windows 10 或 11 SDK，以及 Windows PowerShell。运行应用需要 WebView2 Runtime，运行前端测试需要 Node.js 22 或更新版本。首次构建会从 NuGet 下载固定版本的 WebView2 SDK，打包时还会下载 WiX Toolset。

```powershell
.\build.ps1
.\app\CourseDesk.exe
```

```powershell
node --test tests/*.test.cjs
.\tests\file-drop.ps1
.\tests\assignment-cli.ps1
.\installer\build.ps1
```

应用输出到 `app/`，安装包输出到 `dist/CourseDesk.msi`。桌面宿主使用 C#、WinForms 和 WebView2，工作台页面在 `ui/`，安装工程在 `installer/`。版本打包流程见 [发布说明](docs/releasing.md)。

## 反馈

在 [Issues](../../issues) 里说明课序版本、Windows 版本、复现步骤，以及你原本期望看到的结果。如果问题只出现在某门课，用「示例课程」代替真实课名即可。
