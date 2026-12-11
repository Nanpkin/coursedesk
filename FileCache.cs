using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

// All decisions about the lifetime of a downloaded course file go through this class.
sealed class FileCache {
    public sealed class Options {
        public int days {get;set;}
        public int limitMB {get;set;}
        public string period {get;set;}
        public bool history {get;set;}
        public string folder {get;set;}
        public string[] previous {get;set;}
        public Options(){days=2;period="work";}
        public bool Valid(){return days>=1 && days<=365 && limitMB>=0 && limitMB<=65536 &&
            (period=="work" || period=="exit" || period=="manual" || period=="hourly");}
    }
    public struct Usage {public long bytes;public int files;public int removed;}
    readonly string defaultRoot;
    string root;
    string[] folders;
    const string marker=".coursedesk-cache";
    readonly object gate=new object();
    readonly Dictionary<string,int> active=new Dictionary<string,int>();
    readonly HashSet<string> owners=new HashSet<string>();
    public FileCache(string folder){defaultRoot=root=folder;folders=new[]{folder};}
    public string DefaultRoot {get{return defaultRoot;}}
    public string CurrentRoot {get{lock(gate)return root;}}
    public static string FileDirectory(string path){
        if(string.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path))throw new ArgumentException("请选择有效的文件夹。");
        var absolute=Path.GetFullPath(path);
        var leaf=Path.GetFileName(absolute.TrimEnd(Path.DirectorySeparatorChar));
        return string.Equals(leaf,"CourseDesk-Open",StringComparison.OrdinalIgnoreCase)
            ? absolute.TrimEnd(Path.DirectorySeparatorChar)
            : Path.Combine(absolute,"CourseDesk-Open");
    }
    static bool DirectoryNameValid(string path){
        return !string.IsNullOrEmpty(path) && Path.IsPathRooted(path) &&
            string.Equals(Path.GetFileName(path),"CourseDesk-Open",StringComparison.OrdinalIgnoreCase);
    }
    public void ValidateFolder(string folder){
        if(!DirectoryNameValid(folder))throw new ArgumentException("请选择文件夹或恢复系统默认位置。");
        if(!Directory.Exists(Path.GetDirectoryName(folder)))throw new IOException("找不到所选目录，请检查磁盘或重新选择。");
        Directory.CreateDirectory(folder);
        if(!Normal(folder))throw new IOException("所选目录不支持存储课序临时文件。");
        if(!SamePath(folder,defaultRoot)){
            var flag=Path.Combine(folder,marker);
            if(!File.Exists(flag)){
                if(Directory.GetFileSystemEntries(folder).Length>0)throw new IOException("该目录下的 CourseDesk-Open 已被占用，请选择其他目录。");
                using(File.Open(flag,FileMode.CreateNew,FileAccess.Write,FileShare.None)){}
            }
        }
        var test=Path.Combine(folder,".test-"+Guid.NewGuid().ToString("N"));
        using(var stream=new FileStream(test,FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose))stream.WriteByte(0);
    }
    static bool SamePath(string a,string b){return string.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
    public void Switch(Options options){
        lock(gate){
            root=string.IsNullOrEmpty(options.folder)?defaultRoot:options.folder;
            if(!DirectoryNameValid(root))root=defaultRoot;
            folders=new[]{root,defaultRoot}.Concat(options.previous??new string[0])
                .Where(DirectoryNameValid).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        }
    }
    static bool Normal(string path){return (File.GetAttributes(path)&FileAttributes.ReparsePoint)==0;}
    static bool Owned(string name){
        var parts=name.Split('.');
        Guid id;
        return (parts.Length==1 || parts.Length==2) && parts.All(p=>Guid.TryParseExact(p,"N",out id));
    }
    static string Hash(string key){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(key)),0,16).Replace("-","");
    }
    public string Start(string key){
        lock(gate){
            if(!SamePath(root,defaultRoot) && !File.Exists(Path.Combine(root,marker)))
                throw new IOException("缓存目录已变更或暂不可用，请在「文件与存储」中重新选择。");
            Directory.CreateDirectory(root);
            if(!Normal(root))throw new IOException("临时文件目录无效。");
            var dir=Path.Combine(root,Hash(key)+"."+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            Pin(dir);return dir;
        }
    }
    public void Pin(string dir){lock(gate){int n;active.TryGetValue(dir,out n);active[dir]=n+1;}}
    public void Release(string dir){lock(gate){int n;if(active.TryGetValue(dir,out n)){if(n==1)active.Remove(dir);else active[dir]=n-1;}}}
    // A file handed to another app can be read later, after the file dialog has closed.
    public void External(string dir){lock(gate){owners.Add(dir);}}
    public string Find(string key,string name,int days){
        lock(gate){
            if(!Directory.Exists(root)||!Normal(root))return null;
            if(!SamePath(root,defaultRoot) && !File.Exists(Path.Combine(root,marker)))return null;
            foreach(var dir in Directory.GetDirectories(root,Hash(key)+".*").OrderByDescending(Directory.GetLastWriteTimeUtc)){
                if(!Owned(Path.GetFileName(dir))||!Normal(dir)||Directory.GetLastWriteTimeUtc(dir)<DateTime.UtcNow.AddDays(-days))continue;
                var file=Path.Combine(dir,name);
                if(File.Exists(file)&&Normal(file))return file;
            }
            return null;
        }
    }
    public Usage Read(Options config,bool clean,bool all){
        lock(gate){
            var result=new Usage();
            var files=new List<FileInfo>();
            foreach(var folder in folders){
                if(!Directory.Exists(folder)||!Normal(folder))continue;
                if(!SamePath(folder,defaultRoot) && !File.Exists(Path.Combine(folder,marker)))continue;
                string[] directories;
                try{directories=Directory.GetDirectories(folder);}catch(IOException){continue;}catch(UnauthorizedAccessException){continue;}
                foreach(var dir in directories){
                    if(!Owned(Path.GetFileName(dir)))continue;
                    try{
                        if(!Normal(dir))continue;
                        foreach(var f in new DirectoryInfo(dir).GetFiles()){
                            if((f.Attributes&FileAttributes.ReparsePoint)!=0)continue;
                            result.bytes+=f.Length;result.files++;files.Add(f);
                        }
                        if(clean && !active.ContainsKey(dir) && !owners.Contains(dir) && Directory.GetFileSystemEntries(dir).Length==0)Directory.Delete(dir);
                    }catch(IOException){}catch(System.UnauthorizedAccessException){}
                }
            }
            if(!clean)return result;
            foreach(var f in files.OrderBy(item=>item.LastWriteTimeUtc)){
                string dir=f.DirectoryName;
                if(active.ContainsKey(dir)||owners.Contains(dir))continue;
                if(!all && f.LastWriteTimeUtc>DateTime.UtcNow.AddDays(-config.days) &&
                    (config.limitMB==0 || result.bytes<=(long)config.limitMB*1024*1024))continue;
                try{
                    // Some apps allow deletion while reading; check for live users before releasing their copy.
                    using(var check=File.Open(f.FullName,FileMode.Open,FileAccess.Read,FileShare.None)){}
                    long size=f.Length;
                    File.Delete(f.FullName);
                    result.bytes-=size;result.files--;result.removed++;
                    Directory.Delete(dir);
                }catch(IOException){}catch(System.UnauthorizedAccessException){}
            }
            return result;
        }
    }
}
