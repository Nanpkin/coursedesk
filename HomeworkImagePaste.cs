using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;

internal static class HomeworkImagePaste {
    const int Limit = 20 * 1024 * 1024;
    internal static readonly string Script = LoadScript();

    static string LoadScript() {
        using (var reader = new StreamReader(typeof(HomeworkImagePaste).Assembly.GetManifestResourceStream("HomeworkImagePaste.js")))
            return reader.ReadToEnd();
    }
    static void CheckSize(long size) {
        if (size > Limit) throw new InvalidOperationException("图片超过超星的 20 MB 单图上限。");
    }
    static byte[] ReadBytes(Stream stream) {
        if (stream.CanSeek) { CheckSize(stream.Length); stream.Position = 0; }
        using (var output = new MemoryStream()) {
            byte[] buffer = new byte[81920];
            int read;
            while ((read = stream.Read(buffer, 0, buffer.Length)) > 0) {
                CheckSize(output.Length + read);
                output.Write(buffer, 0, read);
            }
            return output.ToArray();
        }
    }
    internal static byte[] Read(IDataObject data, out string extension) {
        extension = null;
        if (data == null) return null;
        foreach (var format in new[] {"image/gif", "GIF", "image/jpeg", "JFIF", "JPEG", "image/png", "PNG"}) {
            if (!data.GetDataPresent(format, false)) continue;
            var raw = data.GetData(format, false);
            extension = format.ToLowerInvariant().Contains("gif") ? "gif"
                : format.ToLowerInvariant().Contains("png") ? "png" : "jpg";
            var bytes = raw as byte[];
            if (bytes != null) { CheckSize(bytes.Length); return bytes; }
            var stream = raw as Stream;
            if (stream != null) return ReadBytes(stream);
        }
        var bitmap = data.GetData(DataFormats.Bitmap, true) as Image;
        if (bitmap == null) return null;
        extension = "png";
        using (var output = new MemoryStream()) {
            bitmap.Save(output, ImageFormat.Png);
            CheckSize(output.Length);
            return output.ToArray();
        }
    }
}
