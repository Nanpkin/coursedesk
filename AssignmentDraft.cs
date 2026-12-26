using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// Only the named images are exposed as File objects. Never send local paths,
// scripts or HTML supplied by the caller to the homework page.
internal sealed class AssignmentDraft {
    public string url, title, workId, answerId;
    public readonly List<object> answers = new List<object>();
    [ScriptIgnore] public readonly List<string> Files = new List<string>();

    static Dictionary<string, object> Fields(object value, params string[] allowed) {
        var fields = value as Dictionary<string, object>;
        if (fields == null || fields.Keys.Any(key => !allowed.Contains(key)))
            throw new ArgumentException("草稿格式无效或含未知字段，请使用读题结果中的 draftTemplate。");
        return fields;
    }

    static string Required(Dictionary<string, object> fields, string key, bool number = false) {
        object value;
        if (!fields.TryGetValue(key, out value) || !(value is string) || String.IsNullOrWhiteSpace((string)value)
            || (number && !Regex.IsMatch((string)value, @"\A[0-9]+\z")))
            throw new ArgumentException("草稿字段 " + key + " 必须是" + (number ? "纯数字" : "非空") + "字符串。");
        return (string)value;
    }

    internal static AssignmentDraft Load(string file, JavaScriptSerializer json) {
        var source = new FileInfo(file);
        if (source.FullName.StartsWith(@"\\") || !source.Exists || source.Length > 1024*1024)
            throw new ArgumentException("请提供本地不超过 1 MB 的草稿 JSON。");
        var raw = Fields(json.DeserializeObject(File.ReadAllText(source.FullName, Encoding.UTF8)),
            "url", "title", "workId", "answerId", "answers");
        var draft = new AssignmentDraft {
            url = Required(raw, "url"), title = Required(raw, "title"),
            workId = Required(raw, "workId", true), answerId = Required(raw, "answerId", true)
        };
        Uri address;
        if (!Uri.TryCreate(draft.url, UriKind.Absolute, out address) ||
            address.GetLeftPart(UriPartial.Path) != "https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task")
            throw new ArgumentException("暂存只接受作业列表中的超星作业入口链接。");
        object rows;
        if (!raw.TryGetValue("answers", out rows) || !(rows is object[]) || ((object[])rows).Length == 0)
            throw new ArgumentException("answers 必须是非空数组。");
        var ids = new HashSet<string>();
        foreach (var item in (object[])rows) {
            var row = Fields(item, "id", "text", "images", "stem", "choice");
            var id = Required(row, "id", true);
            try {
                if (!ids.Add(id)) throw new ArgumentException("题目 ID 重复。");
                if (row.ContainsKey("choice") || row.ContainsKey("stem")) {
                    if (row.ContainsKey("text") || row.ContainsKey("images"))
                        throw new ArgumentException("单选题不能同时填写简答内容。");
                    draft.answers.Add(new { id, stem = Required(row, "stem"), choice = Required(row, "choice") });
                    continue;
                }
                var text = row.ContainsKey("text") ? Required(row, "text").Replace("\r\n", "\n").Replace('\r', '\n') : null;
                var images = new List<object>();
                if (row.ContainsKey("images")) {
                    var names = row["images"] as object[];
                    if (names == null) throw new ArgumentException("images 必须是图片文件名数组。");
                    foreach (var name in names) images.Add(draft.ImageFile(source.DirectoryName, name as string));
                }
                if (text == null && images.Count == 0) throw new ArgumentException("缺少答案。");
                draft.answers.Add(new { id, text, images });
            } catch (Exception error) {
                error.Data["questionId"] = id;
                error.Data["code"] = "invalid_input";
                throw;
            }
        }
        return draft;
    }

    object ImageFile(string directory, string name) {
        if (String.IsNullOrWhiteSpace(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
            !Regex.IsMatch(name, @"\.(png|gif|jpe?g)\z", RegexOptions.IgnoreCase))
            throw new ArgumentException("图片仅允许与草稿同目录的 PNG、JPEG 或 GIF 文件名。");
        var file = new FileInfo(Path.Combine(directory, name));
        if (!file.Exists || file.Length == 0 || file.Length > 20*1024*1024 ||
            (file.Attributes & FileAttributes.ReparsePoint) != 0)
            throw new ArgumentException("图片缺失、为空、是链接或超过 20 MB。");
        var ext = file.Extension.ToLowerInvariant();
        var format = ext == ".png" ? ImageFormat.Png : ext == ".gif" ? ImageFormat.Gif : ImageFormat.Jpeg;
        using (var stream = file.OpenRead())
        using (var image = Image.FromStream(stream, false, true)) {
            if (image.RawFormat.Guid != format.Guid) throw new ArgumentException("图片格式与扩展名不符。");
            Files.Add(file.FullName);
            return new { index = Files.Count - 1, width = image.Width, height = image.Height, size = file.Length };
        }
    }
}
