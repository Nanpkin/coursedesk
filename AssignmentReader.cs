using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class AssignmentReader {
    const string CachePage = "https://desk.local/assignment-reader";
    const string Usage = "CourseDesk.exe --list-assignments <output.json> | --read-assignment <https-url> <output.json>";
    const string DocumentScript = @"(() => ({
        url: location.href,
        title: document.title,
        html: document.documentElement.outerHTML
    }))()";

    public static int Run(string[] args) {
        bool list = args[0] == "--list-assignments";
        if (args.Length != (list ? 2 : 3)) {
            Console.Error.WriteLine(Usage);
            return 2;
        }
        var json = new JavaScriptSerializer { MaxJsonLength = 32000000 };
        try {
            using (var output = new StreamWriter(new FileStream(args[args.Length - 1], FileMode.CreateNew),
                new UTF8Encoding(false))) {
                try {
                    var result = ReadInBrowser(list ? CachePage : AssignmentUrl(args[1]).AbsoluteUri, list, json);
                    output.Write(json.Serialize(result));
                    return 0;
                } catch (Exception error) {
                    output.Write(json.Serialize(new { error = error.Message }));
                    return 1;
                }
            }
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
            return 2;
        }
    }

    static Uri AssignmentUrl(string address) {
        var url = CourseDesk.School(address);
        if (url.Scheme != Uri.UriSchemeHttps || !url.IsDefaultPort || url.UserInfo.Length != 0 ||
            !CourseDesk.IsHomeworkAddress(url.AbsoluteUri))
            throw new InvalidOperationException("请输入超星作业的 HTTPS 链接。");
        return url;
    }

    static object ReadInBrowser(string address, bool list, JavaScriptSerializer json) {
        object result = null;
        Exception failure = null;
        using (var host = new Form { ShowInTaskbar = false, Opacity = 0 }) {
            var view = new WebView2 { Dock = DockStyle.Fill };
            host.Controls.Add(view);
            using (var deadline = new Timer { Interval = 45000 }) {
                deadline.Tick += (s, e) => {
                    failure = new TimeoutException("读取作业超时，请检查网络或超星登录状态。");
                    host.Close();
                };
                host.Shown += async (s, e) => {
                    deadline.Start();
                    try {
                        if (!Directory.Exists(CourseDesk.BrowserProfile))
                            throw new InvalidOperationException("没有找到课序的浏览器资料，请先在课序中登录超星。");
                        var environment = await CoreWebView2Environment.CreateAsync(null, CourseDesk.BrowserProfile);
                        if (host.IsDisposed) return;
                        await view.EnsureCoreWebView2Async(environment);
                        if (host.IsDisposed) return;
                        var core = view.CoreWebView2;
                        core.Settings.IsWebMessageEnabled = false;
                        core.Settings.AreHostObjectsAllowed = false;
                        core.Settings.AreDefaultScriptDialogsEnabled = false;
                        core.NewWindowRequested += (sender, args) => args.Handled = true;
                        core.DownloadStarting += (sender, args) => args.Cancel = true;
                        result = list ? await ReadList(core, environment, json) : await ReadPage(core, address, json);
                    } catch (Exception error) {
                        if (failure == null) failure = error;
                    } finally {
                        if (!host.IsDisposed) host.Close();
                    }
                };
                Application.Run(host);
            }
        }
        if (failure != null) throw failure;
        return result;
    }

    static async Task Navigate(CoreWebView2 core, string address, Func<string, bool> allowed) {
        var loaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        core.NavigationStarting += (s, e) => {
            if (allowed(e.Uri)) return;
            e.Cancel = true;
            loaded.TrySetException(new InvalidOperationException("作业跳转到登录、验证或其他页面，请检查课序登录状态。"));
        };
        core.NavigationCompleted += (s, e) => {
            if (e.IsSuccess && e.HttpStatusCode < 400) loaded.TrySetResult(true);
            else loaded.TrySetException(new IOException("页面加载失败（HTTP " + e.HttpStatusCode + "，" + e.WebErrorStatus + "）。"));
        };
        core.Navigate(address);
        await loaded.Task;
    }

    static async Task<object> ReadList(CoreWebView2 core, CoreWebView2Environment environment, JavaScriptSerializer json) {
        string account = await CourseDesk.ReadAccount(core);
        if (account == null) throw new InvalidOperationException("请先在课序中登录超星并同步课程作业。");
        core.AddWebResourceRequestedFilter(CachePage, CoreWebView2WebResourceContext.Document,
            CoreWebView2WebResourceRequestSourceKinds.Document);
        core.WebResourceRequested += (s, e) => {
            if (e.Request.Uri == CachePage)
                e.Response = environment.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes("<!doctype html>")),
                    200, "OK", "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store");
        };
        await Navigate(core, CachePage, url => url == CachePage);
        var snapshot = await core.ExecuteScriptAsync(@"(() => {
            const saved = JSON.parse(localStorage.getItem(" + json.Serialize("courseDesk:" + account) + @") || 'null');
            if (!Array.isArray(saved?.courses)) return null;
            return {
                syncedAt: saved.time ? new Date(saved.time).toISOString() : null,
                assignments: saved.courses.flatMap(course => (course?.tasks || []).filter(task => task?.name)
                    .map(task => ({course: course.name, title: task.name, status: task.status, url: task.url})))
            };
        })()");
        var result = json.DeserializeObject(snapshot);
        if (result == null) throw new InvalidOperationException("没有找到当前账号的作业缓存，请先同步课程作业。");
        return result;
    }

    static bool IsSchoolPage(string address) {
        Uri uri;
        return Uri.TryCreate(address, UriKind.Absolute, out uri) && uri.Scheme == Uri.UriSchemeHttps &&
            uri.IsDefaultPort && uri.UserInfo.Length == 0 && CourseDesk.Domain(uri, "chaoxing.com") &&
            !uri.Host.StartsWith("passport", StringComparison.OrdinalIgnoreCase) &&
            uri.AbsolutePath.IndexOf("antispider", StringComparison.OrdinalIgnoreCase) < 0;
    }

    static async Task<object> ReadPage(CoreWebView2 core, string address, JavaScriptSerializer json) {
        var frames = new List<CoreWebView2Frame>();
        core.FrameCreated += (s, e) => {
            var frame = e.Frame;
            frames.Add(frame);
            frame.Destroyed += (sender, args) => frames.Remove(frame);
        };
        await Navigate(core, address, IsSchoolPage);
        var page = json.Deserialize<Dictionary<string,string>>(await core.ExecuteScriptAsync(DocumentScript));
        if (page == null || !IsSchoolPage(page["url"]))
            throw new IOException("未能读取超星作业页面。");
        var documents = new List<Dictionary<string,string>>();
        foreach (var frame in frames.ToArray()) {
            if (frame.IsDestroyed() != 0) continue;
            string raw = await frame.ExecuteScriptAsync("location.protocol === 'https:' && " +
                "location.hostname.endsWith('.chaoxing.com') && !location.hostname.startsWith('passport') ? " +
                DocumentScript + " : null");
            var document = json.Deserialize<Dictionary<string,string>>(raw);
            if (document != null && IsSchoolPage(document["url"])) documents.Add(document);
        }
        return new { page, frames = documents };
    }
}
