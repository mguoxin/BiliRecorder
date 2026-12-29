using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BiliRecorder.Shell;

internal sealed class MainForm : Form
{
    private const int WmNcHitTest = 0x0084;
    private const int WmGetMinMaxInfo = 0x0024;
    private const int WmNcLButtonDown = 0x00A1;
    private const int WmNcLButtonDblClk = 0x00A3;
    private const int WmWindowPosChanged = 0x0047;
    private const int WmSize = 0x0005;
    private const int WmSettingChange = 0x001A;
    private const int WmDpiChanged = 0x02E0;
    private const int WmDisplayChange = 0x007E;
    private const int HtCaption = 2;
    private const int SwMaximize = 3;
    private const int SwRestore = 9;
    private const int GwlStyle = -16;
    private const int GclStyle = -26;
    private const long WsCaption = 0x00C00000L;
    private const int WsThickFrame = 0x00040000;
    private const long CsDropShadow = 0x00020000L;
    private const int DwmwaCornerPreference = 33;
    private const int DwmwaDarkMode = 20;
    private const int DwmwcpDoNotRound = 1;
    private const int DwmwcpRound = 2;
    private const int MinLogicalWidth = 860;
    private const int MinLogicalHeight = 560;
    private const int TitlebarLogicalHeight = 44;
    private const int ResizeBorderLogical = 6;
    private const uint MonitorDefaultToNearest = 2;

    private readonly ShellOptions _options;
    private readonly ShellLog _log;
    private readonly GatewayProcess _gateway;
    private readonly NotifyIcon _tray;
    private readonly Icon _appIcon;
    private readonly System.Windows.Forms.Timer _reconnectTimer;
    private readonly SemaphoreSlim _webViewLock = new(1, 1);
    private readonly ShellStateStore _stateStore;
    private readonly System.Windows.Forms.Timer _stateSaveTimer;
    private static readonly string ShellVersion = typeof(MainForm).Assembly.GetName().Version!.ToString();
    private ShellWindowBounds? _lastNormalBounds;
    private WebView2? _webView;
    private TaskCompletionSource<bool>? _pendingInit;
    private TaskCompletionSource _uiLoaded = NewCompletedSource();
    private string? _lastPostedStateJson;
    private volatile bool _webViewReady;
    private volatile bool _allowExit;
    private volatile bool _needsReload;
    private volatile bool _gatewayHealthy;
    private volatile bool _pendingTrayRestore;
    private int _trayNotificationCount;
    private int _uiGeneration;
    private int _lastNavigationAllowed = -1;
    private int _statePostQueued;

    public MainForm(ShellOptions options, ShellLog log, GatewayProcess gateway)
    {
        _options = options;
        _log = log;
        _gateway = gateway;
        _gateway.Restarted += QueueReconnect;
        _stateStore = new ShellStateStore(options.RuntimeDir);
        _stateStore.Load();

        // The native Windows caption is removed here, not covered up by CSS. The single
        // set of window buttons lives in the WebView titlebar and delegates every action
        // to this form through the validated shell WebMessage bridge.
        FormBorderStyle = FormBorderStyle.None;
        MaximizeBox = true;
        MinimizeBox = true;
        Text = "BiliRecorder";
        if (Environment.GetEnvironmentVariable("BILIRECORDER_BACKGROUND") == "1")
        {
            // Headless integration/soak runs: keep the supervised shell alive without stealing focus.
            ShowInTaskbar = false;
            WindowState = FormWindowState.Minimized;
            Opacity = 0;
        }
        StartPosition = FormStartPosition.Manual;
        ClientSize = new Size(1120, 740);
        MinimumSize = new Size(MinLogicalWidth, MinLogicalHeight);
        if (ShellBridgeProtocol.RestoreBounds(_stateStore.LoadedBounds, MinimumSize) is { } restored)
            Bounds = new Rectangle(restored.Left, restored.Top, restored.Width, restored.Height);
        else Bounds = new Rectangle(SystemInformation.VirtualScreen.Left + (SystemInformation.VirtualScreen.Width - Width) / 2,
            SystemInformation.VirtualScreen.Top + (SystemInformation.VirtualScreen.Height - Height) / 2, Width, Height);
        _lastNormalBounds = CaptureBounds();
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96F, 96F);
        _appIcon = LoadAppIcon();
        Icon = _appIcon;
        BackColor = Color.FromArgb(7, 20, 38);
        Padding = Padding.Empty;

        _tray = new NotifyIcon
        {
            Text = "BiliRecorder（服务仍在运行）",
            Icon = _appIcon,
            Visible = true
        };
        var menu = new ContextMenuStrip();
        menu.Items.Add("显示窗口", null, (_, _) => RestoreFromTray());
        menu.Items.Add("重新连接", null, async (_, _) => await ReconnectAsync());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出并停止服务", null, (_, _) => RequestExit());
        _tray.ContextMenuStrip = menu;
        _tray.DoubleClick += (_, _) => RestoreFromTray();

        _stateSaveTimer = new System.Windows.Forms.Timer { Interval = 400 };
        _stateSaveTimer.Tick += (_, _) =>
        {
            _stateSaveTimer.Stop();
            SaveCurrentBounds();
        };
        Resize += (_, _) => HandleNativeGeometryChanged();
        Move += (_, _) => ScheduleStateSave();
        DpiChanged += (_, _) =>
        {
            ScheduleStateSave();
            UpdateDwmWindowAttributes();
            QueueShellStatePost();
        };
        VisibleChanged += (_, _) => QueueShellStatePost();
        FormClosing += (_, e) =>
        {
            if (_allowExit) return;
            if (e.CloseReason is CloseReason.WindowsShutDown or CloseReason.TaskManagerClosing)
            {
                SaveCurrentBounds();
                _allowExit = true;
                _log.Info("application-exit-system", new { closeReason = e.CloseReason.ToString(), gatewayAlive = _gateway.IsRunning });
                return;
            }
            e.Cancel = true;
            HandleCloseRequested();
        };
        FormClosed += (_, _) => _log.Info("window-closed", new { gatewayAlive = _gateway.IsRunning });
        Shown += async (_, _) =>
        {
            if (_pendingTrayRestore) RestoreFromTray();
            UpdateDwmWindowAttributes();
            QueueShellStatePost();
            try { await EnsureWebViewAsync(); }
            catch (Exception ex) { HandleWebViewFailure("webview-initialization-failed", ex); }
        };
        Activated += (_, _) => QueueShellStatePost();

        _reconnectTimer = new System.Windows.Forms.Timer { Interval = 1500 };
        _reconnectTimer.Tick += async (_, _) => await ReconnectTickAsync();
        _reconnectTimer.Start();
        _log.Info("window-created", new
        {
            frameless = true,
            borderStyle = FormBorderStyle.ToString(),
            dpiMode = nameof(HighDpiMode.PerMonitorV2),
            autoScaleMode = AutoScaleMode.ToString(),
            deviceDpi = DeviceDpi,
            uiUrl = _gateway.Session?.UiUrl
        });
    }

    // Keep the native resizable frame style (WS_THICKFRAME) while omitting WS_CAPTION. Windows
    // Aero Snap and Win+Arrow only treat a window as snappable when it is resizable; with
    // FormBorderStyle.None alone snap-drag simply moved the window to (x,0) without maximizing
    // or tiling. No native caption or system buttons are created, so the WebView titlebar remains
    // the single visible set of window controls. The standard non-client border also gives
    // snapped half-screen windows the correct on-screen client bounds.
    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style |= WsThickFrame;
            return cp;
        }
    }

    public int UiGeneration => Volatile.Read(ref _uiGeneration);
    public Task CurrentUiLoaded => _uiLoaded.Task;
    public bool AllowExit => _allowExit;
    public int TrayNotificationCount => Volatile.Read(ref _trayNotificationCount);
    public ShellSettings ShellSettings => _stateStore.Settings;
    public string ShellStatePath => _stateStore.StatePath;

    public void RequestRestoreFromTray()
    {
        if (!IsHandleCreated || IsDisposed)
        {
            _pendingTrayRestore = true;
            return;
        }
        if (InvokeRequired)
        {
            try { BeginInvoke(new Action(RequestRestoreFromTray)); }
            catch (Exception ex) when (ex is InvalidOperationException or ObjectDisposedException)
            {
                _log.Warn("tray-restore-queue-skipped", new { message = ex.Message });
            }
            return;
        }
        RestoreFromTray();
    }

    public void RestoreFromTray()
    {
        _pendingTrayRestore = false;
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        if (WindowState == FormWindowState.Normal && _lastNormalBounds is not null)
            ApplyNormalBounds(_lastNormalBounds);
        Activate();
        _log.Info("tray-restored", new { gatewayAlive = _gateway.IsRunning });
        PostShellStateAsync(force: true);
    }

    public void CloseWindowForTest() => Close();

    public void RequestExit()
    {
        SaveCurrentBounds();
        _log.Info("application-exit-requested", new { gatewayAlive = _gateway.IsRunning });
        _allowExit = true;
        Close();
    }

    public async Task SendShellMessageForTestAsync(string json)
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) throw new InvalidOperationException("WebView2 尚未就绪。");
        var literal = JsonSerializer.Serialize(json);
        await _webView.CoreWebView2.ExecuteScriptAsync($"(()=>{{try{{window.chrome.webview.postMessage(JSON.parse({literal}));}}catch{{window.chrome.webview.postMessage({literal});}}}})()");
    }

    public void ApplyShellSettingsForTest(bool closeToTray, bool minimizeToTray)
    {
        _stateStore.UpdateSettings(closeToTray, minimizeToTray);
    }

    public void MaximizeExternalForTest()
    {
        if (IsHandleCreated) ShowWindow(Handle, SwMaximize);
    }

    public void RestoreExternalForTest()
    {
        if (IsHandleCreated) ShowWindow(Handle, SwRestore);
    }

    public string GetWindowDiagnosticsForTest()
    {
        var style = IsHandleCreated ? GetWindowLongPtr(Handle, GwlStyle).ToInt64() : 0;
        var screen = IsHandleCreated ? Screen.FromHandle(Handle) : Screen.PrimaryScreen!;
        return JsonSerializer.Serialize(new
        {
            formBorderStyle = FormBorderStyle.ToString(),
            hasNativeCaption = (style & WsCaption) != 0,
            style = $"0x{style:X}",
            windowState = WindowState.ToString().ToLowerInvariant(),
            visible = Visible,
            deviceDpi = DeviceDpi,
            bounds = new { left = Left, top = Top, width = Width, height = Height },
            workingArea = new { left = screen.WorkingArea.Left, top = screen.WorkingArea.Top, width = screen.WorkingArea.Width, height = screen.WorkingArea.Height },
            monitorBounds = new { left = screen.Bounds.Left, top = screen.Bounds.Top, width = screen.Bounds.Width, height = screen.Bounds.Height }
        });
    }

    private void HandleCloseRequested()
    {
        if (!Visible) return;
        SaveCurrentBounds();
        if (!_stateStore.Settings.CloseToTray)
        {
            RequestExit();
            return;
        }
        Hide();
        _log.Info("window-hidden", new { closeToTray = true, gatewayAlive = _gateway.IsRunning, trayVisible = _tray.Visible });
    }

    private void ShowTrayNotification(string? title, string? body)
    {
        if (string.IsNullOrWhiteSpace(title)) return;
        _tray.BalloonTipTitle = title;
        _tray.BalloonTipText = string.IsNullOrWhiteSpace(body) ? title : body;
        _tray.BalloonTipIcon = ToolTipIcon.Info;
        _tray.ShowBalloonTip(5000);
        Interlocked.Increment(ref _trayNotificationCount);
        _log.Info("tray-notification-shown", new { titleLength = title.Length, bodyLength = body?.Length ?? 0 });
    }

    private void HandleMinimizeRequested()
    {
        if (_allowExit || !Visible) return;
        if (_stateStore.Settings.MinimizeToTray)
        {
            SaveCurrentBounds();
            Hide();
            _log.Info("window-minimized-to-tray", new { gatewayAlive = _gateway.IsRunning });
        }
        else WindowState = FormWindowState.Minimized;
        QueueShellStatePost();
    }

    private void HandleMaximizeRequested()
    {
        if (_allowExit) return;
        if (!Visible) return;
        if (WindowState == FormWindowState.Minimized)
        {
            RestoreToNormal();
            return;
        }
        if (WindowState == FormWindowState.Maximized) RestoreToNormal();
        else MaximizeToWorkArea();
    }

    private void RestoreWindowRequested()
    {
        if (_allowExit || !Visible) return;
        if (WindowState == FormWindowState.Minimized)
        {
            RestoreFromTray();
            return;
        }
        RestoreToNormal();
    }

    private void MaximizeToWorkArea()
    {
        if (WindowState == FormWindowState.Normal) _lastNormalBounds = CaptureBounds();
        WindowState = FormWindowState.Maximized;
        _log.Info("window-maximize-toggled", new { state = WindowState.ToString(), gatewayAlive = _gateway.IsRunning });
        QueueShellStatePost();
    }

    private void RestoreToNormal()
    {
        if (WindowState == FormWindowState.Normal)
        {
            if (_lastNormalBounds is not null) ApplyNormalBounds(_lastNormalBounds);
            return;
        }
        WindowState = FormWindowState.Normal;
        if (_lastNormalBounds is not null) ApplyNormalBounds(_lastNormalBounds);
        _log.Info("window-maximize-toggled", new { state = WindowState.ToString(), gatewayAlive = _gateway.IsRunning });
        QueueShellStatePost();
    }

    private void ApplyNormalBounds(ShellWindowBounds saved)
    {
        var minimum = new Size(
            (int)Math.Round(MinLogicalWidth * DeviceDpi / 96.0),
            (int)Math.Round(MinLogicalHeight * DeviceDpi / 96.0));
        var restored = ShellBridgeProtocol.RestoreBounds(saved, minimum);
        if (restored is not null)
            Bounds = new Rectangle(restored.Left, restored.Top, restored.Width, restored.Height);
    }

    private void HandleNativeGeometryChanged()
    {
        if (_allowExit || IsDisposed) return;
        if (WindowState == FormWindowState.Normal && Visible)
        {
            _lastNormalBounds = CaptureBounds();
            ScheduleStateSave();
        }
        UpdateDwmWindowAttributes();
        QueueShellStatePost();
    }

    private ShellWindowBounds CaptureBounds() => new(Bounds.Left, Bounds.Top, Bounds.Width, Bounds.Height);

    private void SaveCurrentBounds()
    {
        if (WindowState == FormWindowState.Normal && Width > 0 && Height > 0)
            _lastNormalBounds = CaptureBounds();
        _stateStore.SaveBounds(_lastNormalBounds);
    }

    private void ScheduleStateSave()
    {
        _stateSaveTimer.Stop();
        _stateSaveTimer.Start();
    }

    private void QueueShellStatePost()
    {
        if (!IsHandleCreated || IsDisposed || Disposing) return;
        if (Interlocked.Exchange(ref _statePostQueued, 1) != 0) return;
        try
        {
            BeginInvoke(new Action(async () =>
            {
                Interlocked.Exchange(ref _statePostQueued, 0);
                await PostShellStateAsync();
            }));
        }
        catch (Exception ex) when (ex is InvalidOperationException or ObjectDisposedException)
        {
            Interlocked.Exchange(ref _statePostQueued, 0);
        }
    }

    private Task PostShellStateAsync(bool force = false)
    {
        if (_allowExit || !_webViewReady || _webView?.CoreWebView2 is null) return Task.CompletedTask;
        try
        {
            var visible = Visible;
            var state = visible ? WindowState : FormWindowState.Minimized;
            var json = ShellBridgeProtocol.BuildStateJson(_stateStore.Settings, DeviceDpi, ShellVersion,
                _lastNormalBounds, state, visible);
            if (!force && string.Equals(json, _lastPostedStateJson, StringComparison.Ordinal)) return Task.CompletedTask;
            _lastPostedStateJson = json;
            _webView.CoreWebView2.PostWebMessageAsJson(json);
            return Task.CompletedTask;
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException or ObjectDisposedException)
        {
            _log.Warn("shell-state-post-failed", new { type = ex.GetType().Name });
        }
        return Task.CompletedTask;
    }

    private void BeginNativeWindowMove()
    {
        if (_allowExit || !IsHandleCreated || !Visible || WindowState == FormWindowState.Minimized) return;
        if (!GetCursorPos(out var point)) return;
        ReleaseCapture();
        SendMessage(Handle, WmNcLButtonDown, (IntPtr)HtCaption, MakeLParam(point.X, point.Y));
    }

    private void BeginNativeWindowResize(NativeResizeEdge edge)
    {
        if (_allowExit || !IsHandleCreated || !Visible) return;
        if (WindowState == FormWindowState.Maximized) RestoreToNormal();
        if (WindowState != FormWindowState.Normal) return;
        if (!ShellBridgeProtocol.TryGetResizeHitTest(edge, out var hitTest)) return;
        if (!GetCursorPos(out var point)) return;
        ReleaseCapture();
        SendMessage(Handle, WmNcLButtonDown, (IntPtr)hitTest, MakeLParam(point.X, point.Y));
    }

    private static IntPtr MakeLParam(int x, int y) => (IntPtr)(((y & 0xFFFF) << 16) | (x & 0xFFFF));

    private void ToggleWindowFromNativeDoubleClick()
    {
        if (_allowExit || WindowState == FormWindowState.Minimized) return;
        HandleMaximizeRequested();
    }

    public void NavigateExternalForTest() => _webView?.CoreWebView2?.Navigate("https://example.com/");
    public void NavigateMissingForTest() => _webView?.CoreWebView2?.Navigate(_gateway.Session!.UiUrl.TrimEnd('/') + "/__shell_missing__");
    public int LastNavigationAllowed => Volatile.Read(ref _lastNavigationAllowed);

    public async Task<string> GetUiDiagnosticsAsync()
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) throw new InvalidOperationException("WebView2 尚未就绪。");
        return await _webView.CoreWebView2.ExecuteScriptAsync("({title:document.title,mockPill:!!document.querySelector('.mock-pill'),connection:document.querySelector('.connection-pill')?.textContent.trim()||'',heading:document.querySelector('h1')?.textContent||'',roomCards:document.querySelectorAll('.room-card').length,shellMarker:window.__shellBootProbe?.marker||window.__BILIRECORDER_SHELL__||null,shellMessages:window.__shellMessages||[],windowControls:document.querySelectorAll('.window-controls button').length,titlebarHeight:Math.round(document.querySelector('.titlebar')?.getBoundingClientRect().height||0),titlebarBrand:document.querySelector('.titlebar__brand')?.textContent.trim()||document.querySelector('.brand__text strong')?.textContent.trim()||'',bodyOverflowX:document.documentElement.scrollWidth>window.innerWidth})");
    }

    public async Task<string> ExecuteShellScriptForTestAsync(string script)
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) throw new InvalidOperationException("WebView2 尚未就绪。");
        return await _webView.CoreWebView2.ExecuteScriptAsync(script);
    }

    public void SetWindowBoundsForTest(int left, int top, int width, int height) =>
        Bounds = new Rectangle(left, top, width, height);

    public async Task CrashWebViewForTestAsync()
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) throw new InvalidOperationException("WebView2 尚未就绪。");
        // Browser.crash terminates the browser before its CDP response can return. Initiate the fault
        // synchronously, observe completion asynchronously, and let the caller wait for UI recovery.
        var crashTask = _webView.CoreWebView2.CallDevToolsProtocolMethodAsync("Browser.crash", "{}");
        _ = ObserveCrashAsync(crashTask);
        await Task.CompletedTask;
    }

    private async Task ObserveCrashAsync(Task task)
    {
        try { await task; }
        catch (Exception ex) { _log.Warn("webview-crash-command-completed-with-error", new { message = ex.Message, gatewayAlive = _gateway.IsRunning }); }
    }

    private void QueueReconnect()
    {
        if (IsDisposed || Disposing || !IsHandleCreated) return;
        try
        {
            // GatewayProcess raises Restarted from its monitor thread. WebView2 controls
            // must only be created, disposed, or navigated on the WinForms UI thread.
            BeginInvoke(new Func<Task>(ReconnectAsync));
        }
        catch (Exception ex) when (ex is InvalidOperationException or ObjectDisposedException)
        {
            _log.Warn("gateway-reconnect-queue-skipped", new { message = ex.Message });
        }
    }

    public async Task ReconnectAsync()
    {
        _needsReload = true;
        try
        {
            if (!await _gateway.HealthAsync())
            {
                SetStatus("网关暂不可达，正在自动重连…", false);
                return;
            }
            await EnsureWebViewAsync();
            NavigateToUi();
        }
        catch (Exception ex) { HandleWebViewFailure("reconnect-failed", ex); }
    }

    private async Task EnsureWebViewAsync()
    {
        await _webViewLock.WaitAsync();
        try
        {
            if (_webViewReady && _webView?.CoreWebView2 is not null) return;
            if (_options.InjectWebViewInitFailure) throw new InvalidOperationException("SELFTEST：注入 WebView2 初始化失败。");
            _webView?.Dispose();
            _webView = null;
            _webViewReady = false;
            _lastPostedStateJson = null;
            var generation = Interlocked.Increment(ref _uiGeneration);
            _uiLoaded = NewCompletedSource();
            var init = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            _pendingInit = init;
            var view = new WebView2
            {
                Dock = DockStyle.Fill,
                CreationProperties = new CoreWebView2CreationProperties
                {
                    UserDataFolder = Path.Combine(_options.RuntimeDir, "webview2-data"),
                    BrowserExecutableFolder = null
                }
            };
            _webView = view;
            view.CoreWebView2InitializationCompleted += async (_, e) =>
            {
                if (e.IsSuccess)
                {
                    try
                    {
                        await AttachWebViewEventsAsync(view);
                        init.TrySetResult(true);
                    }
                    catch (Exception ex)
                    {
                        _webViewReady = false;
                        init.TrySetException(ex);
                    }
                }
                else
                {
                    _webViewReady = false;
                    init.TrySetException(e.InitializationException ?? new InvalidOperationException("WebView2 初始化失败。"));
                }
            };
            Controls.Add(view);
            view.BringToFront();
            SetStatus("正在初始化 WebView2…", true);
            await view.EnsureCoreWebView2Async().WaitAsync(TimeSpan.FromSeconds(30));
            await init.Task;
            _webViewReady = true;
            _log.Info("webview-initialized", new { generation, runtimeVersion = view.CoreWebView2.Environment.BrowserVersionString, frameless = true });
            NavigateToUi();
        }
        finally { _pendingInit = null; _webViewLock.Release(); }
    }

    private async Task AttachWebViewEventsAsync(WebView2 view)
    {
        var core = view.CoreWebView2;
        // Installed before the first page document, independently of gateway credentials.
        await core.AddScriptToExecuteOnDocumentCreatedAsync(ShellBridgeProtocol.BuildInjectionScript(DeviceDpi, ShellVersion));
        core.WebMessageReceived += OnShellWebMessageReceived;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        if (_gateway.Session?.Credentials is { } credentials)
        {
            var cookie = core.CookieManager.CreateCookie(
                "brec_ws", credentials.Token, _gateway.Session.Origin.Host, "/");
            cookie.IsHttpOnly = true;
            cookie.SameSite = CoreWebView2CookieSameSiteKind.Strict;
            cookie.Expires = DateTime.UtcNow.AddHours(8);
            core.CookieManager.AddOrUpdateCookie(cookie);
            // Installed before any document script, so the first Vue/API request is authenticated.
            await core.AddScriptToExecuteOnDocumentCreatedAsync(BuildAuthScript(credentials.Token, credentials.Csrf));
            _log.Info("webview-auth-installed", new { generation = UiGeneration, credentialSource = "acl-control-file" });
        }
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            _log.Info("new-window-blocked", new { uri = e.Uri });
        };
        core.NavigationStarting += (_, e) =>
        {
            var allowed = IsSameOrigin(e.Uri);
            Volatile.Write(ref _lastNavigationAllowed, allowed ? 1 : 0);
            e.Cancel = !allowed;
            _log.Info("navigation-starting", new { uri = RedactUri(e.Uri), allowed, generation = UiGeneration });
        };
        core.NavigationCompleted += (_, e) =>
        {
            var loaded = e.IsSuccess && e.HttpStatusCode == 200;
            _needsReload = !loaded;
            if (loaded)
            {
                _uiLoaded.TrySetResult();
                SetStatus($"已连接本地服务 · PID {_gateway.GatewayPid} · {_gateway.Session!.Origin.Host}:{_gateway.Session.Origin.Port}", true);
                _lastPostedStateJson = null;
                PostShellStateAsync(force: true);
            }
            else SetStatus("页面加载失败，正在等待自动重连…", false);
            _log.Info("navigation-completed", new { uri = RedactUri(core.Source), isSuccess = e.IsSuccess, status = e.HttpStatusCode, webErrorStatus = e.WebErrorStatus.ToString(), generation = UiGeneration });
        };
        core.ProcessFailed += (_, e) =>
        {
            _webViewReady = false;
            _needsReload = true;
            _log.Error("webview-process-failed", new WebViewProcessException(e.ProcessFailedKind.ToString()), new { generation = UiGeneration, gatewayAlive = _gateway.IsRunning });
            SetStatus("界面进程异常，正在恢复；录制服务不受影响…", false);
            BeginInvoke(new Func<Task>(async () =>
            {
                await Task.Delay(1200);
                try { await EnsureWebViewAsync(); }
                catch (Exception ex) { HandleWebViewFailure("webview-recovery-failed", ex); }
            }));
        };
    }

    private async void OnShellWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            if (_allowExit || IsDisposed || Disposing) return;
            var core = (CoreWebView2)sender!;
            if (!IsSameOrigin(core.Source) || !IsSameOrigin(e.Source)) return;
            var json = e.WebMessageAsJson;
            var message = ShellBridgeProtocol.Parse(json);
            switch (message.Action)
            {
                case ShellAction.Minimize:
                    HandleMinimizeRequested();
                    break;
                case ShellAction.Maximize:
                case ShellAction.ToggleMaximize:
                    HandleMaximizeRequested();
                    break;
                case ShellAction.Restore:
                    RestoreWindowRequested();
                    break;
                case ShellAction.Close:
                    HandleCloseRequested();
                    break;
                case ShellAction.Drag:
                    BeginNativeWindowMove();
                    break;
                case ShellAction.Resize when message.Edge is { } edge:
                    BeginNativeWindowResize(edge);
                    break;
                case ShellAction.GetWindowState:
                    await PostShellStateAsync(force: true);
                    break;
                case ShellAction.Settings:
                    SaveCurrentBounds();
                    _stateStore.UpdateSettings(message.CloseToTray, message.MinimizeToTray);
                    await PostShellStateAsync(force: true);
                    break;
                case ShellAction.Ready:
                case ShellAction.State:
                    await PostShellStateAsync(force: true);
                    break;
                case ShellAction.Notify:
                    ShowTrayNotification(message.Title, message.Body);
                    break;
            }
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or COMException or ObjectDisposedException or ExternalException)
        {
            // Never log page payloads: they may contain future sensitive fields.
            _log.Warn("shell-web-message-ignored", new { type = ex.GetType().Name });
        }
    }

    private static string BuildAuthScript(string token, string csrf)
    {
        var tokenLiteral = JsonSerializer.Serialize(token);
        var csrfLiteral = JsonSerializer.Serialize(csrf);
        return $$"""
            (() => {
              if (window.__birecorderFetchInstalled) return;
              window.__birecorderFetchInstalled = true;
              const original = window.fetch.bind(window);
              window.fetch = (input, init = {}) => {
                const request = input instanceof Request ? input.url : String(input);
                const url = new URL(request, location.href);
                const needsAuth = url.origin === location.origin &&
                  (url.pathname.startsWith('/api/') || url.pathname === '/graphql' || url.pathname === '/graphql/');
                if (!needsAuth) return original(input, init);
                const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
                headers.set('X-BRec-Token', {{tokenLiteral}});
                if (!['GET', 'HEAD', 'OPTIONS'].includes((init.method || 'GET').toUpperCase())) {
                  headers.set('X-BRec-CSRF', {{csrfLiteral}});
                }
                return original(input, { ...init, headers });
              };
            })();
            """;
    }

    private void NavigateToUi()
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) return;
        _uiLoaded = NewCompletedSource();
        Interlocked.Increment(ref _uiGeneration);
        _needsReload = false;
        _lastPostedStateJson = null;
        _webView.CoreWebView2.Navigate(_gateway.Session!.UiUrl);
    }

    private async Task ReconnectTickAsync()
    {
        if (_allowExit) return;
        try
        {
            if (!await _gateway.HealthAsync())
            {
                _gatewayHealthy = false;
                SetStatus(_gateway.IsRunning ? "本地网关暂不可达，正在自动重连…" : "本地网关已停止", false);
                return;
            }
            if (!_gatewayHealthy) _log.Info("gateway-health-restored", new { gatewayPid = _gateway.GatewayPid });
            _gatewayHealthy = true;
            if (!_webViewReady) await EnsureWebViewAsync();
            else if (_needsReload) NavigateToUi();
        }
        catch (Exception ex) { HandleWebViewFailure("reconnect-tick-failed", ex); }
    }

    private void HandleWebViewFailure(string state, Exception exception)
    {
        // No gateway Kill/Exit call exists on this path. The tray and reconnect timer remain alive.
        _log.Error(state, exception, new { gatewayAlive = _gateway.IsRunning, backendPid = _gateway.Session?.BackendPid });
        SetStatus("界面不可用；本地服务继续运行。可从托盘重试或退出。", false);
    }

    private bool IsSameOrigin(string uri) => Uri.TryCreate(uri, UriKind.Absolute, out var target) &&
        target.Scheme.Equals(_gateway.Session!.Origin.Scheme, StringComparison.OrdinalIgnoreCase) &&
        target.Host.Equals(_gateway.Session.Origin.Host, StringComparison.OrdinalIgnoreCase) &&
        target.Port == _gateway.Session.Origin.Port;

    private static string RedactUri(string uri) => Uri.TryCreate(uri, UriKind.Absolute, out var parsed)
        ? parsed.GetLeftPart(UriPartial.Path)
        : "(invalid-or-relative)";

    private void SetStatus(string text, bool healthy)
    {
        if (IsDisposed || Disposing) return;
        _tray.Text = text.Length <= 63 ? text : "BiliRecorder（本地服务继续运行）";
    }

    private static Icon LoadAppIcon()
    {
        using var stream = typeof(MainForm).Assembly.GetManifestResourceStream("BiliRecorder.Shell.app.ico")
            ?? throw new InvalidOperationException("BiliRecorder 应用图标资源缺失。");
        return new Icon(stream);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        UpdateDwmWindowAttributes();
        try
        {
            var current = GetClassLongPtr(Handle, GclStyle).ToInt64();
            if ((current & CsDropShadow) == 0) SetClassLongPtr(Handle, GclStyle, (IntPtr)(current | CsDropShadow));
        }
        catch (Exception ex) { _log.Warn("window-shadow-style-failed", new { message = ex.Message }); }
    }

    private void UpdateDwmWindowAttributes()
    {
        if (!IsHandleCreated || IsDisposed) return;
        try
        {
            var dark = 1;
            DwmSetWindowAttribute(Handle, DwmwaDarkMode, ref dark, sizeof(int));
            var corner = WindowState == FormWindowState.Maximized ? DwmwcpDoNotRound : DwmwcpRound;
            DwmSetWindowAttribute(Handle, DwmwaCornerPreference, ref corner, sizeof(int));
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException)
        {
            _log.Warn("dwm-attribute-unavailable", new { message = ex.Message });
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WmGetMinMaxInfo && m.LParam != IntPtr.Zero)
        {
            base.WndProc(ref m);
            ApplyWorkAreaMaximizeBounds(m.LParam);
            m.Result = IntPtr.Zero;
            return;
        }
        if (m.Msg == WmNcHitTest && m.LParam != IntPtr.Zero)
        {
            if (TryHitTestNonClient(m.LParam, out var hit))
            {
                m.Result = (IntPtr)hit;
                return;
            }
        }
        if (m.Msg == WmNcLButtonDblClk && (int)m.WParam == HtCaption)
        {
            ToggleWindowFromNativeDoubleClick();
            m.Result = IntPtr.Zero;
            return;
        }
        if (m.Msg == WmWindowPosChanged || m.Msg == WmSize)
        {
            base.WndProc(ref m);
            return;
        }
        if (m.Msg == WmSettingChange || m.Msg == WmDpiChanged || m.Msg == WmDisplayChange)
        {
            base.WndProc(ref m);
            UpdateDwmWindowAttributes();
            QueueShellStatePost();
            return;
        }
        base.WndProc(ref m);
    }

    private void ApplyWorkAreaMaximizeBounds(IntPtr minMaxInfoPtr)
    {
        var info = Marshal.PtrToStructure<MinMaxInfo>(minMaxInfoPtr);
        var monitor = MonitorFromWindow(Handle, MonitorDefaultToNearest);
        var monitorInfo = new MonitorInfo { cbSize = (uint)Marshal.SizeOf<MonitorInfo>() };
        if (monitor != IntPtr.Zero && GetMonitorInfo(monitor, ref monitorInfo))
        {
            var work = monitorInfo.rcWork;
            var screen = monitorInfo.rcMonitor;
            info.ptMaxPosition.X = work.Left - screen.Left;
            info.ptMaxPosition.Y = work.Top - screen.Top;
            info.ptMaxSize.X = work.Right - work.Left;
            info.ptMaxSize.Y = work.Bottom - work.Top;
        }
        var dpi = GetDpiForWindow(Handle);
        if (dpi == 0) dpi = (uint)DeviceDpi;
        if (dpi == 0) dpi = 96;
        info.ptMinTrackSize.X = (int)Math.Round(MinLogicalWidth * dpi / 96.0);
        info.ptMinTrackSize.Y = (int)Math.Round(MinLogicalHeight * dpi / 96.0);
        Marshal.StructureToPtr(info, minMaxInfoPtr, false);
    }

    private bool TryHitTestNonClient(IntPtr lParam, out int hit)
    {
        hit = 1; // HTCLIENT
        if (WindowState == FormWindowState.Maximized) return false;
        var value = lParam.ToInt64();
        var screenX = (int)(short)(value & 0xFFFF);
        var screenY = (int)(short)((value >> 16) & 0xFFFF);
        var point = PointToClient(new Point(screenX, screenY));
        var border = (int)Math.Round(ResizeBorderLogical * DeviceDpi / 96.0);
        var titlebar = (int)Math.Round(TitlebarLogicalHeight * DeviceDpi / 96.0);
        var left = point.X < border;
        var right = point.X >= ClientSize.Width - border;
        var top = point.Y < border;
        var bottom = point.Y >= ClientSize.Height - border;
        if (top && bottom) top = bottom = false;
        if (left && right) left = right = false;
        hit = (top, bottom, left, right) switch
        {
            (true, _, true, _) => 13,
            (true, _, _, true) => 14,
            (_, true, true, _) => 16,
            (_, true, _, true) => 17,
            (true, _, _, _) => 12,
            (_, true, _, _) => 15,
            (_, _, true, _) => 10,
            (_, _, _, true) => 11,
            _ => point.Y < titlebar ? HtCaption : 1
        };
        return true;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _reconnectTimer.Stop();
            _reconnectTimer.Dispose();
            SaveCurrentBounds();
            _stateSaveTimer.Stop();
            _stateSaveTimer.Dispose();
            _tray.Visible = false;
            _tray.Dispose();
            _appIcon.Dispose();
            _webView?.Dispose();
            _webViewLock.Dispose();
        }
        base.Dispose(disposing);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PointStruct { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct RectStruct { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MinMaxInfo
    {
        public PointStruct ptReserved;
        public PointStruct ptMaxSize;
        public PointStruct ptMaxPosition;
        public PointStruct ptMinTrackSize;
        public PointStruct ptMaxTrackSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public uint cbSize;
        public RectStruct rcMonitor;
        public RectStruct rcWork;
        public uint dwFlags;
    }

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MonitorInfo lpmi);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out PointStruct lpPoint);

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")]
    private static extern IntPtr GetClassLongPtr(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetClassLongPtrW")]
    private static extern IntPtr SetClassLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private static TaskCompletionSource NewCompletedSource() => new(TaskCreationOptions.RunContinuationsAsynchronously);
}

internal sealed class WebViewProcessException(string message) : Exception(message);