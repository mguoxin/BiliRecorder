using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length < 3) throw new ArgumentException("usage: WebView2Prototype <log-dir> <runtime-dir> <gateway-script>");
        Application.EnableVisualStyles();
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.SetCompatibleTextRenderingDefault(false);
        RunAsync(args).GetAwaiter().GetResult();
        return _exitCode;
    }

    private static int _exitCode;
    private static readonly List<object> Events = new();
    private static readonly object EventLock = new();

    private static async Task RunAsync(string[] args)
    {
        var logDir = Path.GetFullPath(args[0]);
        var runtimeDir = Path.GetFullPath(args[1]);
        var gatewayScript = Path.GetFullPath(args[2]);
        Directory.CreateDirectory(logDir);
        Directory.CreateDirectory(runtimeDir);
        var sessionPath = Path.Combine(runtimeDir, "gateway-session.json");
        if (File.Exists(sessionPath)) File.Delete(sessionPath);
        var gatewayLog = Path.Combine(logDir, "22-webview2-gateway.log");
        var gatewayLogLock = new object();
        void AppendGatewayLog(string line) { lock (gatewayLogLock) File.AppendAllText(gatewayLog, line + Environment.NewLine); }
        var resultPath = Path.Combine(logDir, "23-webview2-stage1-results.json");
        var stopwatch = Stopwatch.StartNew();
        Process? gateway = null;
        Form? form = null;
        WebView2? webView = null;
        NotifyIcon? tray = null;
        var allowExit = false;
        var selfTestStarted = false;
        JsonElement session = default;

        void Record(string name, object? data = null)
        {
            var item = new { time = DateTimeOffset.Now.ToString("O"), name, data };
            lock (EventLock) Events.Add(item);
            Console.WriteLine($"{item.time} {name} {JsonSerializer.Serialize(data)}");
        }

        JsonElement WaitSession()
        {
            for (var i = 0; i < 120; i++)
            {
                if (File.Exists(sessionPath))
                {
                    try { return JsonDocument.Parse(File.ReadAllText(sessionPath)).RootElement.Clone(); } catch { }
                }
                if (gateway?.HasExited == true) throw new Exception("gateway exited before session");
                Thread.Sleep(250);
            }
            throw new Exception("gateway session timeout");
        }

        async Task EnsureWebViewAsync()
        {
            if (webView is not null) return;
            var origin = session.GetProperty("origin").GetString()!;
            webView = new WebView2
            {
                Dock = DockStyle.Fill,
                CreationProperties = new CoreWebView2CreationProperties { UserDataFolder = Path.Combine(runtimeDir, "webview2-data") }
            };
            webView.CoreWebView2InitializationCompleted += (_, e) =>
            {
                Record("webview-init", new { success = e.IsSuccess, error = e.InitializationException?.Message });
                if (!e.IsSuccess) return;
                webView.CoreWebView2.NavigationStarting += (_, nav) =>
                {
                    var allowed = Uri.TryCreate(nav.Uri, UriKind.Absolute, out var uri) && uri.GetLeftPart(UriPartial.Authority) == origin;
                    nav.Cancel = !allowed;
                    Record("navigation", new { uri = nav.Uri, allowed, cancelled = nav.Cancel });
                };
                webView.CoreWebView2.NavigationCompleted += (_, nav) => Record("navigation-completed", new { success = nav.IsSuccess, status = nav.HttpStatusCode });
                webView.CoreWebView2.Navigate(origin + "/ui/");
            };
            form!.Controls.Add(webView);
            await webView.EnsureCoreWebView2Async().WaitAsync(TimeSpan.FromSeconds(20));
        }

        async Task RunSelfTestAsync()
        {
            await Task.Delay(1200);
            var origin = session.GetProperty("origin").GetString()!;
            await webView!.ExecuteScriptAsync("document.title='LOC-'+location.href");
            Record("location", webView.CoreWebView2.DocumentTitle);
            await webView.ExecuteScriptAsync("fetch('/api/version').then(r=>r.text()).then(t=>document.title='API-'+t.slice(0,180))");
            await Task.Delay(200);
            Record("api", webView.CoreWebView2.DocumentTitle);
            await webView.ExecuteScriptAsync("fetch('/ui/').then(r=>document.title='STATIC-'+r.status)");
            await Task.Delay(200);
            Record("static", webView.CoreWebView2.DocumentTitle);
            webView.CoreWebView2.Navigate("https://example.com/");
            await Task.Delay(400);

            form!.Close();
            await Task.Delay(200);
            webView.Dispose();
            webView = null;
            using (var http = new HttpClient())
            {
                http.DefaultRequestHeaders.Add("x-brec-token", session.GetProperty("token").GetString());
                var r = await http.GetAsync(origin + "/api/version");
                Record("after-close", new { gatewayAlive = !gateway!.HasExited, status = (int)r.StatusCode });
            }

            form.Show();
            await EnsureWebViewAsync();
            await Task.Delay(1200);
            await webView!.ExecuteScriptAsync("fetch('/api/version').then(r=>r.text()).then(t=>document.title='RECONNECT-'+t.slice(0,180))");
            await Task.Delay(200);
            Record("after-reopen", webView.CoreWebView2.DocumentTitle);
            Record("dpi", new { current = form.DeviceDpi, autoScaleDimensions = form.AutoScaleDimensions.ToString(), autoScale = form.AutoScaleMode.ToString() });
            Record("memory", MemorySnapshot());
            allowExit = true;
            form.Close();
        }

        double BackendMemoryMiB(JsonElement sessionJson)
        {
            try { using var p = Process.GetProcessById(sessionJson.GetProperty("backendPid").GetInt32()); return Math.Round(p.WorkingSet64 / 1048576.0, 2); }
            catch { return 0; }
        }

        object MemorySnapshot()
        {
            long Sum(string name)
            {
                long v = 0;
                foreach (var p in Process.GetProcessesByName(name)) { try { v += p.WorkingSet64; } catch { } }
                return v;
            }
            return new
            {
                guiMiB = Math.Round(Environment.WorkingSet / 1048576.0, 2),
                gatewayMiB = gateway is null ? 0 : Math.Round(gateway.WorkingSet64 / 1048576.0, 2),
                backendMiB = BackendMemoryMiB(session),
                webview2AllMiB = Math.Round(Sum("msedgewebview2") / 1048576.0, 2)
            };
        }

        try
        {
            var psi = new ProcessStartInfo("node") { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true };
            psi.ArgumentList.Add(gatewayScript);
            psi.ArgumentList.Add("--runtime-dir");
            psi.ArgumentList.Add(runtimeDir);
            gateway = Process.Start(psi)!;
            Record("gateway-start", new { pid = gateway.Id, script = gatewayScript });
            gateway.OutputDataReceived += (_, e) => AppendGatewayLog(e.Data ?? "");
            gateway.ErrorDataReceived += (_, e) => AppendGatewayLog(e.Data ?? "");
            gateway.BeginOutputReadLine();
            gateway.BeginErrorReadLine();
            session = WaitSession();
            var origin = session.GetProperty("origin").GetString()!;
            Record("session", new { origin, gatewayPid = gateway.Id, backendPid = session.GetProperty("backendPid").GetInt32() });

            form = new Form { Text = "BiliRecorder stage 1 WebView2 prototype", Width = 1120, Height = 740, MinimumSize = new Size(900, 600) };
            tray = new NotifyIcon { Text = "BiliRecorder stage 1 prototype", Icon = SystemIcons.Application, Visible = true };
            var menu = new ContextMenuStrip();
            menu.Items.Add("显示", null, (_, _) => form.Show());
            menu.Items.Add("退出", null, (_, _) => { allowExit = true; form.Close(); });
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += (_, _) => form.Show();
            form.FormClosing += (_, e) =>
            {
                if (!allowExit)
                {
                    e.Cancel = true;
                    form.Hide();
                    Record("window-hidden", new { gatewayAlive = !gateway.HasExited });
                }
            };
            form.Shown += async (_, _) =>
            {
                if (selfTestStarted) return;
                selfTestStarted = true;
                try { await EnsureWebViewAsync(); await RunSelfTestAsync(); }
                catch (Exception ex) { Record("self-test-error", new { message = ex.Message }); allowExit = true; form.Close(); }
            };
            Application.Run(form);
        }
        catch (Exception ex)
        {
            Record("fatal", new { message = ex.Message, stack = ex.ToString() });
            _exitCode = 1;
        }
        finally
        {
            allowExit = true;
            tray?.Dispose();
            if (session.ValueKind == JsonValueKind.Object && gateway is not null && !gateway.HasExited)
            {
                try
                {
                    using var http = new HttpClient();
                    var content = new FormUrlEncodedContent(new Dictionary<string, string>());
                    http.DefaultRequestHeaders.Add("x-brec-token", session.GetProperty("token").GetString());
                    http.DefaultRequestHeaders.Add("x-brec-csrf", session.GetProperty("csrf").GetString());
                    await http.PostAsync(session.GetProperty("origin").GetString() + "/__shutdown", content);
                    await gateway.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(10));
                }
                catch (Exception ex) { Record("shutdown-error", new { message = ex.Message }); if (!gateway.HasExited) gateway.Kill(); }
            }
            else if (gateway is not null && !gateway.HasExited) gateway.Kill();
            Record("elapsed", new { milliseconds = stopwatch.ElapsedMilliseconds });
            lock (EventLock) File.WriteAllText(resultPath, JsonSerializer.Serialize(new { events = Events }, new JsonSerializerOptions { WriteIndented = true }));
        }
    }
}
