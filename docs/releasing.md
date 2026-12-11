# 发布课序

把版本更新合入 `main`。`CourseDesk.cs` 的 `AssemblyVersion`、`AssemblyFileVersion` 与 `CHANGELOG.md` 的版本标题应对应。以 `v1.2.0` 为例，程序集版本为 `1.2.0.0`，更新记录的标题为 `## 1.2.0`。

确认 Actions 里的 **CI** 通过后，在默认分支的目标提交上创建并推送标签。

```powershell
git tag -a v1.2.0 -m 'CourseDesk v1.2.0'
git push origin v1.2.0
```

**Release** 会运行测试、生成 MSI 与 `SHA256SUMS.txt`，然后使用更新记录创建 Release 草稿。产物也会保留在本次 Actions 运行中，方便排查。项目使用工作流自带的 `GITHUB_TOKEN`，无需另外填入个人令牌。

只有分支写入能力时，也可以从默认分支上的目标提交新建 `release/v1.2.0`。同一条工作流会在打包和校验通过后创建 `v1.2.0` 标签及 Release 草稿。

打开 Releases 中的草稿，检查说明和附件。发布前可以在 Windows 上试装，确认应用能从开始菜单打开。确认后点击 **Publish release**。

在 PowerShell 中可用下列命令计算下载文件的 SHA-256，再与 `SHA256SUMS.txt` 中对应的值比对。

```powershell
Get-FileHash .\CourseDesk-v1.2.0-windows-x64.msi -Algorithm SHA256
```
