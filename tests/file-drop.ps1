# Run with Windows PowerShell after building app/CourseDesk.exe.
$ErrorActionPreference = 'Stop'
$assembly = (Resolve-Path (Join-Path $PSScriptRoot '../app/CourseDesk.exe')).Path
$source = @'
using System;
using System.IO;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Windows.Forms;

public class CourseDeskDropTest {
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    static extern uint DragQueryFile(IntPtr handle,uint index,StringBuilder path,uint size);
    [DllImport("ole32.dll")] static extern void ReleaseStgMedium(ref STGMEDIUM medium);

    [STAThread] public static void Main(string[] args) {
        string dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),Guid.NewGuid().ToString("N"))).FullName;
        string file=Path.Combine(dir,"测试资料.PDF");
        try {
            File.WriteAllText(file,"attachment bytes");
            var app=Assembly.LoadFrom(args[0]).GetType("CourseDesk");
            var flags=BindingFlags.NonPublic|BindingFlags.Static;
            var name=(string)app.GetMethod("ResourceName",flags).Invoke(null,new object[]{"测试资料.PDF","pdf"});
            if(name!=Path.GetFileName(file))throw new Exception("Original file name changed");
            var data=(System.Runtime.InteropServices.ComTypes.IDataObject)app.GetMethod("DragFileData",flags).Invoke(null,new object[]{file});
            var format=new FORMATETC{cfFormat=15,dwAspect=DVASPECT.DVASPECT_CONTENT,lindex=-1,tymed=TYMED.TYMED_HGLOBAL};
            STGMEDIUM medium;
            data.GetData(ref format,out medium);
            try {
                var path=new StringBuilder(1024);
                if(DragQueryFile(medium.unionmember,0xffffffff,null,0)!=1 ||
                    DragQueryFile(medium.unionmember,0,path,1024)==0 ||
                    path.ToString()!=file || File.ReadAllText(path.ToString())!="attachment bytes")
                    throw new Exception("The drop target could not read the original file");
            } finally {ReleaseStgMedium(ref medium);}
            Console.WriteLine("PASS native file-drop format, original name and contents");
            var feedback=app.Assembly.GetType("FileDragFeedback");
            using(var control=new Control())
            using(var start=(IDisposable)Activator.CreateInstance(feedback,control,file)) {
                var copy=(IntPtr)feedback.GetField("copy",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(start);
                var none=(IntPtr)feedback.GetField("none",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(start);
                if(copy==IntPtr.Zero || none==IntPtr.Zero)throw new Exception("Missing file drag cursors");
                using(var a=Icon.FromHandle(copy).ToBitmap())
                using(var b=Icon.FromHandle(none).ToBitmap()) {
                    bool hasFileIcon=false,differentFeedback=false;
                    int offset=SystemInformation.IconSize.Width/2;
                    for(int y=0;y<a.Height;y++)for(int x=0;x<a.Width;x++) {
                        var pixel=a.GetPixel(x,y);
                        if(x>=offset && y>=offset && pixel.A!=0)hasFileIcon=true;
                        if(pixel!=b.GetPixel(x,y))differentFeedback=true;
                    }
                    if(!hasFileIcon || !differentFeedback)throw new Exception("Missing file icon or exit-state feedback");
                }
            }
            Console.WriteLine("PASS file-type drag image and copy/invalid states");
        } finally {File.Delete(file);Directory.Delete(dir);}
    }
}
'@
$tempExe = Join-Path ([IO.Path]::GetTempPath()) ('CourseDeskDropTest-' + [guid]::NewGuid().ToString('N') + '.exe')
try {
    Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms,System.Drawing -OutputAssembly $tempExe -OutputType ConsoleApplication
    & $tempExe $assembly
    if ($LASTEXITCODE) { throw "File-drop test failed ($LASTEXITCODE)" }
} finally {
    if (Test-Path -LiteralPath $tempExe) { Remove-Item -LiteralPath $tempExe }
}
