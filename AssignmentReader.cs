using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class AssignmentReader {
    const string CachePage = "https://desk.local/assignment-reader";
    const string List = "--list-assignments", Read = "--read-assignment", Inspect = "--inspect-assignment",
        Check = "--check-assignment-draft", Save = "--save-assignment-draft";
    const string Usage = "CourseDesk.exe (--list-assignments [--pending] [--course 名称] | --read-assignment URL | " +
        "--inspect-assignment [--images] URL | --check-assignment-draft draft.json | --save-assignment-draft draft.json) output.json";
    const string DocumentScript = @"(() => ({
        url: location.href,
        title: document.title,
        html: document.documentElement.outerHTML
    }))()";

    internal static bool IsCommand(string command) {
        return command == List || command == Read || command == Inspect || command == Check || command == Save;
    }

    sealed class Request {
        public string Command, Address, Output, Course = "";
        public bool Pending, Images;
        public AssignmentDraft Draft;
    }

    static Request Parse(string[] args, JavaScriptSerializer json) {
        var request = new Request { Command = args[0], Output = Path.GetFullPath(args.Last()) };
        int end = args.Length - 1;
        if (request.Command == List) {
            request.Address = CachePage;
            for (int i = 1; i < end; i++) {
                if (args[i] == "--pending" && !request.Pending) request.Pending = true;
                else if (args[i] == "--course" && request.Course == "" && i+1 < end &&
                    !String.IsNullOrWhiteSpace(args[i+1]) && !args[i+1].StartsWith("--")) request.Course = args[++i];
                else throw new ArgumentException(Usage);
            }
        } else if (request.Command == Inspect || request.Command == Read) {
            request.Images = request.Command == Inspect && args[1] == "--images";
            if (end != (request.Images ? 3 : 2)) throw new ArgumentException(Usage);
            request.Address = AssignmentUrl(args[end-1]).AbsoluteUri;
        } else {
            if (end != 2) throw new ArgumentException(Usage);
            request.Draft = AssignmentDraft.Load(args[1], json);
            request.Address = AssignmentUrl(request.Draft.url).AbsoluteUri;
        }
        return request;
    }

    public static int Run(string[] args) {
        if (args.Length < (args[0] == List ? 2 : 3) || args.Last().StartsWith("--") ||
            (args[0] == List && args[args.Length-2] == "--course")) {
            Console.Error.WriteLine(Usage);
            return 2;
        }
        var json = new JavaScriptSerializer { MaxJsonLength = 32000000 };
        try {
            using (var output = new StreamWriter(new FileStream(args[args.Length - 1], FileMode.CreateNew),
                new UTF8Encoding(false))) {
                try {
                    var request = Parse(args, json);
                    var result = Execute(request, json);
                    output.Write(json.Serialize(result));
                    return 0;
                } catch (Exception error) {
                    var code = error is ArgumentException ? "invalid_input" :
                        error is TimeoutException ? "timeout" : "read_failed";
                    output.Write(json.Serialize(new { ok = false, code = error.Data["code"] ?? code,
                        error = error.Message, questionId = error.Data["questionId"] }));
                    return 1;
                }
            }
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
            return 2;
        }
    }

    static object Execute(Request request, JavaScriptSerializer json) {
        if (request.Command != Save) return ReadInBrowser(request, json);
        // Two agents must not both see an empty form and race to save over it.
        bool first;
        using (var guard = new System.Threading.EventWaitHandle(false, System.Threading.EventResetMode.AutoReset,
            @"Local\CourseDesk.Draft." + request.Draft.workId, out first)) {
            if (!first) {
                var error = new IOException("该作业正在暂存，请稍后重新读题。");
                error.Data["code"] = "busy";
                throw error;
            }
            return ReadInBrowser(request, json);
        }
    }

    static Uri AssignmentUrl(string address) {
        Uri url;
        if (!Uri.TryCreate(address, UriKind.Absolute, out url) || !IsSchoolPage(address) ||
            !CourseDesk.IsHomeworkAddress(url.AbsoluteUri))
            throw new ArgumentException("请输入超星作业的 HTTPS 链接。");
        return url;
    }

    static string Script(string name) {
        using (var reader = new StreamReader(typeof(AssignmentReader).Assembly.GetManifestResourceStream(name)))
            return reader.ReadToEnd();
    }

    static object ReadInBrowser(Request request, JavaScriptSerializer json) {
        object result = null;
        Exception failure = null;
        using (var host = new Form { ShowInTaskbar = false, Opacity = 0 }) {
            var view = new WebView2 { Dock = DockStyle.Fill };
            host.Controls.Add(view);
            using (var deadline = new Timer { Interval = request.Command == Save ? 180000 : 45000 }) {
                deadline.Tick += (s, e) => {
                    failure = new TimeoutException(request.Command == Save ?
                        "暂存超时，结果未知。请重新读取作业核对草稿，勿直接重试。" : "读取作业超时，请检查网络或超星登录状态。");
                    if (request.Command == Save) failure.Data["code"] = "save_unknown";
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
                        if (request.Command == List) result = await ReadList(core, environment, json, request);
                        else if (request.Command == Read) result = await ReadPage(core, request.Address, json);
                        else result = await RunAssignment(core, environment, json, request);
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
        EventHandler<CoreWebView2NavigationStartingEventArgs> start = (s, e) => {
            if (allowed(e.Uri)) return;
            e.Cancel = true;
            loaded.TrySetException(new InvalidOperationException("作业跳转到登录、验证或其他页面，请检查课序登录状态。"));
        };
        EventHandler<CoreWebView2NavigationCompletedEventArgs> finish = (s, e) => {
            if (e.IsSuccess && e.HttpStatusCode < 400) loaded.TrySetResult(true);
            else loaded.TrySetException(new IOException("页面加载失败（HTTP " + e.HttpStatusCode + "，" + e.WebErrorStatus + "）。"));
        };
        core.NavigationStarting += start;
        core.NavigationCompleted += finish;
        try {
            core.Navigate(address);
            await loaded.Task;
        } finally {
            core.NavigationStarting -= start;
            core.NavigationCompleted -= finish;
        }
    }

    static async Task<object> ReadList(CoreWebView2 core, CoreWebView2Environment environment, JavaScriptSerializer json, Request request) {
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
        var snapshot = await core.ExecuteScriptAsync("(() => {\n" + Script("sync.js") + "\n" +
            Script("AssignmentList.js") + "\nreturn assignmentList(" + json.Serialize(account) + "," +
            json.Serialize(request.Pending) + "," + json.Serialize(request.Course) + "); })()");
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

    static async Task<Dictionary<string, object>> PageAction(CoreWebView2 core, JavaScriptSerializer json,
        string action, object plan, string[] files = null) {
        var script = "async function(action, plan) { return JSON.stringify(await (" + Script("AssignmentPage.js") +
            ").call(this, action, plan, " + HomeworkImagePaste.Script + ")); }";
        if (action != "inspect" && new Uri(core.Source).GetLeftPart(UriPartial.Path) !=
            "https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork")
            throw new IOException("当前页面不是支持的超星作答页。");
        var raw = await CourseDesk.CallWithFiles(core, json, files, script, action, plan);
        var result = json.DeserializeObject(raw) as Dictionary<string, object>;
        if (result == null) throw new IOException("未收到作答页结果。");
        if (!Object.Equals(result["ok"], true)) {
            var error = new IOException((string)result["error"]);
            error.Data["code"] = result["code"];
            if (result.ContainsKey("questionId")) error.Data["questionId"] = result["questionId"];
            throw error;
        }
        return result;
    }

    // The site shares one POST endpoint between save and submit. Allow only a
    // single draft request, and never during inspection, preflight or readback.
    static async Task<object> RunAssignment(CoreWebView2 core, CoreWebView2Environment environment,
        JavaScriptSerializer json, Request request) {
        bool allowSave = false, sent = false;
        core.AddWebResourceRequestedFilter("*addStudentWorkNewWeb*", CoreWebView2WebResourceContext.All,
            CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += (sender, e) => {
            var url = new Uri(e.Request.Uri);
            if (url.AbsolutePath.IndexOf("addStudentWorkNewWeb", StringComparison.OrdinalIgnoreCase) < 0) return;
            var query = System.Web.HttpUtility.ParseQueryString(url.Query);
            if (allowSave && !sent && e.Request.Method == "POST" &&
                url.GetLeftPart(UriPartial.Path) == "https://mooc1.chaoxing.com/mooc-ans/work/addStudentWorkNewWeb" &&
                query["pyFlag"] == "1" && query["saveStatus"] == "1") {
                sent = true;
                return;
            }
            e.Response = environment.CreateWebResourceResponse(new MemoryStream(), 403, "Blocked", "");
        };
        if (request.Images) await core.CallDevToolsProtocolMethodAsync("Page.enable", "{}");
        await Navigate(core, request.Address, IsSchoolPage);
        if (request.Command == Inspect) {
            var snapshot = await PageAction(core, json, "inspect", new { url = request.Address });
            if (request.Images) await ExportImages(core, json, snapshot, request.Output);
            return snapshot;
        }
        var draft = request.Draft;
        var check = await PageAction(core, json, "check", draft);
        if (request.Command == Check) return check;
        try {
            allowSave = true;
            var saved = await PageAction(core, json, "save", draft, draft.Files.ToArray());
            allowSave = false;
            if (!sent) throw new IOException("未检测到暂存请求。");
            await Navigate(core, request.Address, IsSchoolPage);
            return await PageAction(core, json, "verify", new {
                draft.url, draft.title, draft.workId, draft.answerId, answers = saved["answers"]
            });
        } catch (Exception error) {
            if (!sent || Object.Equals(error.Data["code"], "save_failed")) throw;
            var uncertain = new IOException("已发出暂存请求，但未能确认结果。请先重新读题，勿直接重试。" + error.Message);
            uncertain.Data["code"] = "save_unknown";
            uncertain.Data["questionId"] = error.Data["questionId"];
            throw uncertain;
        }
    }

    // Reuse the exact response already loaded by the signed-in page. Avoid
    // replaying attachment links or copying login headers to another client.
    static async Task ExportImages(CoreWebView2 core, JavaScriptSerializer json, Dictionary<string, object> page,
        string output) {
        var tree = (Dictionary<string, object>)json.DeserializeObject(
            await core.CallDevToolsProtocolMethodAsync("Page.getFrameTree", "{}"));
        var root = (Dictionary<string, object>)tree["frameTree"];
        var frameId = (string)((Dictionary<string, object>)root["frame"])["id"];
        var directory = output + ".images";
        if (Directory.Exists(directory)) throw new IOException("题图目录已存在，请更换输出文件名。");
        page["imagesComplete"] = true;
        int number = 0;
        foreach (Dictionary<string, object> question in (object[])page["questions"]) {
            number++;
            int index = 0;
            var images = ((object[])question["images"]).AsEnumerable();
            if (question.ContainsKey("options"))
                images = images.Concat(((object[])question["options"]).Cast<Dictionary<string, object>>()
                    .SelectMany(option => (object[])option["images"]));
            foreach (Dictionary<string, object> image in images) {
                index++;
                var url = image["url"] as string;
                try {
                    if (!IsSchoolPage(url) || !Object.Equals(image["loaded"], true))
                        throw new IOException("题图未加载或来源不受支持。");
                    var resource = json.Deserialize<Dictionary<string, object>>(await core.CallDevToolsProtocolMethodAsync(
                        "Page.getResourceContent", json.Serialize(new { frameId, url })));
                    if (!Object.Equals(resource["base64Encoded"], true)) throw new IOException("未取得题图二进制数据。");
                    var bytes = Convert.FromBase64String((string)resource["content"]);
                    string ext = ImageExtension(bytes);
                    Directory.CreateDirectory(directory);
                    string path = Path.Combine(directory, number.ToString("D3") + "-" + index.ToString("D2") + ext);
                    using (var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
                        file.Write(bytes, 0, bytes.Length);
                    image["file"] = path;
                } catch (Exception error) {
                    page["imagesComplete"] = false;
                    image["error"] = error is IOException ? error.Message : "无法读取浏览器中的题图。";
                }
            }
        }
    }

    static string ImageExtension(byte[] bytes) {
        if (bytes.Length >= 12) {
            if (bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff) return ".jpg";
            if (bytes[0] == 137 && Encoding.ASCII.GetString(bytes, 1, 3) == "PNG") return ".png";
            if (Encoding.ASCII.GetString(bytes, 0, 3) == "GIF") return ".gif";
            if (Encoding.ASCII.GetString(bytes, 0, 4) == "RIFF" && Encoding.ASCII.GetString(bytes, 8, 4) == "WEBP") return ".webp";
        }
        throw new IOException("题图格式不受支持。");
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
