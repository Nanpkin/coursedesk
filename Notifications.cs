using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using Microsoft.Win32;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;

static class DeskNotifications {
    public const string AppId="CourseDesk.AssignmentReminders";
    const string Protocol="coursedesk-reminder";
    static readonly Guid ToastActivator=new Guid("44A56640-58EE-41DC-A3E9-BFB914440AFF");
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
    static extern int SetCurrentProcessExplicitAppUserModelID(string id);
    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PropertyValue value);
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
    static extern void SHChangeNotify(int eventId,uint flags,string item,IntPtr unused);
    [StructLayout(LayoutKind.Sequential,Pack=4)]
    struct PropertyKey { public Guid Format; public uint Id; }
    [StructLayout(LayoutKind.Explicit,Size=24)]
    struct PropertyValue {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Value;
    }
    [ComImport,Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface PropertyStore {
        void GetCount(out uint count);
        void GetAt(uint index,out PropertyKey key);
        void GetValue(ref PropertyKey key,out PropertyValue value);
        void SetValue(ref PropertyKey key,ref PropertyValue value);
        void Commit();
    }
    static bool ready;
    public static void SetIdentity(){SetCurrentProcessExplicitAppUserModelID(AppId);}
    static void RegisterAppIdentity(){
        // Recent Windows builds also look up the unpackaged app in its per-user
        // AppUserModelId registry entry; a shortcut alone can result in 0x80070490.
        using(var app=Registry.CurrentUser.CreateSubKey(@"Software\Classes\AppUserModelId\"+AppId)){
            app.SetValue("DisplayName","课序");
            app.SetValue("CustomActivator",ToastActivator.ToString("B").ToUpperInvariant());
        }
    }
    static void RegisterProtocol(){
        using(var protocol=Registry.CurrentUser.CreateSubKey(@"Software\Classes\"+Protocol)){
            protocol.SetValue("","URL:课序作业提醒");
            protocol.SetValue("URL Protocol","");
            using(var command=protocol.CreateSubKey(@"shell\open\command"))
                command.SetValue("","\""+System.Windows.Forms.Application.ExecutablePath+"\" --open-reminders");
        }
    }
    static void EnsureShortcut(){
        if(ready)return;
        var programs=Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        var path=Path.Combine(programs,"课序.lnk");
        if(!File.Exists(path)){
            // A portable copy also needs an application-owned Start menu entry for Windows notifications.
            var shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            object shortcut=null;
            try {
                dynamic ws=shell;
                shortcut=ws.CreateShortcut(path);
                dynamic link=shortcut;
                link.TargetPath=System.Windows.Forms.Application.ExecutablePath;
                link.WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory;
                link.Description="打开课序课程工作台";
                link.Save();
            } finally {
                if(shortcut!=null)Marshal.FinalReleaseComObject(shortcut);
                Marshal.FinalReleaseComObject(shell);
            }
        }
        var item=Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046")));
        try {
            var file=(IPersistFile)item;
            file.Load(path,2);
            var key=new PropertyKey{Format=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),Id=5};
            var store=(PropertyStore)item;
            PropertyValue current;
            store.GetValue(ref key,out current);
            bool matches=false;
            try {matches=current.Type==31 && Marshal.PtrToStringUni(current.Value)==AppId;}
            finally {PropVariantClear(ref current);}
            bool changed=!matches;
            if(!matches){
                var value=new PropertyValue{Type=31,Value=Marshal.StringToCoTaskMemUni(AppId)};
                try {store.SetValue(ref key,ref value);}
                finally {PropVariantClear(ref value);}
            }
            // Protocol-only toast activation, with a stable shortcut identity for Action Center history.
            key.Id=26;
            store.GetValue(ref key,out current);
            try {matches=current.Type==72 && current.Value!=IntPtr.Zero && (Guid)Marshal.PtrToStructure(current.Value,typeof(Guid))==ToastActivator;}
            finally {PropVariantClear(ref current);}
            if(!matches){
                changed=true;
                var value=new PropertyValue{Type=72,Value=Marshal.AllocCoTaskMem(16)};
                Marshal.StructureToPtr(ToastActivator,value.Value,false);
                try {store.SetValue(ref key,ref value);}
                finally {PropVariantClear(ref value);}
            }
            if(changed){store.Commit();file.Save(path,true);SHChangeNotify(0x2000,5,path,IntPtr.Zero);}
        } finally {Marshal.FinalReleaseComObject(item);}
        RegisterProtocol();RegisterAppIdentity();ready=true;
    }
    internal static ToastNotification CreateToast(string title,string body){
        var xml=new XmlDocument();
        xml.LoadXml("<toast activationType=\"protocol\" launch=\"coursedesk-reminder:open\"><visual><binding template=\"ToastGeneric\"><text/><text hint-maxLines=\"4\"/></binding></visual></toast>");
        var lines=xml.GetElementsByTagName("text");
        lines[0].AppendChild(xml.CreateTextNode(title));
        lines[1].AppendChild(xml.CreateTextNode(body));
        var toast=new ToastNotification(xml);
        toast.ExpirationTime=DateTimeOffset.Now.AddHours(24);
        return toast;
    }
    public static void Show(string title,string body){
        try {EnsureShortcut();}
        catch(Exception ex){throw new InvalidOperationException("注册课序的 Windows 通知身份失败："+ex.Message,ex);}
        SendRegisteredToast(title,body);
    }
    internal static void SendRegisteredToast(string title,string body){
        ToastNotifier notifier;
        try {notifier=ToastNotificationManager.CreateToastNotifier(AppId);}
        catch(Exception ex){ready=false;throw new InvalidOperationException("连接 Windows 通知服务失败："+ex.Message,ex);}
        NotificationSetting? setting=null;
        try {setting=notifier.Setting;}
        catch(Exception ex){
            // Windows may not expose Settings until the app's first toast has
            // actually been sent. Let the normal Show API enforce OS policy.
            if(ex.HResult!=unchecked((int)0x80070490)){
                ready=false;throw new InvalidOperationException("读取 Windows 通知状态失败："+ex.Message,ex);
            }
        }
        if(setting.HasValue && setting.Value!=NotificationSetting.Enabled)
            throw new InvalidOperationException("Windows 已关闭课序通知，请在系统设置 → 通知中允许课序发送通知。");
        try {notifier.Show(CreateToast(title,body));}
        catch(Exception ex){ready=false;throw new InvalidOperationException("Windows 未能发送通知："+ex.Message,ex);}
    }
}
