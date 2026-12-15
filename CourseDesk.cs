using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("课序")]
[assembly: System.Reflection.AssemblyProduct("课序")]
[assembly: System.Reflection.AssemblyDescription("泛雅课程工作台")]
[assembly: System.Reflection.AssemblyVersion("1.2.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.2.0.0")]

class DeskWindow : Form {
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ReleaseCapture();
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr w,IntPtr l);
    readonly Panel caption = new Panel { Dock = DockStyle.Top, Height = 34 };
    readonly Label captionText = new Label { Dock = DockStyle.Fill, Padding = new Padding(132,0,0,0), TextAlign = ContentAlignment.MiddleCenter, AutoEllipsis = true };
    readonly FlowLayoutPanel captionActions = new FlowLayoutPanel { Dock=DockStyle.Right, Width=132, WrapContents=false, Margin=Padding.Empty };
    static readonly Icon productIcon=Icon.ExtractAssociatedIcon(typeof(DeskWindow).Assembly.Location);
    Button maximize;
    Color borderColor;
    const int CornerDiameter = 24;
    public WebView2 NavigationView { get; set; }
    protected bool AllowLowMemory=true;
    protected void UpdateMemoryTarget() {
        var view=NavigationView;
        if(view==null || view.IsDisposed)return;
        try {
            if(view.CoreWebView2==null)return;
            view.CoreWebView2.MemoryUsageTargetLevel=!AllowLowMemory || (Visible && WindowState!=FormWindowState.Minimized)
                ? CoreWebView2MemoryUsageTargetLevel.Normal : CoreWebView2MemoryUsageTargetLevel.Low;
        } catch(NotImplementedException) { } // Older WebView2 runtimes
          catch(InvalidOperationException) { } // Browser process may be restarting.
          catch(System.Runtime.InteropServices.COMException) { }
    }
    bool BrowseHistory(bool forward) {
        var view = NavigationView;
        if(view == null || view.CoreWebView2 == null) return false;
        if(forward && view.CanGoForward) view.GoForward();
        if(!forward && view.CanGoBack) view.GoBack();
        return true;
    }
    protected override bool ProcessCmdKey(ref Message msg, Keys keys) {
        if((keys == Keys.BrowserBack || keys == (Keys.Alt | Keys.Left)) && BrowseHistory(false)) return true;
        if((keys == Keys.BrowserForward || keys == (Keys.Alt | Keys.Right)) && BrowseHistory(true)) return true;
        return base.ProcessCmdKey(ref msg,keys);
    }
    protected override void OnLoad(EventArgs args) {
        var area = Owner == null ? Screen.FromControl(this).WorkingArea : Screen.FromControl(Owner).WorkingArea;
        MinimumSize = new Size(Math.Min(MinimumSize.Width,area.Width),Math.Min(MinimumSize.Height,area.Height));
        var width = Math.Min(Width,area.Width);
        var height = Math.Min(Height,area.Height);
        Bounds = new Rectangle(Math.Max(area.Left,Math.Min(Left,area.Right-width)),
            Math.Max(area.Top,Math.Min(Top,area.Bottom-height)),width,height);
        if (Owner != null) {
            var screen = Screen.FromControl(Owner);
            var inset = new Size(area.Width / 16, area.Height / 16);
            Bounds = Rectangle.Inflate(area, -inset.Width, -inset.Height);
            MaximizeOn(screen);
        }
        base.OnLoad(args);
    }
    public void AddCaption(bool dark) {
        Icon=productIcon;
        SetStyle(ControlStyles.ResizeRedraw | ControlStyles.OptimizedDoubleBuffer,true);
        Font = new Font("Microsoft YaHei UI",10F,FontStyle.Regular,GraphicsUnit.Point);
        captionText.Font = new Font("Microsoft YaHei UI",12F,FontStyle.Bold,GraphicsUnit.Point);
        caption.Height = 40;
        FormBorderStyle = FormBorderStyle.None;
        Padding = new Padding(5);
        caption.Controls.Add(captionText);
        caption.Controls.Add(captionActions);
        captionText.Text = Text;
        TextChanged += (s,e) => captionText.Text = Text;
        captionText.MouseDown += (s,e) => {
            if(e.Button != MouseButtons.Left) return;
            if(e.Clicks==2) { ToggleSize(); return; }
            ReleaseCapture(); SendMessage(Handle,0xA1,(IntPtr)2,IntPtr.Zero);
        };
        CaptionButton("\uE921","最小化",()=>WindowState=FormWindowState.Minimized);
        maximize=CaptionButton("\uE922","最大化",ToggleSize);
        var close=CaptionButton("\uE8BB","关闭",Close);
        close.FlatAppearance.MouseOverBackColor=Color.Firebrick;
        SizeChanged += (s,e) => {
            UpdateMemoryTarget();
            UpdateCorners();
            maximize.Text = WindowState==FormWindowState.Maximized?"\uE923":"\uE922";
            maximize.AccessibleName = WindowState==FormWindowState.Maximized?"还原":"最大化";
        };
        VisibleChanged += (s,e) => UpdateMemoryTarget();
        UpdateCorners();
        Controls.Add(caption);
        SetTheme(dark);
    }
    GraphicsPath WindowOutline(float inset) {
        var path = new GraphicsPath();
        var bounds = new RectangleF(inset,inset,ClientSize.Width-2*inset,ClientSize.Height-2*inset);
        if (WindowState != FormWindowState.Normal || Math.Min(ClientSize.Width,ClientSize.Height)<CornerDiameter) {
            path.AddRectangle(bounds);
        } else {
            float d = CornerDiameter-2*inset;
            path.AddArc(bounds.Left,bounds.Top,d,d,180,90);
            path.AddArc(bounds.Right-d,bounds.Top,d,d,270,90);
            path.AddArc(bounds.Right-d,bounds.Bottom-d,d,d,0,90);
            path.AddArc(bounds.Left,bounds.Bottom-d,d,d,90,90);
            path.CloseFigure();
        }
        return path;
    }
    void UpdateCorners() {
        if(WindowState != FormWindowState.Normal || Math.Min(ClientSize.Width,ClientSize.Height)<CornerDiameter) Region=null;
        else using(var outline=WindowOutline(0)) Region=new Region(outline);
    }
    protected override void OnPaint(PaintEventArgs e) {
        base.OnPaint(e);
        if(borderColor.IsEmpty || Math.Min(ClientSize.Width,ClientSize.Height)<2)return;
        using(var outline=WindowOutline(0.5f))
        using(var pen=new Pen(borderColor,1f)){
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            e.Graphics.DrawPath(pen,outline);
        }
    }
    Button CaptionButton(string text,string name,Action action) {
        var b = new Button { Text=text, AccessibleName=name, Font=new Font("Segoe MDL2 Assets",10F), Width=44, Height=caption.Height, Margin=Padding.Empty, FlatStyle=FlatStyle.Flat };
        b.FlatAppearance.BorderSize=0; b.Click += (s,e)=>action(); captionActions.Controls.Add(b); return b;
    }
    void MaximizeOn(Screen screen) {
        var area = screen.WorkingArea;
        area.Offset(-screen.Bounds.Left,-screen.Bounds.Top);
        MaximizedBounds=area;
        WindowState=FormWindowState.Maximized;
    }
    public void BringBack() {
        if(WindowState==FormWindowState.Minimized) ShowWindow(Handle,9); // SW_RESTORE
        Activate();
    }
    void ToggleSize() {
        if(WindowState==FormWindowState.Maximized) WindowState=FormWindowState.Normal;
        else MaximizeOn(Screen.FromControl(this));
    }
    public void SetTheme(bool dark) {
        borderColor=dark?Color.FromArgb(161,171,181):Color.FromArgb(187,190,191);
        BackColor=dark?Color.FromArgb(24,31,37):Color.FromArgb(240,237,229);
        ForeColor=dark?Color.FromArgb(237,240,247):Color.FromArgb(32,39,53);
        foreach(Control item in Controls) {
            if(item is WebView2) continue;
            item.BackColor=BackColor; item.ForeColor=ForeColor;
            foreach(Control child in item.Controls) { child.BackColor=BackColor; child.ForeColor=ForeColor; }
        }
        foreach(Control item in captionActions.Controls){item.BackColor=BackColor;item.ForeColor=ForeColor;}
        Invalidate();
    }
    protected override void WndProc(ref Message m) {
        if(m.Msg == 0x0319) { // WM_APPCOMMAND: browser back / forward from Windows or mouse drivers
            int command = (int)((m.LParam.ToInt64() >> 16) & 0x0fff);
            if((command == 1 || command == 2) && BrowseHistory(command == 2)) {
                m.Result = (IntPtr)1;
                return;
            }
        }
        base.WndProc(ref m);
        if(m.Msg!=0x84 || WindowState!=FormWindowState.Normal) return;
        Point p=PointToClient(Cursor.Position);
        bool l=p.X<5,r=p.X>=ClientSize.Width-5,t=p.Y<5,b=p.Y>=ClientSize.Height-5;
        if(l||r||t||b) m.Result=(IntPtr)(t?(l?13:r?14:12):b?(l?16:r?17:15):l?10:11);
    }
}

sealed class FileDragFeedback : IDisposable {
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct FileInfoNative {
        public IntPtr icon;
        public int index;
        public uint attributes;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string displayName;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=80)] public string typeName;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IconInfo {
        public int isIcon;
        public uint hotX,hotY;
        public IntPtr mask,color;
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
    static extern IntPtr SHGetFileInfo(string path,uint attributes,out FileInfoNative info,uint size,uint flags);
    [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon,out IconInfo info);
    [DllImport("user32.dll")] static extern IntPtr CreateIconIndirect(ref IconInfo info);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("user32.dll")] static extern bool DestroyCursor(IntPtr cursor);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr handle);

    readonly Control owner;
    readonly IntPtr copy,none;
    readonly IntPtr previous;
    [DllImport("user32.dll")] static extern IntPtr GetCursor();
    [DllImport("user32.dll")] static extern IntPtr SetCursor(IntPtr cursor);
    public FileDragFeedback(Control owner,string path) {
        this.owner=owner;
        previous=GetCursor();
        FileInfoNative file;
        // Select the icon for the shell file type, including its current default application.
        if(SHGetFileInfo(Path.GetFileName(path),0x80,out file,(uint)Marshal.SizeOf(typeof(FileInfoNative)),
            0x100 | 0x10)==IntPtr.Zero || file.icon==IntPtr.Zero)return; // ICON | USEFILEATTRIBUTES
        try {
            using(var icon=Icon.FromHandle(file.icon)) {
                copy=MakeCursor(icon,false);
                none=MakeCursor(icon,true);
            }
        } finally {DestroyIcon(file.icon);}
        owner.GiveFeedback+=Feedback;
    }
    static IntPtr MakeCursor(Icon file,bool barred) {
        int size=SystemInformation.IconSize.Width;
        int offset=Math.Max(8,size/2);
        using(var canvas=new Bitmap(size+offset,size+offset)) {
            using(var g=Graphics.FromImage(canvas)) {
                g.DrawIcon(file,new Rectangle(offset,offset,size,size));
                // The pointer tip stays at the drag hotspot. Keep actual copy/invalid feedback visible.
                g.ScaleTransform(size/32f,size/32f);
                g.SmoothingMode=SmoothingMode.AntiAlias;
                var arrow=new Point[]{new Point(1,1),new Point(1,18),new Point(6,14),new Point(10,21),
                    new Point(13,19),new Point(9,12),new Point(15,12)};
                g.FillPolygon(Brushes.White,arrow);
                g.DrawPolygon(Pens.Black,arrow);
                if(barred) {
                    g.FillEllipse(Brushes.Firebrick,12,0,13,13);
                    g.DrawLine(Pens.White,15,6,21,6);
                } else {
                    g.FillRectangle(Brushes.White,12,0,12,12);
                    g.DrawRectangle(Pens.Black,12,0,12,12);
                    g.DrawLine(Pens.Black,15,6,21,6);
                    g.DrawLine(Pens.Black,18,3,18,9);
                }
            }
            IntPtr icon=canvas.GetHicon();
            try {
                IconInfo info;
                if(!GetIconInfo(icon,out info))return IntPtr.Zero;
                try {
                    info.isIcon=0;info.hotX=info.hotY=1;
                    return CreateIconIndirect(ref info);
                } finally {DeleteObject(info.mask);DeleteObject(info.color);}
            } finally {DestroyIcon(icon);}
        }
    }
    void Feedback(object sender,GiveFeedbackEventArgs e) {
        var cursor=e.Effect==DragDropEffects.None?none:copy;
        if(cursor==IntPtr.Zero)return;
        e.UseDefaultCursors=false;
        SetCursor(cursor);
    }
    public void Dispose() {
        owner.GiveFeedback-=Feedback;
        var current=GetCursor();
        if(current!=IntPtr.Zero && (current==copy || current==none))SetCursor(previous);
        if(copy!=IntPtr.Zero)DestroyCursor(copy);
        if(none!=IntPtr.Zero)DestroyCursor(none);
    }
}

class CourseDesk : DeskWindow {
    [System.Runtime.InteropServices.DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr hwnd,int id,uint modifiers,uint key);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd,int id);
    readonly Timer syncClock=new Timer();
    readonly Timer reminderClock=new Timer();
    long dueAt;
    long reminderAt;
    int hotkeyId;
    string shortcut="";
    readonly NotifyIcon tray=new NotifyIcon {Text="课序"};
    readonly ContextMenuStrip trayMenu=new ContextMenuStrip();
    bool trayAlways,trayNever,closeToTray,startHidden,initiallyHidden,exiting;
    bool startupReminderAvailable;
    string startupDay;
    const string runKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    const string prefsKey=@"Software\CourseDesk";
    bool StartsWithWindows() {
        using(var key=Registry.CurrentUser.OpenSubKey(runKey))
            return key!=null && key.GetValue("CourseDesk") is string;
    }
    static string StartupCommand(){return "\""+Application.ExecutablePath+"\" --startup";}
    static bool IsOurStartup(string command){
        return String.Equals(command,StartupCommand(),StringComparison.OrdinalIgnoreCase) ||
            String.Equals(command,"\""+Application.ExecutablePath+"\"",StringComparison.OrdinalIgnoreCase);
    }
    void StoreShellPreferences(bool startup,bool always,bool never,bool closeHidden,bool hideOnStartup) {
        if(never)always=false;
        using(var key=Registry.CurrentUser.CreateSubKey(runKey)){
            if(startup)key.SetValue("CourseDesk",StartupCommand());
            else key.DeleteValue("CourseDesk",false);
        }
        using(var key=Registry.CurrentUser.CreateSubKey(prefsKey)){
            key.SetValue("TrayAlways",always?1:0);key.SetValue("TrayNever",never?1:0);key.SetValue("CloseToTray",closeHidden?1:0);
            key.SetValue("StartHidden",hideOnStartup?1:0);
        }
        trayAlways=always;trayNever=never;closeToTray=closeHidden;startHidden=hideOnStartup;UpdateTrayVisibility();
    }
    void InitLaunchDay(){
        startupDay=DateTime.Now.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
        try{
            using(var key=Registry.CurrentUser.CreateSubKey(prefsKey)){
                startupReminderAvailable=!String.Equals(key.GetValue("LastLaunchDay") as string,startupDay);
                key.SetValue("LastLaunchDay",startupDay);
            }
        }catch{startupReminderAvailable=false;}
        try{
            // Existing enabled Run entries used the old command without a flag.
            using(var key=Registry.CurrentUser.OpenSubKey(runKey,true)){
                if(key!=null&&IsOurStartup(key.GetValue("CourseDesk") as string))key.SetValue("CourseDesk",StartupCommand());
            }
        }catch{}
    }
    bool ClaimStartupReminder(){
        bool allowed=startupReminderAvailable&&startupDay==DateTime.Now.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
        startupReminderAvailable=false;return allowed;
    }
    void UpdateTrayVisibility() { tray.Visible=!trayNever && (trayAlways || !Visible || initiallyHidden); }
    void HideDesk() { Hide();UpdateTrayVisibility(); }
    void ShowDesk() {
        if(initiallyHidden){initiallyHidden=false;Opacity=1;}
        Show();BringBack();UpdateTrayVisibility();
        if(!pageReady && startupDeadline==0 && !retryQueued && startupAttempts>=MaxStartupAttempts)RetryDesk();
    }
    void ExitDesk() {
        exiting=true;
        Close();
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        if(closeToTray && !exiting && e.CloseReason==CloseReason.UserClosing){
            e.Cancel=true;HideDesk();
        }
        base.OnFormClosing(e);
    }
    void SetShortcut(string value) {
        if(value==shortcut)return;
        int next=hotkeyId==1?2:1;
        if(value!=""){
            var parts=value.Split('+');
            uint modifiers=0;
            for(int i=0;i<parts.Length-1;i++){
                switch(parts[i]){
                    case "Ctrl": modifiers|=2;break;
                    case "Alt": modifiers|=1;break;
                    case "Shift": modifiers|=4;break;
                    default:throw new Exception("无法识别快捷键。");
                }
            }
            Keys key;
            if(modifiers==0 || !Enum.TryParse(parts[parts.Length-1],out key) ||
               !((key>=Keys.A && key<=Keys.Z)||(key>=Keys.F1 && key<=Keys.F11)))
                throw new Exception("请选择字母或 F1–F11，并搭配修饰键。");
            if(!RegisterHotKey(Handle,next,modifiers|0x4000,(uint)key)){
                int error=System.Runtime.InteropServices.Marshal.GetLastWin32Error();
                if(error==1409)throw new Exception(value+" 已被注册为全局快捷键（Windows 1409）。");
                throw new Exception(value+" 注册失败（Windows "+error+"）："+new System.ComponentModel.Win32Exception(error).Message);
            }
        }
        if(hotkeyId!=0)UnregisterHotKey(Handle,hotkeyId);
        hotkeyId=value==""?0:next;shortcut=value;
    }
    void CheckDeadline() {
        syncClock.Stop();
        if(dueAt==0)return;
        long remaining=dueAt-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if(remaining>0){
            syncClock.Interval=(int)Math.Min(remaining,int.MaxValue);syncClock.Start();
        }else{
            dueAt=0;
            PostDeskMessage("{\"syncDue\":true}");
        }
    }
    void CheckReminder(){
        reminderClock.Stop();
        if(reminderAt==0)return;
        long remaining=reminderAt-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if(remaining>0){
            reminderClock.Interval=(int)Math.Min(remaining,int.MaxValue);reminderClock.Start();
        }else{
            reminderAt=0;
            PostDeskMessage("{\"reminderDue\":true}");
        }
    }
    protected override void WndProc(ref Message m) {
        if(m.Msg==0x0312 && hotkeyId!=0 && m.WParam.ToInt32()==hotkeyId){
            if(Visible && !initiallyHidden && WindowState!=FormWindowState.Minimized){HideDesk();}
            else ShowDesk();
            return;
        }
        base.WndProc(ref m);
        if(m.Msg==0x001E || (m.Msg==0x0218 && (m.WParam.ToInt32()==18 || m.WParam.ToInt32()==7))){
            if(dueAt!=0)CheckDeadline();
            if(reminderAt!=0)CheckReminder();
        }
    }
    protected override void OnFormClosed(FormClosedEventArgs e) {
        cacheClock.Dispose();
        if(cacheOptions.period=="exit")CleanCache();
        shuttingDown=true;viewGeneration++;startupTimer.Dispose();
        if(browserProcess!=null)browserProcess.Dispose();
        dueAt=0;reminderAt=0;syncClock.Dispose();reminderClock.Dispose();tray.Dispose();trayMenu.Dispose();
        if(hotkeyId!=0)UnregisterHotKey(Handle,hotkeyId);
        base.OnFormClosed(e);
    }
    const string Home = "https://desk.local/index.html";
    const string Portal = "https://i.mooc.chaoxing.com/space/index?ws=1";
    WebView2 desk;
    CoreWebView2 activeCore;
    System.Diagnostics.Process browserProcess;
    readonly Timer startupTimer=new Timer {Interval=1000};
    readonly System.Diagnostics.Stopwatch bootClock=System.Diagnostics.Stopwatch.StartNew();
    readonly TableLayoutPanel startupPanel=new TableLayoutPanel {Dock=DockStyle.Fill,ColumnCount=1,RowCount=5,Padding=new Padding(24)};
    readonly Label startupTitle=new Label {AutoSize=true,Anchor=AnchorStyles.None,TextAlign=ContentAlignment.MiddleCenter,Text="正在打开课序",Font=new Font("Microsoft YaHei UI",19F,FontStyle.Bold),Margin=new Padding(0,0,0,10)};
    readonly Label startupStatus=new Label {AutoSize=true,Anchor=AnchorStyles.None,TextAlign=ContentAlignment.MiddleCenter,Margin=new Padding(0,0,0,24)};
    readonly Button retryButton=new Button {Text="重新加载",AutoSize=true,FlatStyle=FlatStyle.Flat,Enabled=false,Visible=false,Margin=new Padding(5)};
    readonly Button quitButton=new Button {Text="退出应用",AutoSize=true,FlatStyle=FlatStyle.Flat,Margin=new Padding(5)};
    const int MaxStartupAttempts=3;
    int viewGeneration,startupAttempts;
    long startupDeadline,readySince,lastUnresponsive;
    bool pageReady,navLoaded,scriptReady,retryQueued,shuttingDown;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32000000 };
    readonly HttpClient http = new HttpClient(new HttpClientHandler {
        AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate
    });
    CoreWebView2Environment environment;
    bool darkTheme;
    readonly Dictionary<string,DeskWindow> siteWindows = new Dictionary<string,DeskWindow>();
    string agent;
    [STAThread] static void Main(string[] args) {
        if(args.Length>0 && AssignmentReader.IsCommand(args[0])){
            Environment.ExitCode=AssignmentReader.Run(args);
            return;
        }
        if(args.Length==1 && args[0]=="--remove-startup"){
            using(var key=Registry.CurrentUser.OpenSubKey(runKey,true)){
                if(key!=null && IsOurStartup(key.GetValue("CourseDesk") as string))
                    key.DeleteValue("CourseDesk",false);
            }
            return;
        }
        ServicePointManager.DefaultConnectionLimit = 128;
        DeskNotifications.SetIdentity();
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Application.EnableVisualStyles();
        bool loginStartup=args.Length==1&&args[0]=="--startup";
        bool first;
        using(var activate=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.AutoReset,
            @"Local\CourseDesk.Activate.428CC58C",out first)){
            if(!first){if(!loginStartup)activate.Set();return;}
            using(var window=new CourseDesk(loginStartup)){
                System.Threading.RegisteredWaitHandle listener=null;
                window.Load+=(s,e)=>{
                    listener=System.Threading.ThreadPool.RegisterWaitForSingleObject(activate,(state,timedOut)=>{
                        try{window.BeginInvoke((Action)window.ShowDesk);}
                        catch(InvalidOperationException){ }
                    },null,-1,false);
                };
                try{Application.Run(window);}finally{if(listener!=null)listener.Unregister(null);}
            }
        }
    }
    CourseDesk(bool loginStartup=false) {
        using(var key=Registry.CurrentUser.OpenSubKey("Software\\CourseDesk")){
            var saved=key==null?null:key.GetValue("CourseFileCache") as string;
            if(!string.IsNullOrEmpty(saved))try{
                var cfg=json.Deserialize<FileCache.Options>(saved);
                if(cfg!=null && cfg.Valid())cacheOptions=cfg;
            }catch(ArgumentException){}catch(InvalidOperationException){}
        }
        cache.Switch(cacheOptions);
        if(cacheOptions.period=="work" || cacheOptions.period=="hourly")Task.Run((Action)CleanCache);
        cacheClock.Tick+=(s,e)=>{if(cacheOptions.period=="hourly")Task.Run((Action)CleanCache);};
        cacheClock.Start();
        syncClock.Tick+=(s,e)=>CheckDeadline();
        reminderClock.Tick+=(s,e)=>CheckReminder();
        Text = "课序";
        Size = new Size(1190, 800); MinimumSize = new Size(760, 540);
        StartPosition = FormStartPosition.CenterScreen;
        AllowLowMemory=false;
        startupPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        startupPanel.RowStyles.Add(new RowStyle(SizeType.Percent,50));
        startupPanel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        startupPanel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        startupPanel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        startupPanel.RowStyles.Add(new RowStyle(SizeType.Percent,50));
        startupPanel.Controls.Add(startupTitle,0,1);startupPanel.Controls.Add(startupStatus,0,2);
        var startupActions=new FlowLayoutPanel {AutoSize=true,Anchor=AnchorStyles.None,WrapContents=false};
        startupActions.Controls.Add(retryButton);startupActions.Controls.Add(quitButton);
        startupPanel.Controls.Add(startupActions,0,3);
        try{
            using(var appearance=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                darkTheme=appearance!=null&&Equals(appearance.GetValue("AppsUseLightTheme"),0);
        }catch{}
        Controls.Add(startupPanel);AddCaption(darkTheme);StyleStartupPanel();
        startupStatus.Text="正在准备本地工作台，请稍候…";
        retryButton.Click+=(s,e)=>RetryDesk();quitButton.Click+=(s,e)=>ExitDesk();
        startupTimer.Tick+=(s,e)=>CheckStartup();
        Shown+=(s,e)=>{startupTimer.Start();StartDeskAttempt();};
        using(var key=Registry.CurrentUser.OpenSubKey(prefsKey)){
            trayAlways=key!=null && Equals(key.GetValue("TrayAlways"),1);
            trayNever=key!=null && Equals(key.GetValue("TrayNever"),1);
            closeToTray=key!=null && Equals(key.GetValue("CloseToTray"),1);
            startHidden=key!=null && Equals(key.GetValue("StartHidden"),1);
        }
        InitLaunchDay();
        initiallyHidden=loginStartup&&startHidden;
        if(initiallyHidden)Opacity=0;
        tray.Icon=Icon;tray.ContextMenuStrip=trayMenu;
        var toggle=trayMenu.Items.Add("显示课序");
        trayMenu.Opening+=(s,e)=>toggle.Text=Visible && !initiallyHidden && WindowState!=FormWindowState.Minimized?"隐藏课序":"显示课序";
        toggle.Click+=(s,e)=>{if(Visible && !initiallyHidden && WindowState!=FormWindowState.Minimized){HideDesk();}else ShowDesk();};
        trayMenu.Items.Add("退出课序",null,(s,e)=>ExitDesk());
        tray.MouseClick+=(s,e)=>{if(e.Button==MouseButtons.Left)ShowDesk();};
        tray.Visible=(trayAlways||initiallyHidden) && !trayNever;
    }
    void StyleStartupPanel(){
        startupPanel.BackColor=BackColor;startupPanel.ForeColor=ForeColor;
        foreach(Control c in startupPanel.Controls){c.BackColor=BackColor;c.ForeColor=ForeColor;}
        foreach(var button in new[]{retryButton,quitButton}){
            button.BackColor=BackColor;button.ForeColor=ForeColor;button.FlatAppearance.BorderColor=SystemColors.ControlDark;
        }
    }
    void StartupLog(string stage,Exception failure=null){
        try {
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CourseDesk");
            Directory.CreateDirectory(folder);
            var file=Path.Combine(folder,"startup.log");
            if(File.Exists(file)&&new FileInfo(file).Length>128*1024)File.Delete(file);
            File.AppendAllText(file,DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")+" "+stage+(failure==null?"":" ("+failure.GetType().Name+", 0x"+failure.HResult.ToString("X8")+")")+Environment.NewLine);
        }catch{}
    }
    bool CurrentView(int generation){return !shuttingDown && !IsDisposed && generation==viewGeneration;}
    void ShowStartup(string title,string status,bool canRetry=false){
        startupTitle.Text=title;startupStatus.Text=status;retryButton.Visible=retryButton.Enabled=canRetry;
        startupPanel.Show();startupPanel.BringToFront();
    }
    void DisposeDeskView(){
        activeCore=null;
        if(browserProcess!=null){browserProcess.Dispose();browserProcess=null;}
        if(desk!=null){
            NavigationView=null;
            Controls.Remove(desk);
            try{desk.Dispose();}catch{}
            desk=null;
        }
    }
    void RetryDesk(){
        if(shuttingDown||IsDisposed)return;
        startupAttempts=0;retryQueued=false;StartDeskAttempt();
    }
    async void RecoverDesk(string reason,bool browserLost=false){
        if(shuttingDown||IsDisposed||retryQueued)return;
        StartupLog("recover: "+reason);
        retryQueued=true;pageReady=false;navLoaded=scriptReady=false;AllowLowMemory=false;startupDeadline=0;
        int generation=++viewGeneration;
        activeCore=null;
        if(browserLost){
            foreach(var window in new List<DeskWindow>(siteWindows.Values)){
                try{if(!window.IsDisposed)window.Close();}catch{}
            }
        }
        if(startupAttempts>=MaxStartupAttempts){
            ShowStartup("工作台暂时无法加载","已尝试自动恢复。可重新加载或退出后再打开课序。",true);
            retryQueued=false;
            return;
        }
        ShowStartup("正在恢复工作台","检测到页面加载异常，正在重新连接…");
        await Task.Delay(startupAttempts<=1?1000:2500);
        if(!CurrentView(generation))return;
        retryQueued=false;StartDeskAttempt();
    }
    void CheckStartup(){
        if(shuttingDown||retryQueued)return;
        if(!pageReady&&startupDeadline!=0&&bootClock.ElapsedMilliseconds>=startupDeadline){
            RecoverDesk("startup timeout");return;
        }
        if(pageReady&&browserProcess!=null){
            try{if(browserProcess.HasExited)RecoverDesk("browser process no longer running",true);}
            catch(InvalidOperationException){RecoverDesk("browser process unavailable",true);}
            catch(System.ComponentModel.Win32Exception){}
        }
        if(pageReady&&startupAttempts>0&&bootClock.ElapsedMilliseconds-readySince>=30000)startupAttempts=0;
    }
    void PostDeskMessage(string message){
        if(activeCore==null||shuttingDown)return;
        try{activeCore.PostWebMessageAsJson(message);}
        catch(Exception ex){StartupLog("message failure",ex);RecoverDesk("browser message failure",true);}
    }
    async void StartDeskAttempt(){
        if(shuttingDown||IsDisposed)return;
        int generation=++viewGeneration;
        startupAttempts++;pageReady=false;navLoaded=scriptReady=false;AllowLowMemory=false;
        lastUnresponsive=0;
        startupDeadline=bootClock.ElapsedMilliseconds+25000;
        ShowStartup("正在打开课序",startupAttempts==1?"正在准备本地工作台，请稍候…":"正在重新加载工作台（"+startupAttempts+"/"+MaxStartupAttempts+"）…");
        try {
            DisposeDeskView();
            var view=new WebView2 {Dock=DockStyle.Fill};
            desk=view;NavigationView=view;Controls.Add(view);startupPanel.BringToFront();
            StartupLog("initializing attempt "+startupAttempts);
            var env=await CoreWebView2Environment.CreateAsync(null,BrowserProfile);
            if(!CurrentView(generation))return;
            environment=env;
            env.BrowserProcessExited+=(s,e)=>{
                if(CurrentView(generation)&&e.BrowserProcessExitKind==CoreWebView2BrowserProcessExitKind.Failed)
                    try{BeginInvoke((Action)(()=>{if(CurrentView(generation))RecoverDesk("browser exited",true);}));}catch(InvalidOperationException){}
            };
            await view.EnsureCoreWebView2Async(env);
            if(!CurrentView(generation))return;
            var core=view.CoreWebView2;activeCore=core;
            try{browserProcess=System.Diagnostics.Process.GetProcessById((int)core.BrowserProcessId);}catch(ArgumentException){}
            agent = core.Settings.UserAgent;
            UpdateMemoryTarget();
            core.SetVirtualHostNameToFolderMapping("desk.local", Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"ui"), CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (s,e) => { if(e.Uri != Home) e.Cancel = true; };
            core.NewWindowRequested += (s,e) => e.Handled = true;
            core.NavigationCompleted+=(s,e)=>{
                if(!CurrentView(generation))return;
                if(!e.IsSuccess){RecoverDesk("navigation failed: "+e.WebErrorStatus);return;}
                navLoaded=true;StartupLog("local page loaded");RevealDesk();
            };
            core.ProcessFailed+=(s,e)=>{
                var kind=e.ProcessFailedKind;
                StartupLog("webview process: "+kind);
                if(kind==CoreWebView2ProcessFailedKind.RenderProcessUnresponsive&&pageReady){
                    long now=bootClock.ElapsedMilliseconds;
                    if(lastUnresponsive==0||now-lastUnresponsive>45000){lastUnresponsive=now;return;}
                }
                if(kind==CoreWebView2ProcessFailedKind.BrowserProcessExited||kind==CoreWebView2ProcessFailedKind.RenderProcessExited||kind==CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                    try{BeginInvoke((Action)(()=>{if(CurrentView(generation))RecoverDesk(kind.ToString(),kind==CoreWebView2ProcessFailedKind.BrowserProcessExited);}));}catch(InvalidOperationException){}
            };
            core.WebMessageReceived += Message;
            StartupLog("browser initialized");
            core.Navigate(Home);
        }catch(Exception ex){
            if(!CurrentView(generation))return;
            StartupLog("initialization error",ex);RecoverDesk("initialization error");
        }
    }
    void RevealDesk(){
        if(pageReady||!navLoaded||!scriptReady||desk==null)return;
        pageReady=true;readySince=bootClock.ElapsedMilliseconds;startupDeadline=0;
        startupPanel.Hide();desk.BringToFront();desk.Invalidate();
        if(initiallyHidden){Hide();initiallyHidden=false;Opacity=1;UpdateTrayVisibility();}
        AllowLowMemory=true;UpdateMemoryTarget();StartupLog("workbench ready");
    }
    internal static string BrowserProfile {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CourseDesk","Browser"); }
    }
    internal static bool Domain(Uri u, string domain) {
        return u.Scheme == "https" && (u.Host == domain || u.Host.EndsWith("." + domain, StringComparison.OrdinalIgnoreCase));
    }
    internal static Uri School(string value) {
        var u = new Uri(value);
        if (!Domain(u,"chaoxing.com")) throw new Exception("链接不属于超星。");
        return u;
    }
    // Runs at document creation in the site window and its editor frames.
    const string HomeworkPasteScript = @"(() => {
        function isHomework(value) {
            try {
                const url = new URL(value);
                return url.protocol === 'https:' && /(^|\.)chaoxing\.com$/i.test(url.hostname)
                    && (/(?:^|\/)(?:work|homework)[^/]*(?:\/|$)/i.test(url.pathname)
                        || url.searchParams.has('workId') || url.searchParams.has('workid'));
            } catch { return false; }
        }
        function inHomework() {
            let frame = window;
            while (true) {
                try {
                    if (isHomework(frame.location.href)) return true;
                    if (frame === frame.parent) return false;
                    if (isHomework(frame.document.referrer)) return true;
                    frame = frame.parent;
                } catch { return false; }
            }
        }
        function allowNativePaste(event) {
            const field = event.composedPath().find(node => node instanceof Element);
            if (!field || !(field.isContentEditable || document.designMode === 'on'
                || field.matches('textarea:read-write, input:read-write')) || !inHomework()) return;
            event.stopImmediatePropagation();
            if (event.type === 'paste' && event.isTrusted && event.clipboardData) {
                const text = event.clipboardData.getData('text/plain');
                if (text && document.execCommand('insertText', false, text)) event.preventDefault();
            }
        }
        window.addEventListener('paste', allowNativePaste, true);
        window.addEventListener('beforeinput', event => {
            if (event.inputType === 'insertFromPaste') allowNativePaste(event);
        }, true);
        window.addEventListener('keydown', event => {
            if (((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v')
                || (event.shiftKey && event.key === 'Insert')) allowNativePaste(event);
        }, true);
    })();";
    internal static bool IsHomeworkAddress(string address) {
        Uri uri;
        return Uri.TryCreate(address, UriKind.Absolute, out uri) && Domain(uri, "chaoxing.com") &&
            System.Text.RegularExpressions.Regex.IsMatch(uri.PathAndQuery,
                @"(?:^|/)(?:homework|work)[^/?]*(?:/|\?|$)|[?&]workid=", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    }
    class BrowserValue {
        public string objectId { get; set; }
        public string value { get; set; }
    }
    class BrowserReply {
        public BrowserValue result { get; set; }
        public object exceptionDetails { get; set; }
    }
    async Task UploadClipboardFiles(CoreWebView2 core, string[] files, byte[] image, string extension) {
        var error = await CallWithFiles(core, json, files, HomeworkImagePaste.Script,
            image == null ? "" : Convert.ToBase64String(image), extension);
        if (!String.IsNullOrEmpty(error)) throw new IOException(error);
    }
    internal static async Task<string> CallWithFiles(CoreWebView2 core, JavaScriptSerializer json,
        string[] files, string script, params object[] values) {
        // A detached file input lets Chromium stream local files without buffering them in the app.
        var created = await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate", json.Serialize(new {
            expression = "Object.assign(document.createElement('input'),{type:'file',multiple:true})"
        }));
        var handle = json.Deserialize<BrowserReply>(created).result.objectId;
        try {
            if (files != null) {
                foreach (var path in files)
                    if (!File.Exists(path)) throw new IOException("请选择可读取的文件：" + Path.GetFileName(path));
                await core.CallDevToolsProtocolMethodAsync("DOM.setFileInputFiles", json.Serialize(new { objectId = handle, files }));
            }
            var reply = await core.CallDevToolsProtocolMethodAsync("Runtime.callFunctionOn", json.Serialize(new {
                objectId = handle, functionDeclaration = script, awaitPromise = true, returnByValue = true,
                arguments = Array.ConvertAll(values, value => new { value })
            }));
            var parsed = json.Deserialize<BrowserReply>(reply);
            if (parsed.exceptionDetails != null) throw new IOException("超星上传控件未正常完成。");
            return parsed.result.value;
        } finally { ReleasePasteHandle(core, json, handle); }
    }
    static async void ReleasePasteHandle(CoreWebView2 core, JavaScriptSerializer json, string handle) {
        try { await core.CallDevToolsProtocolMethodAsync("Runtime.releaseObject", json.Serialize(new { objectId = handle })); }
        catch (InvalidOperationException) { } // Window closed during upload.
        catch (COMException) { } // The page context was discarded.
    }
    async Task PasteAnswer(WebView2 view) {
        try {
            if (view.IsDisposed || view.CoreWebView2 == null || !IsHomeworkAddress(view.CoreWebView2.Source)) return;
            var data = Clipboard.GetDataObject();
            var files = data == null ? null : data.GetData(DataFormats.FileDrop, false) as string[];
            string extension = null;
            var image = files == null ? HomeworkImagePaste.Read(data, out extension) : null;
            view.Focus();
            if (image != null || files != null) {
                await UploadClipboardFiles(view.CoreWebView2, files, image, extension);
                return;
            }
            string value = Clipboard.GetText(TextDataFormat.UnicodeText);
            if (value.Length == 0) return;
            await view.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.insertText", json.Serialize(new { text = value }));
        } catch (Exception ex) {
            if (!view.IsDisposed) MessageBox.Show(view, "粘贴失败：" + ex.Message);
        }
    }
    async Task ShowSite(string address, bool login) {
        string key = login ? "login" : address;
        DeskWindow existing;
        if(siteWindows.TryGetValue(key,out existing)) {
            existing.BringBack();
            return;
        }
        var view = new WebView2 { Dock = DockStyle.Fill };
        var window = new DeskWindow { NavigationView = view, Text = login ? "登录超星泛雅" : "超星泛雅", MinimumSize = new Size(480,360), StartPosition = FormStartPosition.CenterParent };
        siteWindows.Add(key,window);
        window.FormClosed += (s,e) => siteWindows.Remove(key);
        window.Controls.Add(view);
        if(login) {
            var done = new Button { Dock = DockStyle.Bottom, Height = 46, Text = "完成官方登录后，点此返回并同步课程" };
            var remember = new CheckBox { Dock = DockStyle.Bottom, Height = 30, Checked = true, Text = "在这台电脑上记住登录（30 天）" };
            done.Click += async (s,e) => {
                done.Enabled = false;
                try {
                    if (await ReadAccount() == null) {
                        MessageBox.Show(window,"还没有读到登录账号，请完成超星登录后再返回。");
                        return;
                    }
                    if (remember.Checked) await RememberSession();
                    if (window.IsDisposed) return;
                    window.Close();
                    PostDeskMessage("{\"loginDone\":true}");
                } catch (Exception ex) {
                    if (!window.IsDisposed) MessageBox.Show(window,"保存登录状态失败：" + ex.Message);
                } finally { if (!done.IsDisposed) done.Enabled = true; }
            };
            window.Controls.Add(done);
            window.Controls.Add(remember);
        }
        var toolbar = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(6,2,0,2) };
        var back = new Button { Text = "后退", Enabled = false };
        var forward = new Button { Text = "前进", Enabled = false };
        var deskButton = new Button { Text = "返回工作台", AutoSize = true };
        back.Click += (s,e) => { if(view.CanGoBack) view.GoBack(); };
        forward.Click += (s,e) => { if(view.CanGoForward) view.GoForward(); };
        deskButton.Click += (s,e) => { window.WindowState = FormWindowState.Minimized; Activate(); };
        toolbar.Controls.AddRange(new Control[] { back, forward, deskButton });
        var paste = new Button { Text = "粘贴文字或文件", AutoSize = true, TabStop = false, Visible = false };
        toolbar.Controls.Add(paste);
        paste.Click += async (s,e) => await PasteAnswer(view);
        foreach(Button item in toolbar.Controls) {
            item.FlatStyle=FlatStyle.Flat; item.FlatAppearance.BorderSize=0; item.AutoSize=true;
        }
        window.Controls.Add(toolbar);
        window.AddCaption(darkTheme);
        window.Show(this);
        await view.EnsureCoreWebView2Async(environment);
        view.CoreWebView2.Settings.IsWebMessageEnabled = true;
        view.CoreWebView2.WebMessageReceived += HomeworkSubmission;
        view.CoreWebView2.FrameCreated += (s,e) => e.Frame.WebMessageReceived += HomeworkSubmission;
        await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(HomeworkSubmissionScript);
        await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(HomeworkPasteScript);
        if (window.IsDisposed) return;
        bool homework = false;
        view.CoreWebView2.SourceChanged += (s,e) => {
            homework = IsHomeworkAddress(view.CoreWebView2.Source);
            paste.Visible = homework;
        };
        view.KeyDown += (s,e) => {
            if (!homework || (e.KeyData != (Keys.Control | Keys.V) && e.KeyData != (Keys.Shift | Keys.Insert)
                && e.KeyData != (Keys.Control | Keys.Shift | Keys.V))) return;
            e.Handled = true;
            view.BeginInvoke((Action)(async () => {
                if (homework && !view.IsDisposed && view.ContainsFocus) await PasteAnswer(view);
            }));
        };
        view.CoreWebView2.HistoryChanged += (s,e) => { back.Enabled = view.CanGoBack; forward.Enabled = view.CanGoForward; };
        view.CoreWebView2.DocumentTitleChanged += (s,e) => {
            if(!login && !string.IsNullOrWhiteSpace(view.CoreWebView2.DocumentTitle))
                window.Text = view.CoreWebView2.DocumentTitle + " · 课序";
        };
        view.CoreWebView2.NewWindowRequested += (s,e) => {
            e.Handled = true;
            Uri u;
            if(Uri.TryCreate(e.Uri,UriKind.Absolute,out u) && u.Scheme=="https") view.CoreWebView2.Navigate(u.AbsoluteUri);
        };
        view.CoreWebView2.Navigate(address);
    }
    // Site windows never use the workbench RPC handler. Accept only this one notification.
    void HomeworkSubmission(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        Uri source;
        if (!Uri.TryCreate(e.Source, UriKind.Absolute, out source) || !Domain(source, "chaoxing.com")
            || e.WebMessageAsJson != "\"homeworkSubmitted\"") return;
        StartupLog("homework submitted, requesting manual sync");
        PostDeskMessage("{\"homeworkSubmitted\":true}");
    }

    // Read the reply in the page before it navigates away. WebView2 can lose access
    // to the response stream by the time GetContentAsync completes.
    const string HomeworkSubmissionScript = @"(() => {
        const school = url => url.protocol === 'https:' && /(^|\.)chaoxing\.com$/i.test(url.hostname);
        if (!school(location)) return;
        const notify = window.chrome.webview.postMessage.bind(window.chrome.webview);
        function submission(method, value) {
            try {
                if (String(method).toUpperCase() !== 'POST') return false;
                const url = new URL(value, document.baseURI);
                return school(url) && /\/work\/addStudentWorkNewWeb$/i.test(url.pathname)
                    && ![...url.searchParams.keys()].some(key => key.toLowerCase() === 'pyflag');
            } catch { return false; }
        }
        function check(reply) {
            try {
                const data = typeof reply === 'string' ? JSON.parse(reply) : reply;
                if ([true, 1, '1', 'true'].includes(data?.status)) notify('homeworkSubmitted');
            } catch { /* Login redirects and error pages may return HTML. */ }
        }
        function completed() {
            if (this.readyState !== 4) return;
            this.removeEventListener('readystatechange', completed, true);
            if (this.status === 200) check(this.response);
        }
        const open = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function(method, url) {
            const result = open.apply(this, arguments);
            this.removeEventListener('readystatechange', completed, true);
            if (submission(method, url)) this.addEventListener('readystatechange', completed, true);
            return result;
        };
        const fetch = window.fetch;
        window.fetch = function(input, options) {
            const result = fetch.apply(this, arguments);
            if (submission(options?.method ?? input?.method, input?.url ?? input)) {
                result.then(response => {
                    if (response.status === 200) return response.clone().text().then(check);
                }).catch(() => {});
            }
            return result;
        };
    })();";
    static readonly string[] accountSites = { "https://mooc1.chaoxing.com/", "https://mooc1-api.chaoxing.com/", Portal };
    static readonly HashSet<string> loginCookieNames = new HashSet<string>(StringComparer.Ordinal) { "_uid", "UID", "uf", "_d", "vc3", "fid" };
    async Task RememberSession() {
        var manager = desk.CoreWebView2.CookieManager;
        var expiry = DateTime.UtcNow.AddDays(30);
        foreach (var site in new [] { accountSites[0], accountSites[1], Portal, "https://passport2.chaoxing.com/" }) {
            foreach (var cookie in await manager.GetCookiesAsync(site)) {
                if (!cookie.IsSession || !loginCookieNames.Contains(cookie.Name) || string.IsNullOrEmpty(cookie.Value)) continue;
                cookie.Expires = expiry;
                manager.AddOrUpdateCookie(cookie);
            }
        }
    }
    async Task<string> ReadAccount() {
        return await ReadAccount(desk.CoreWebView2);
    }
    internal static async Task<string> ReadAccount(CoreWebView2 core) {
        foreach (var site in accountSites)
            foreach (var c in await core.CookieManager.GetCookiesAsync(site))
                if ((c.Name == "_uid" || c.Name == "UID") && !string.IsNullOrWhiteSpace(c.Value)) return c.Value;
        return null;
    }
    async Task<string> ResumeAccount() {
        var account = await ReadAccount();
        if (account != null) return account;
        // Visiting the official portal lets it renew a session from its own saved login.
        using (var portal = new WebView2 { Visible = false }) {
            Controls.Add(portal);
            await portal.EnsureCoreWebView2Async(environment);
            var core = portal.CoreWebView2;
            core.Settings.IsWebMessageEnabled = false;
            core.NewWindowRequested += (s,e) => e.Handled = true;
            var loaded = new TaskCompletionSource<bool>();
            core.NavigationCompleted += (s,e) => loaded.TrySetResult(e.IsSuccess);
            core.Navigate(Portal);
            if (await Task.WhenAny(loaded.Task, Task.Delay(12000)) != loaded.Task || !await loaded.Task)
                throw new Exception("暂时无法连接超星，请稍后重试。");
            await Task.Yield();
            return await ReadAccount();
        }
    }
    async Task<HttpResponseMessage> Get(Uri url, bool file) {
        for(int hop=0; hop<10; hop++) {
            bool cdn = Domain(url,"cldisk.com") || Domain(url,"chaoxingcdn.com");
            if(!Domain(url,"chaoxing.com") && !(file && cdn)) throw new Exception("请在课程原页打开此外部链接。");
            if(url.Host.StartsWith("passport") || url.AbsolutePath.IndexOf("antispider",StringComparison.OrdinalIgnoreCase)>=0)
                throw new Exception("请到超星官方页面完成登录或验证，再重试。");
            using(var request = new HttpRequestMessage(HttpMethod.Get,url)) {
                var values = new List<string>();
                foreach(var c in await desk.CoreWebView2.CookieManager.GetCookiesAsync(url.AbsoluteUri)) values.Add(c.Name+"="+c.Value);
                if(values.Count>0) request.Headers.TryAddWithoutValidation("Cookie",string.Join("; ",values));
                request.Headers.TryAddWithoutValidation("User-Agent",agent);
                request.Headers.Referrer = new Uri(file && cdn ? "https://pan-yz.chaoxing.com/" : "https://mooc1.chaoxing.com/");
                var response = await http.SendAsync(request,HttpCompletionOption.ResponseHeadersRead);
                if((int)response.StatusCode>=300 && (int)response.StatusCode<400 && response.Headers.Location!=null) {
                    url = new Uri(url,response.Headers.Location); response.Dispose(); continue;
                }
                if(!response.IsSuccessStatusCode) { var code = (int)response.StatusCode; response.Dispose(); throw new Exception("超星返回 HTTP "+code+"，请稍后重试。"); }
                return response;
            }
        }
        throw new Exception("超星页面跳转次数过多，请稍后重试。");
    }
    async Task FetchFile(Uri url,string path) {
        using(var response = await Get(url,true)) {
            var type = response.Content.Headers.ContentType;
            if(response.StatusCode == HttpStatusCode.Accepted || (type!=null && (type.MediaType.Contains("html") || type.MediaType.Contains("json")) && response.Content.Headers.ContentDisposition==null))
                throw new Exception("超星未返回可下载的文件，请在课程原页检查下载权限或完成验证。");
            using(var output = new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,81920,true))
                await response.Content.CopyToAsync(output);
        }
    }
    async Task<string> Download(Uri url,string name) {
        foreach(char invalid in Path.GetInvalidFileNameChars()) name = name.Replace(invalid,'_');
        using(var dialog = new SaveFileDialog { FileName = name, Title = "保存课程资料", OverwritePrompt = true }) {
            if(dialog.ShowDialog(this)!=DialogResult.OK) return "已取消下载";
            string temp = Path.Combine(Path.GetDirectoryName(dialog.FileName),Path.GetRandomFileName());
            try {
                await FetchFile(url,temp);
                if(File.Exists(dialog.FileName)) File.Replace(temp,dialog.FileName,null);
                else File.Move(temp,dialog.FileName);
                return "已保存到 "+dialog.FileName;
            } finally { if(File.Exists(temp)) File.Delete(temp); }
        }
    }
    static readonly string previewRoot = Path.Combine(Path.GetTempPath(),"CourseDesk-Open");
    readonly FileCache cache=new FileCache(previewRoot);
    readonly Timer cacheClock=new Timer {Interval=60*60*1000};
    volatile FileCache.Options cacheOptions=new FileCache.Options();
    readonly Dictionary<string,Task<string>> preparedFiles=new Dictionary<string,Task<string>>();
    bool draggingFile;
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    static readonly HashSet<string> visualTypes = new HashSet<string>("pdf png jpg jpeg gif webp bmp avif ico".Split(' '));
    static readonly HashSet<string> textTypes = new HashSet<string>("txt md csv tsv log json xml yaml yml ini srt".Split(' '));
    static readonly HashSet<string> documentTypes = new HashSet<string>(
        ("doc docx docm dotx ppt pptx pptm pps ppsx xls xlsx xlsm xlsb rtf odt ods odp wps et dps "+
         "epub mobi djvu xps tex ipynb zip rar 7z tar gz bz2 xz tgz "+
         "mp3 wav flac m4a aac wma ogg opus mp4 mkv mov avi webm mpg mpeg wmv m4v "+
         "tif tiff heic heif psd ai eps dwg dxf stl obj step stp blend key numbers pages").Split(' '));
    [System.Runtime.InteropServices.DllImport("kernel32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    static extern bool WritePrivateProfileString(string section,string key,string value,string file);
    [System.Runtime.InteropServices.DllImport("shlwapi.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode,ExactSpelling=true)]
    static extern bool AssocIsDangerous(string association);

    void CleanCache(){
        try{cache.Read(cacheOptions,true,false);}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential,CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    struct OpenAsInfo {public string file,association;public int flags;}
    [System.Runtime.InteropServices.DllImport("shell32.dll",ExactSpelling=true)]
    static extern int SHOpenWithDialog(IntPtr owner,ref OpenAsInfo info);
    static bool OpenDefault(Form owner,string path) {
        try {
            using(System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(path){UseShellExecute=true,Verb="open"})) {}
            return true;
        } catch(System.ComponentModel.Win32Exception ex) {
            if(ex.NativeErrorCode!=1155)throw;
            var info=new OpenAsInfo {file=path,flags=4}; // OAIF_EXEC runs the selected viewer.
            int result=SHOpenWithDialog(owner.Handle,ref info);
            if(result==unchecked((int)0x800704C7))return false;
            System.Runtime.InteropServices.Marshal.ThrowExceptionForHR(result);
            return true;
        }
    }
    async Task PreviewFile(string path,bool asText) {
        var window = new DeskWindow { Text=Path.GetFileName(path), KeyPreview=true };
        string dir=Path.GetDirectoryName(path);
        cache.Pin(dir);
        window.Disposed+=(s,e)=>cache.Release(dir);
        try {
            var external = new Button {Text="用默认应用打开", Dock=DockStyle.Top, AutoSize=true};
            external.Click+=(s,e)=>{
                try { if(OpenDefault(window,path)){cache.External(dir);window.Close();} }
                catch(Exception ex){MessageBox.Show(window,ex.Message);}
            };
            WebView2 view=null;
            if(asText) {
                var content=await Task.Run(()=> {
                    try { return File.ReadAllText(path,new System.Text.UTF8Encoding(false,true)); }
                    catch(System.Text.DecoderFallbackException){return File.ReadAllText(path,System.Text.Encoding.GetEncoding(54936));}
                });
                window.Controls.Add(new TextBox {Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,
                    Dock=DockStyle.Fill,Text=content.Replace("\r\n","\n").Replace("\n","\r\n")});
            } else {
                view=new WebView2 {Dock=DockStyle.Fill};
                window.Controls.Add(view);
            }
            window.Controls.Add(external);
            window.AddCaption(darkTheme);
            window.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape)window.Close();};
            window.Show(this);
            if(view!=null) {
                await view.EnsureCoreWebView2Async(environment);
                if(window.IsDisposed)return;
                var core=view.CoreWebView2;
                core.Settings.IsWebMessageEnabled=false;
                core.Settings.IsScriptEnabled=false;
                core.NewWindowRequested+=(s,e)=>e.Handled=true;
                string host="preview-"+Path.GetFileName(Path.GetDirectoryName(path))+".invalid";
                core.SetVirtualHostNameToFolderMapping(host,Path.GetDirectoryName(path),CoreWebView2HostResourceAccessKind.Deny);
                var address=new Uri("https://"+host+"/"+Uri.EscapeDataString(Path.GetFileName(path)));
                core.NavigationStarting+=(s,e)=>e.Cancel=new Uri(e.Uri)!=address;
                core.NavigationCompleted+=(s,e)=>{
                    if(!e.IsSuccess && !window.IsDisposed)external.Text="预览失败，改用默认应用打开";
                };
                core.Navigate(address.AbsoluteUri);
            }
        } catch { if(window.IsDisposed)return;window.Dispose();throw; }
    }
    static string ResourceName(string name,string hint) {
        foreach(char invalid in Path.GetInvalidFileNameChars())name=name.Replace(invalid,'_');
        name=name.Trim().TrimEnd('.');
        string ext=Path.GetExtension(name).TrimStart('.');
        if(ext.Length==0 && System.Text.RegularExpressions.Regex.IsMatch(hint,@"^[a-zA-Z0-9]{1,16}$"))ext=hint.ToLowerInvariant();
        string stem=Path.GetFileNameWithoutExtension(name);
        if(stem.Length>80)stem=stem.Substring(0,80);
        if(stem.Length==0)stem="课程资料";
        if(System.Text.RegularExpressions.Regex.IsMatch(stem,@"^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\s*\.|\s*$)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))stem="_"+stem;
        return ext.Length==0?stem:stem+"."+ext;
    }
    async Task<string> PrepareResource(Uri url,string name,string key) {
        var dir=cache.Start(key);
        var path=Path.Combine(dir,name);
        var temp=Path.Combine(dir,string.Equals(name,".partial",StringComparison.OrdinalIgnoreCase)?".partial-file":".partial");
        try {
            await FetchFile(url,temp);
            if(!WritePrivateProfileString("ZoneTransfer","ZoneId","3",temp+":Zone.Identifier"))
                throw new IOException("无法标记临时文件的网络来源，请用「下载」保存文件。");
            File.Move(temp,path);
            return path;
        } catch {
            try {File.Delete(temp);Directory.Delete(dir);} catch(IOException) {} catch(UnauthorizedAccessException) {}
            throw;
        }finally{cache.Release(dir);}
    }
    async Task<string> PreparedFile(Uri url,string name,string account) {
        string key=account+"\n"+url.AbsoluteUri+"\n"+name;
        Task<string> pending;
        if(preparedFiles.TryGetValue(key,out pending)) {
            if(!pending.IsCompleted || (pending.Status==TaskStatus.RanToCompletion && File.Exists(pending.Result) &&
                Directory.GetLastWriteTimeUtc(Path.GetDirectoryName(pending.Result))>DateTime.UtcNow.AddDays(-cacheOptions.days)))return await pending;
            preparedFiles.Remove(key);
        }
        if(cacheOptions.history){
            var existing=cache.Find(key,name,cacheOptions.days);
            if(existing!=null){preparedFiles[key]=Task.FromResult(existing);return existing;}
        }
        var file=PrepareResource(url,name,key);
        preparedFiles.Add(key,file);
        try {return await file;}
        catch {Task<string> current;if(preparedFiles.TryGetValue(key,out current) && current==file)preparedFiles.Remove(key);throw;}
    }
    async Task<string> OpenResource(Uri url,string name,string hint,string account,string action) {
        name=ResourceName(name,hint);
        string ext=Path.GetExtension(name).TrimStart('.').ToLowerInvariant();
        if(action=="openResource" && !textTypes.Contains(ext) && !visualTypes.Contains(ext) && !documentTypes.Contains(ext) &&
            (!System.Text.RegularExpressions.Regex.IsMatch(ext,@"^[a-z0-9]{1,16}$") || AssocIsDangerous("."+ext)))
            throw new Exception("此文件类型需要手动打开。请用「下载」保存文件。");
        if(String.IsNullOrEmpty(account) || await ReadAccount()!=account)throw new Exception("请先登录同步这些资料的账号。");
        var path=await PreparedFile(url,name,account);
        var dir=Path.GetDirectoryName(path);
        cache.Pin(dir);
        try {
            if(shuttingDown || IsDisposed || await ReadAccount()!=account)throw new Exception("账号已切换，请重新选择文件。");
            if(action=="prepareDrag")return null;
            if(action=="dragResource") {
                if((GetAsyncKeyState(1)&0x8000)==0 || (GetAsyncKeyState(27)&0x8000)!=0)return null;
                if(draggingFile)return null;
                draggingFile=true;
                try {
                    var data=DragFileData(path);
                    await Task.Yield(); // Leave the WebView2 callback before starting the OLE message loop.
                    if(shuttingDown || IsDisposed || (GetAsyncKeyState(1)&0x8000)==0)return null;
                    using(var feedback=new FileDragFeedback(this,path))
                        if(DoDragDrop(data,DragDropEffects.Copy)!=DragDropEffects.None)cache.External(dir);
                } finally {draggingFile=false;}
                return null;
            }
            bool asText=textTypes.Contains(ext) && new FileInfo(path).Length<=1024*1024;
            if(asText || visualTypes.Contains(ext)) {
                await PreviewFile(path,asText);
                return null;
            }
            if(OpenDefault(this,path)){cache.External(dir);return "已打开 "+name;}
            return null;
        }finally{cache.Release(dir);}
    }
    static DataObject DragFileData(string path) {
        var data=new DataObject();
        data.SetFileDropList(new System.Collections.Specialized.StringCollection {path});
        return data;
    }
    async void Message(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
        if(e.Source!=Home || !ReferenceEquals(sender,activeCore) || shuttingDown) return;
        string id = null, result = null, error = null;
        try {
            var msg = json.Deserialize<Dictionary<string,string>>(e.WebMessageAsJson);
            id = msg["id"];
            switch(msg["action"]) {
                case "cacheSettings": case "clearCache":
                    var usage=await Task.Run(()=>cache.Read(cacheOptions,msg["action"]=="clearCache",msg["action"]=="clearCache"));
                    result=json.Serialize(new {options=cacheOptions,usage,defaultFolder=cache.DefaultRoot,currentFolder=cache.CurrentRoot});break;
                case "pickCacheFolder":
                    await Task.Yield();
                    using(var dialog=new FolderBrowserDialog {Description="选择存放缓存的位置，课序将使用其中的 CourseDesk-Open 文件夹。",
                        SelectedPath=Path.GetDirectoryName(msg["current"]),ShowNewFolderButton=true}){
                        if(dialog.ShowDialog(this)==DialogResult.OK)
                            result=FileCache.FileDirectory(dialog.SelectedPath);
                    }
                    break;
                case "saveCacheSettings":
                    var cfg=json.Deserialize<FileCache.Options>(msg["value"]);
                    if(cfg==null || !cfg.Valid())throw new Exception("请检查文件缓存设置。");
                    var target=string.IsNullOrWhiteSpace(cfg.folder)?cache.DefaultRoot:cfg.folder;
                    bool changed=!string.Equals(target,cache.CurrentRoot,StringComparison.OrdinalIgnoreCase);
                    var previous=new List<string>(cacheOptions.previous??new string[0]);
                    if(changed){
                        cache.ValidateFolder(target);
                        if(!previous.Contains(cache.CurrentRoot))previous.Add(cache.CurrentRoot);
                    }
                    cfg.folder=target;cfg.previous=previous.ToArray();
                    using(var key=Registry.CurrentUser.CreateSubKey("Software\\CourseDesk"))
                        key.SetValue("CourseFileCache",json.Serialize(cfg));
                    cacheOptions=cfg;
                    if(changed){cache.Switch(cfg);preparedFiles.Clear();}
                    result="ok";break;
                case "deskReady": scriptReady=true;RevealDesk();result="ok";break;
                case "shellPrefs": result=json.Serialize(new {startup=StartsWithWindows(),trayAlways,trayNever,closeToTray,startHidden});break;
                case "claimStartupReminder": result=ClaimStartupReminder()?"yes":"no";break;
                case "exitApp": BeginInvoke((Action)ExitDesk);result="ok";break;
                case "saveShellPrefs": StoreShellPreferences(msg["startup"]=="true",msg["always"]=="true",msg.ContainsKey("never") && msg["never"]=="true",msg["closeHidden"]=="true",msg.ContainsKey("startHidden")&&msg["startHidden"]=="true"); result="ok";break;
                case "hotkey": SetShortcut(msg["value"]);result=shortcut;break;
                case "scheduleSync": dueAt=long.Parse(msg["value"]);CheckDeadline();break;
                case "scheduleReminder": reminderAt=long.Parse(msg["value"]);CheckReminder();result="ok";break;
                case "notifyReminder": DeskNotifications.Show(msg["title"],msg["body"]);result="ok";break;
                case "theme":
                    darkTheme=msg["value"]=="dark"; SetTheme(darkTheme);StyleStartupPanel();
                    foreach(var window in siteWindows.Values) window.SetTheme(darkTheme);
                    break;
                case "login": await ShowSite(Portal,true); break;
                case "open": await ShowSite(School(msg["url"]).AbsoluteUri,false); break;
                case "get": using(var response = await Get(School(msg["url"]),false)) result = await response.Content.ReadAsStringAsync(); break;
                case "download": result = await Download(School(msg["url"]),msg["name"]); break;
                case "openResource": case "prepareDrag": case "dragResource":
                    result = await OpenResource(School(msg["url"]),msg["name"],msg["type"],msg["account"],msg["action"]); break;
                case "account": result = await ReadAccount(); break;
                case "resumeAccount": result = await ResumeAccount(); break;
            }
        } catch(Exception ex) { error = ex.Message; }
        if(!IsDisposed && ReferenceEquals(sender,activeCore))PostDeskMessage(json.Serialize(new {id,result,error}));
    }
}
