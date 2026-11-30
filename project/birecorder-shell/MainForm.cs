using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BiliRecorder.Shell;

internal sealed class MainForm : Form
{
    private readonly ShellOptions _options;
    private readonly ShellLog _log;
    private readonly GatewayProcess _gateway;
    private readonly NotifyIcon _tray;
    private readonly Label _status;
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
    private volatile bool _webViewReady;
    private volatile bool _allowExit;
    private volatile bool _needsReload;
    private volatile bool _gatewayHealthy;
    private int _uiGeneration;
    private int _lastNavigationAllowed = -1;

    public MainForm(ShellOptions options, ShellLog log, GatewayProcess gateway)
    {
        _options = options;
        _log = log;
        _gateway = gateway;
        _gateway.Restarted += QueueReconnect;
        _stateStore = new ShellStateStore(options.RuntimeDir);
        _stateStore.Load();
        Text = "BiliRecorder";
        StartPosition = FormStartPosition.Manual;
        ClientSize = new Size(1120, 740);
        MinimumSize = new Size(860, 560);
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

        _status = new Label
        {
            Dock = DockStyle.Bottom,
            Height = 28,
            TextAlign = ContentAlignment.MiddleLeft,
            Padding = new Padding(10, 0, 0, 0),
            BackColor = Color.FromArgb(13, 33, 56),
            ForeColor = Color.FromArgb(169, 192, 216),
            Text = "正在连接本地网关…"
        };
        Controls.Add(_status);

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
        Resize += (_, _) =>
        {
            if (WindowState == FormWindowState.Normal && Visible)
            {
                _lastNormalBounds = CaptureBounds();
                ScheduleStateSave();
            }
        };
        Move += (_, _) => ScheduleStateSave();
        DpiChanged += (_, _) => ScheduleStateSave();
        FormClosing += (_, e) =>
        {
            if (_allowExit) return;
            e.Cancel = true;
            HandleCloseRequested();
        };
        FormClosed += (_, _) => _log.Info("window-closed", new { gatewayAlive = _gateway.IsRunning });
        Shown += async (_, _) =>
        {
            try { await EnsureWebViewAsync(); }
            catch (Exception ex) { HandleWebViewFailure("webview-initialization-failed", ex); }
        };

        _reconnectTimer = new System.Windows.Forms.Timer { Interval = 1500 };
        _reconnectTimer.Tick += async (_, _) => await ReconnectTickAsync();
        _reconnectTimer.Start();
        _log.Info("window-created", new
        {
            dpiMode = nameof(HighDpiMode.PerMonitorV2),
            autoScaleMode = AutoScaleMode.ToString(),
            deviceDpi = DeviceDpi,
            uiUrl = _gateway.Session?.UiUrl
        });
    }

    public int UiGeneration => Volatile.Read(ref _uiGeneration);
    public Task CurrentUiLoaded => _uiLoaded.Task;
    public bool AllowExit => _allowExit;
    public ShellSettings ShellSettings => _stateStore.Settings;
    public string ShellStatePath => _stateStore.StatePath;

    public void RestoreFromTray()
    {
        Show();
        WindowState = FormWindowState.Normal;
        Activate();
        _log.Info("tray-restored", new { gatewayAlive = _gateway.IsRunning });
        _ = PostShellStateAsync();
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

    private void HandleCloseRequested()
    {
        SaveCurrentBounds();
        if (!_stateStore.Settings.CloseToTray)
        {
            RequestExit();
            return;
        }
        Hide();
        _log.Info("window-hidden", new { closeToTray = true, gatewayAlive = _gateway.IsRunning, trayVisible = _tray.Visible });
    }

    private void HandleMinimizeRequested()
    {
        if (_stateStore.Settings.MinimizeToTray)
        {
            SaveCurrentBounds();
            Hide();
            _log.Info("window-minimized-to-tray", new { gatewayAlive = _gateway.IsRunning });
        }
        else WindowState = FormWindowState.Minimized;
        _ = PostShellStateAsync();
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

    private Task PostShellStateAsync()
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) return Task.CompletedTask;
        try
        {
            var json = ShellBridgeProtocol.BuildStateJson(_stateStore.Settings, DeviceDpi, ShellVersion,
                _lastNormalBounds, Visible ? WindowState : FormWindowState.Minimized);
            _webView.CoreWebView2.PostWebMessageAsJson(json);
            return Task.CompletedTask;
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException)
        {
            _log.Warn("shell-state-post-failed", new { type = ex.GetType().Name });
        }
        return Task.CompletedTask;
    }

    public void NavigateExternalForTest() => _webView?.CoreWebView2?.Navigate("https://example.com/");
    public void NavigateMissingForTest() => _webView?.CoreWebView2?.Navigate(_gateway.Session!.UiUrl.TrimEnd('/') + "/__shell_missing__");
    public int LastNavigationAllowed => Volatile.Read(ref _lastNavigationAllowed);

    public async Task<string> GetUiDiagnosticsAsync()
    {
        if (!_webViewReady || _webView?.CoreWebView2 is null) throw new InvalidOperationException("WebView2 尚未就绪。");
        return await _webView.CoreWebView2.ExecuteScriptAsync("({title:document.title,mockPill:!!document.querySelector('.mock-pill'),connection:document.querySelector('.connection-pill')?.textContent.trim()||'',heading:document.querySelector('h1')?.textContent||'',roomCards:document.querySelectorAll('.room-card').length,shellMarker:window.__shellBootProbe?.marker||window.__BILIRECORDER_SHELL__||null,shellMessages:window.__shellMessages||[]})");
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
            _log.Info("webview-initialized", new { generation, runtimeVersion = view.CoreWebView2.Environment.BrowserVersionString });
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
            var core = (CoreWebView2)sender!;
            if (!IsSameOrigin(core.Source) || !IsSameOrigin(e.Source)) return;
            var json = e.WebMessageAsJson;
            var message = ShellBridgeProtocol.Parse(json);
            switch (message.Action)
            {
                case ShellAction.Minimize:
                    HandleMinimizeRequested();
                    break;
                case ShellAction.Close:
                    HandleCloseRequested();
                    break;
                case ShellAction.Settings:
                    SaveCurrentBounds();
                    _stateStore.UpdateSettings(message.CloseToTray, message.MinimizeToTray);
                    await PostShellStateAsync();
                    break;
                case ShellAction.Ready:
                case ShellAction.State:
                    await PostShellStateAsync();
                    break;
            }
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or COMException)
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
        _status.Text = text;
        _status.ForeColor = healthy ? Color.FromArgb(61, 220, 151) : Color.FromArgb(245, 185, 66);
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
        var dark = 1;
        DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
        var captionColor = 0x261407; // COLORREF #071426
        DwmSetWindowAttribute(Handle, 35, ref captionColor, sizeof(int));
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private static TaskCompletionSource NewCompletedSource() => new(TaskCreationOptions.RunContinuationsAsynchronously);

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
}

internal sealed class WebViewProcessException(string message) : Exception(message);
