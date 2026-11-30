using System.Diagnostics;
using System.Net.Http;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed class SelfTestRunner
{
    private readonly ShellOptions _options;
    private readonly ShellLog _log;
    private readonly GatewayProcess _gateway;
    private readonly MainForm _form;
    private readonly List<SelfTestCheck> _checks = [];
    private readonly Stopwatch _elapsed = Stopwatch.StartNew();

    public SelfTestRunner(ShellOptions options, ShellLog log, GatewayProcess gateway, MainForm form)
    {
        _options = options;
        _log = log;
        _gateway = gateway;
        _form = form;
    }

    public async Task RunAsync()
    {
        try
        {
            if (_options.InjectWebViewInitFailure)
            {
                await Task.Delay(750);
                Check("injected-webview-init-failure-keeps-gateway", _gateway.IsRunning && await _gateway.HealthAsync(),
                    "注入初始化异常后网关仍存活且 /health 可用；未调用强杀。", new { gatewayPid = _gateway.GatewayPid });
            }
            else
            {
                await RunMainChecksAsync();
            }
        }
        catch (Exception ex)
        {
            Check("selftest-exception", false, ex.Message, new { type = ex.GetType().Name });
            _log.Error("selftest-exception", ex);
        }
        finally
        {
            _elapsed.Stop();
            var status = _checks.All(x => x.Status == "PASS") ? "PASS" : _checks.Any(x => x.Status == "FAIL") ? "FAIL" : "BLOCKED";
            var report = new
            {
                status,
                scope = _options.RealGatewaySelftest ? "desktop-shell-with-real-gateway-and-official-cli" : "desktop-shell-with-isolated-mock-gateway",
                productionGatewayVerified = _options.RealGatewaySelftest && status == "PASS",
                realBilibiliVerified = false,
                startedUtc = DateTimeOffset.UtcNow.Subtract(_elapsed.Elapsed).ToString("O"),
                elapsedSeconds = Math.Round(_elapsed.Elapsed.TotalSeconds, 3),
                shellPid = Environment.ProcessId,
                runtimeDir = _options.RuntimeDir,
                gatewayScript = _options.GatewayScript,
                session = _gateway.Session is null ? null : new
                {
                    origin = _gateway.Session.Origin.AbsoluteUri,
                    gatewayPid = _gateway.Session.GatewayPid,
                    backendPid = _gateway.Session.BackendPid,
                    shutdownPipe = _gateway.Session.ShutdownPipe
                },
                dpi = new { mode = "PerMonitorV2", current = _form.DeviceDpi, autoScaleMode = _form.AutoScaleMode.ToString() },
                checks = _checks
            };
            Directory.CreateDirectory(Path.GetDirectoryName(_options.ResultsPath)!);
            await File.WriteAllTextAsync(_options.ResultsPath, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
            _log.Info("selftest-completed", new { status, resultsPath = _options.ResultsPath, checks = _checks.Count });
            _form.RequestExit();
        }
    }

    private async Task RunMainChecksAsync()
    {
        var session = _gateway.Session!;
        Check("gateway-session-contract", IsValidSession(session), "会话包含四个约定字段，origin 为回环随机端口，PID 正在运行。");
        await WaitForUiAsync(TimeSpan.FromSeconds(25), "ui-startup-loaded");
        RunShellStateStoreChecks();
        await RunShellBridgeChecksAsync();
        if (_options.RealGatewaySelftest)
        {
            await RunRealGatewayChecksAsync(session);
        }

        var pidFile = Path.Combine(_options.RuntimeDir, "shell.pid");
        int? recordedPid = null;
        try
        {
            using var document = JsonDocument.Parse(await File.ReadAllTextAsync(pidFile));
            recordedPid = document.RootElement.GetProperty("pid").GetInt32();
        }
        catch (Exception ex) { _log.Warn("shell-pid-read-failed", new { message = ex.Message }); }
        Check("single-instance-pid-file", recordedPid == Environment.ProcessId && File.Exists(pidFile), "named mutex 持有者与 shell.pid 一致。");

        var duplicateExit = await RunDuplicateAsync();
        Check("duplicate-launch-rejected", duplicateExit == 0 && GatewayProcess.ProcessIsAlive(Environment.ProcessId) &&
            await ReadPidAsync(pidFile) == Environment.ProcessId, "第二个壳进程被拒绝，原实例和 PID 文件未受影响。", new { duplicateExitCode = duplicateExit });

        var gatewayPid = session.GatewayPid;
        var backendPid = session.BackendPid;
        _form.CloseWindowForTest();
        await Task.Delay(350);
        var hidden = !_form.Visible;
        Check("window-close-hides-not-stops", hidden && _form.AllowExit == false && _gateway.IsRunning &&
            GatewayProcess.ProcessIsAlive(backendPid) && await _gateway.HealthAsync(),
            "关闭按钮只隐藏窗口；网关、后端与托盘仍存活。");

        _form.RestoreFromTray();
        await Task.Delay(250);
        Check("tray-restores-window", _form.Visible && _gateway.IsRunning, "托盘恢复动作重新显示窗口，服务未重启。");

        var sourceBefore = _form.CurrentUiLoaded.IsCompletedSuccessfully;
        _form.NavigateExternalForTest();
        await Task.Delay(500);
        Check("external-navigation-blocked", sourceBefore && _form.LastNavigationAllowed == 0 && _form.CurrentUiLoaded.IsCompletedSuccessfully,
            "外部顶层导航被 NavigationStarting 取消，当前 UI 仍加载。");

        var generation = _form.UiGeneration;
        _form.NavigateMissingForTest();
        var reconnected = await WaitForUiAsync(TimeSpan.FromSeconds(20), "reconnect-after-http-404", generation);
        Check("reconnect-after-http-404", reconnected && _gateway.GatewayPid == gatewayPid,
            "同源 404 后自动重新加载 /ui/，网关 PID 未改变。");

        var crashGeneration = _form.UiGeneration;
        try
        {
            await _form.CrashWebViewForTestAsync();
            var recovered = await WaitForUiAsync(TimeSpan.FromSeconds(30), "recovery-after-webview-process-crash", crashGeneration);
            Check("webview-crash-keeps-gateway", recovered && GatewayProcess.ProcessIsAlive(gatewayPid) && GatewayProcess.ProcessIsAlive(backendPid),
                "Browser.crash 触发真实 WebView2 进程故障后自动重建界面；网关和后端 PID 均存活。");
            if (_options.RealGatewaySelftest && recovered)
            {
                var ui = await _form.GetUiDiagnosticsAsync();
                using var document = JsonDocument.Parse(ui);
                Check("webview-crash-preserves-authentication", !document.RootElement.GetProperty("mockPill").GetBoolean() &&
                    document.RootElement.GetProperty("connection").GetString()!.Contains("网关已连接", StringComparison.Ordinal),
                    "WebView2 重建后重新安装认证与 WS Cookie，自定义 UI 再次连接真实网关。");
            }
        }
        catch (Exception ex)
        {
            Check("webview-crash-keeps-gateway", false, $"故障注入或恢复失败：{ex.Message}", new { gatewayAlive = _gateway.IsRunning });
        }

        var childResult = Path.Combine(_options.RuntimeDir, "init-failure-result.json");
        var childExit = await RunInitFailureChildAsync(childResult);
        var childPass = false;
        try
        {
            using var document = JsonDocument.Parse(await File.ReadAllTextAsync(childResult));
            childPass = document.RootElement.GetProperty("status").GetString() == "PASS";
        }
        catch (Exception ex) { _log.Warn("init-failure-result-unreadable", new { message = ex.Message }); }
        Check("webview-init-failure-keeps-gateway", childExit == 0 && childPass,
            "独立子进程注入初始化失败后保持托盘/网关，经 shutdownPipe 正常退出。", new { childExitCode = childExit, childResult });

        await Task.Delay(500);
        Check("services-alive-before-application-exit", _gateway.IsRunning && GatewayProcess.ProcessIsAlive(backendPid),
            "应用退出前服务仍存活；退出后由 Program 通过认证关闭 API 请求优雅停止。");

        var gatewayBeforeCrash = _gateway.GatewayPid ?? throw new InvalidOperationException("网关 PID 为空。");
        var backendBeforeCrash = _gateway.Session!.BackendPid;
        var generationBeforeGatewayCrash = _form.UiGeneration;
        KillProcessTreeForTest(gatewayBeforeCrash);
        var gatewayRecovered = await WaitUntilAsync(async () => await _gateway.HealthAsync() &&
            _gateway.GatewayPid != gatewayBeforeCrash, TimeSpan.FromSeconds(20));
        var uiRecovered = await WaitUntilAsync(() => Task.FromResult(
            _form.UiGeneration > generationBeforeGatewayCrash && _form.CurrentUiLoaded.IsCompletedSuccessfully), TimeSpan.FromSeconds(20));
        Check("gateway-crash-restarts-and-ui-reloads", gatewayRecovered && uiRecovered &&
            !GatewayProcess.ProcessIsAlive(gatewayBeforeCrash) && !GatewayProcess.ProcessIsAlive(backendBeforeCrash),
            "网关进程树被强制终止后桌面壳受控重启网关，旧进程无孤儿，WebView2 自动重连新会话。",
            new { previousGatewayPid = gatewayBeforeCrash, gatewayPid = _gateway.GatewayPid, previousBackendPid = backendBeforeCrash, backendPid = _gateway.Session?.BackendPid });

        // Exercise the real WebMessage -> policy -> normal Form.Close path before the runner exits.
        await _form.SendShellMessageForTestAsync("{\"type\":\"shell:settings\",\"closeToTray\":false,\"minimizeToTray\":true}");
        var settingsApplied = await WaitUntilAsync(() => Task.FromResult(!_form.ShellSettings.CloseToTray && _form.ShellSettings.MinimizeToTray), TimeSpan.FromSeconds(5));
        Check("shell-close-settings-applied", settingsApplied, "页面设置经 WebMessage 更新托盘策略。");
        await _form.SendShellMessageForTestAsync("{\"type\":\"shell:close\"}");
        var closedNormally = await WaitUntilAsync(() => Task.FromResult(_form.AllowExit), TimeSpan.FromSeconds(5));
        Check("shell-close-policy-normal-exit", closedNormally, "closeToTray=false 时 shell:close 请求正常退出，而非隐藏窗口。");
    }

    private void RunShellStateStoreChecks()
    {
        var directory = Path.Combine(_options.RuntimeDir, "shell-state-tests");
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, "shell-state.json");
        File.WriteAllText(path, "{\"version\":1,\"closeToTray\":false,\"minimizeToTray\":true,\"left\":-50000,\"top\":-50000,\"width\":1000,\"height\":700,\"ignored\":\"value\"}");
        var store = new ShellStateStore(directory);
        store.Load();
        Check("shell-state-load-valid-values", !store.Settings.CloseToTray && store.Settings.MinimizeToTray &&
            store.LoadedBounds == new ShellWindowBounds(-50000, -50000, 1000, 700), "合法窗口坐标与托盘策略从 runtime/shell-state.json 读取。");
        store.UpdateSettings(true, false);
        store.SaveBounds(new ShellWindowBounds(100, 120, 1000, 700));
        var reloaded = new ShellStateStore(directory);
        reloaded.Load();
        Check("shell-state-round-trip", reloaded.Settings == new ShellSettings(true, false) &&
            reloaded.LoadedBounds == new ShellWindowBounds(100, 120, 1000, 700), "设置与窗口边界原子保存并可重新读取。");

        File.WriteAllText(path, "{\"closeToTray\":\"yes\",\"minimizeToTray\":1,\"left\":\"bad\",\"top\":1.5,\"width\":-20,\"height\":999999}");
        var invalid = new ShellStateStore(directory);
        invalid.Load();
        Check("shell-state-invalid-values-ignored", invalid.Settings == new ShellSettings() && invalid.LoadedBounds is null,
            "错误类型、负数与越界尺寸被忽略，不抛异常、不写入默认值覆盖原文件。");

        File.WriteAllText(path, "{\"closeToTray\":true,\"minimizeToTray\":true,\"left\":10,\"top\":20,\"width\":1100,\"height\":750}");
        var partial = new ShellStateStore(directory);
        partial.Load();
        Check("shell-state-valid-prefix-preserved", partial.Settings == new ShellSettings(true, true) &&
            partial.LoadedBounds == new ShellWindowBounds(10, 20, 1100, 750), "部分字段非法时保留同文件中的合法字段。");

        File.WriteAllText(path, "{not-json");
        var corrupt = new ShellStateStore(directory);
        var corruptSurvived = true;
        try { corrupt.Load(); } catch { corruptSurvived = false; }
        Check("shell-state-corrupt-json-safe", corruptSurvived && corrupt.Settings == new ShellSettings(),
            "损坏 JSON 被安全忽略，桌面壳可继续启动。");
        File.Delete(path);

        var offscreen = ShellBridgeProtocol.RestoreBounds(new ShellWindowBounds(-50000, -50000, 1000, 700), new Size(860, 560));
        var visible = offscreen is not null && Screen.AllScreens.Any(screen =>
            Rectangle.Intersect(new Rectangle(offscreen.Left, offscreen.Top, offscreen.Width, offscreen.Height), screen.WorkingArea).Width >= 80 &&
            Rectangle.Intersect(new Rectangle(offscreen.Left, offscreen.Top, offscreen.Width, offscreen.Height), screen.WorkingArea).Height >= 60);
        var undersized = ShellBridgeProtocol.RestoreBounds(new ShellWindowBounds(10, 10, 640, 400), new Size(860, 560));
        Check("shell-window-restore-visible-and-minimum-size", visible && undersized is { Width: >= 860, Height: >= 560 },
            "离屏窗口边界会移回可见工作区，过小边界会提升到最小尺寸。");

        Check("shell-bridge-parser-rejects-invalid", ShellBridgeProtocol.Parse("not-json").Action == ShellAction.None &&
            ShellBridgeProtocol.Parse("[]").Action == ShellAction.None &&
            ShellBridgeProtocol.Parse("{\"type\":\"shell:unknown\"}").Action == ShellAction.None &&
            ShellBridgeProtocol.Parse("{\"type\":\"shell:minimize\",\"extra\":1}").Action == ShellAction.Minimize &&
            ShellBridgeProtocol.Parse("{\"type\":\"shell:settings\",\"closeToTray\":false,\"minimizeToTray\":true}") ==
                new ShellMessage(ShellAction.Settings, false, true), "桥接 JSON 仅接受约定类型；无效消息返回空操作。");
    }

    private async Task RunShellBridgeChecksAsync()
    {
        try
        {
            // The mock fixture sends ready in its first inline script; the unmodified real UI does not.
            // Ask for state explicitly there so the same protocol checks cover both pages.
            if (await ShellMessageCountAsync() == 0)
            {
                await _form.ExecuteShellScriptForTestAsync("if(!window.__shellMessages){window.__shellMessages=[];window.chrome.webview.addEventListener('message',event=>window.__shellMessages.push(event.data));}");
                await _form.SendShellMessageForTestAsync("{\"type\":\"shell:ready\"}");
            }
            var ready = await WaitUntilAsync(async () =>
            {
                var diagnostics = JsonDocument.Parse(await _form.GetUiDiagnosticsAsync());
                return diagnostics.RootElement.GetProperty("shellMessages").GetArrayLength() > 0;
            }, TimeSpan.FromSeconds(10));
            var boot = JsonDocument.Parse(await _form.GetUiDiagnosticsAsync()).RootElement;
            var marker = boot.GetProperty("shellMarker");
            var state = boot.GetProperty("shellMessages")[0];
            Check("shell-bridge-pre-document-injection", ready && marker.ValueKind == JsonValueKind.Object &&
                marker.GetProperty("available").GetBoolean() && marker.GetProperty("platform").GetString() == "windows" &&
                marker.GetProperty("dpi").GetInt32() == _form.DeviceDpi && !string.IsNullOrWhiteSpace(marker.GetProperty("version").GetString()),
                "页面首个脚本执行前已存在只读 shell 标记，含 version/platform/dpi。");
            Check("shell-ready-emits-state", ready && state.GetProperty("type").GetString() == "shell:state" &&
                state.GetProperty("closeToTray").GetBoolean() && !state.GetProperty("minimizeToTray").GetBoolean() &&
                state.GetProperty("window").GetProperty("width").GetInt32() > 0,
                "页面 shell:ready 通过真实 WebView2 WebMessage 收到壳状态。");

            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:settings\",\"closeToTray\":false,\"minimizeToTray\":true}");
            var settings = await WaitUntilAsync(async () =>
            {
                var diagnostics = JsonDocument.Parse(await _form.GetUiDiagnosticsAsync());
                foreach (var message in diagnostics.RootElement.GetProperty("shellMessages").EnumerateArray())
                    if (message.GetProperty("type").GetString() == "shell:state" &&
                        !message.GetProperty("closeToTray").GetBoolean() && message.GetProperty("minimizeToTray").GetBoolean()) return true;
                return false;
            }, TimeSpan.FromSeconds(5));
            var persisted = await WaitUntilAsync(() =>
            {
                try
                {
                    var document = JsonDocument.Parse(File.ReadAllText(_form.ShellStatePath));
                    return Task.FromResult(!document.RootElement.GetProperty("closeToTray").GetBoolean() &&
                        document.RootElement.GetProperty("minimizeToTray").GetBoolean());
                }
                catch (Exception ex) when (ex is IOException or JsonException) { return Task.FromResult(false); }
            }, TimeSpan.FromSeconds(5));
            Check("shell-settings-persisted", settings && persisted,
                "页面设置立即保存到 runtime/shell-state.json，并回传确认状态。");

            var beforeMinimize = await ShellMessageCountAsync();
            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:minimize\"}");
            var minimized = await WaitUntilAsync(() => Task.FromResult(!_form.Visible), TimeSpan.FromSeconds(5));
            Check("shell-minimize-to-tray", minimized && _gateway.IsRunning && await _gateway.HealthAsync(),
                "minimizeToTray=true 时 shell:minimize 隐藏到托盘，网关健康检查仍通过。");
            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:state\"}");
            var stateWhileHidden = await WaitUntilAsync(async () => await ShellMessageCountAsync() > beforeMinimize + 1, TimeSpan.FromSeconds(5));
            Check("shell-state-request-while-hidden", stateWhileHidden, "隐藏窗口仍响应页面 shell:state 请求。");
            _form.RestoreFromTray();
            await WaitUntilAsync(() => Task.FromResult(_form.Visible && _form.WindowState == FormWindowState.Normal), TimeSpan.FromSeconds(5));

            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:settings\",\"closeToTray\":false,\"minimizeToTray\":true}");
            await _form.SendShellMessageForTestAsync("not-json");
            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:settings\",\"closeToTray\":\"invalid\",\"minimizeToTray\":99}");
            await Task.Delay(300);
            Check("shell-invalid-messages-ignored", _form.ShellSettings == new ShellSettings(false, true),
                "畸形 JSON 和非法设置值不改变策略、不导致界面异常。");

            var oldLeft = _form.Left;
            _form.SetWindowBoundsForTest(oldLeft + 30, _form.Top + 20, 1000, 700);
            var boundsSaved = await WaitUntilAsync(() =>
            {
                if (!File.Exists(_form.ShellStatePath)) return Task.FromResult(false);
                var document = JsonDocument.Parse(File.ReadAllText(_form.ShellStatePath));
                return Task.FromResult(document.RootElement.GetProperty("width").GetInt32() == 1000 &&
                    document.RootElement.GetProperty("height").GetInt32() == 700);
            }, TimeSpan.FromSeconds(5));
            Check("shell-window-bounds-persisted", boundsSaved, "窗口移动/大小变化在防抖后保存正常窗口边界。");

            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:settings\",\"closeToTray\":true,\"minimizeToTray\":false}");
            var restored = await WaitUntilAsync(() => Task.FromResult(_form.ShellSettings == new ShellSettings()), TimeSpan.FromSeconds(5));
            Check("shell-settings-restored-for-close-check", restored, "桥接测试恢复默认关闭策略，以验证原有隐藏行为。");

            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:minimize\"}");
            var nativeMinimized = await WaitUntilAsync(() => Task.FromResult(_form.Visible && _form.WindowState == FormWindowState.Minimized), TimeSpan.FromSeconds(5));
            _form.RestoreFromTray();
            Check("shell-minimize-without-tray", nativeMinimized, "minimizeToTray=false 时 shell:minimize 仅最小化窗口，不隐藏到托盘。");
            await _form.SendShellMessageForTestAsync("{\"type\":\"shell:close\"}");
            var closeHidden = await WaitUntilAsync(() => Task.FromResult(!_form.Visible && !_form.AllowExit && _gateway.IsRunning), TimeSpan.FromSeconds(5));
            Check("shell-close-to-tray", closeHidden, "closeToTray=true 时 shell:close 隐藏窗口且应用与网关继续运行。");
            _form.RestoreFromTray();
        }
        catch (Exception ex)
        {
            Check("shell-bridge-exception", false, ex.Message, new { type = ex.GetType().Name });
            _log.Error("shell-bridge-test-exception", ex);
            if (!_form.ShellSettings.CloseToTray) _form.ApplyShellSettingsForTest(true, false);
        }
    }

    private static void KillProcessTreeForTest(int pid)
    {
        var startInfo = new ProcessStartInfo("taskkill.exe")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        startInfo.ArgumentList.Add("/PID");
        startInfo.ArgumentList.Add(pid.ToString());
        startInfo.ArgumentList.Add("/T");
        startInfo.ArgumentList.Add("/F");
        using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("无法启动测试进程清理命令。");
        process.WaitForExit(10_000);
    }

    private async Task<int> ShellMessageCountAsync()
    {
        var diagnostics = JsonDocument.Parse(await _form.GetUiDiagnosticsAsync());
        return diagnostics.RootElement.GetProperty("shellMessages").GetArrayLength();
    }

    private static async Task<bool> WaitUntilAsync(Func<Task<bool>> condition, TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < deadline)
        {
            if (await condition()) return true;
            await Task.Delay(100);
        }
        return false;
    }

    private async Task RunRealGatewayChecksAsync(GatewaySession session)
    {
        var credentials = session.Credentials ?? throw new InvalidOperationException("真实网关缺少控制凭据。");
        Check("real-gateway-control-contract", credentials.Token.Length >= 32 && credentials.Csrf.Length >= 32 && credentials.ShutdownSecret.Length >= 32,
            "桌面壳从 ACL 保护的控制文件取得 HTTP、CSRF 与关闭凭据；会话文件本身不含秘密。");

        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(session.Origin, "/api/snapshot"));
        request.Headers.Add("Origin", session.Origin.GetLeftPart(UriPartial.Authority));
        request.Headers.Add("X-BRec-Token", credentials.Token);
        using var response = await http.SendAsync(request);
        var payload = await response.Content.ReadAsStringAsync();
        var snapshotOk = false;
        int? corePid = null;
        if (response.IsSuccessStatusCode)
        {
            using var document = JsonDocument.Parse(payload);
            snapshotOk = document.RootElement.GetProperty("rooms").ValueKind == JsonValueKind.Array &&
                document.RootElement.GetProperty("status").GetProperty("core").GetProperty("version").GetString()?.StartsWith("2.20.", StringComparison.Ordinal) == true;
            corePid = document.RootElement.GetProperty("status").GetProperty("core").GetProperty("pid").GetInt32();
        }
        Check("real-gateway-official-api-snapshot", snapshotOk && corePid == session.BackendPid,
            "认证适配器从真实官方 CLI 返回 2.20.x 空房间快照，未使用 mock 数据。", new { status = (int)response.StatusCode, corePid });

        var ui = await _form.GetUiDiagnosticsAsync();
        using var uiDocument = JsonDocument.Parse(ui);
        var root = uiDocument.RootElement;
        var connected = root.GetProperty("heading").GetString() == "直播间" &&
            !root.GetProperty("mockPill").GetBoolean() &&
            root.GetProperty("connection").GetString()!.Contains("网关已连接", StringComparison.Ordinal);
        Check("custom-ui-real-gateway-authenticated", connected,
            "WebView2 在首个 Vue 请求前安装认证；自定义 UI 显示真实网关连接且无 MOCK DATA 标识。", new { title = root.GetProperty("title").GetString(), connection = root.GetProperty("connection").GetString() });
    }

    private async Task<bool> WaitForUiAsync(TimeSpan timeout, string checkName, int? afterGeneration = null)
    {
        var deadline = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < deadline)
        {
            if ((afterGeneration is null || _form.UiGeneration > afterGeneration) && _form.CurrentUiLoaded.IsCompletedSuccessfully)
            {
                Check(checkName, true, $"/ui/ 加载成功（界面代次 {_form.UiGeneration}）。");
                return true;
            }
            await Task.Delay(150);
        }
        Check(checkName, false, "等待 /ui/ 加载超时。", new { generation = _form.UiGeneration });
        return false;
    }

    private async Task<int> RunDuplicateAsync()
    {
        var startInfo = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false, CreateNoWindow = true };
        startInfo.ArgumentList.Add("--runtime-dir"); startInfo.ArgumentList.Add(_options.RuntimeDir);
        startInfo.ArgumentList.Add("--log-dir"); startInfo.ArgumentList.Add(_options.LogDir);
        using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("无法启动重复实例测试进程。");
        try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(10)); }
        catch (TimeoutException) { _log.Warn("duplicate-test-timeout"); }
        return process.HasExited ? process.ExitCode : -1;
    }

    private async Task<int> RunInitFailureChildAsync(string resultPath)
    {
        var runtime = Path.Combine(_options.RuntimeDir, "init-failure");
        var arguments = new List<string>
        {
            "--selftest", "--selftest-fail-webview", "--runtime-dir", runtime,
            "--gateway-script", _options.GatewayScript, "--log-dir", _options.LogDir,
            "--selftest-results", resultPath
        };
        if (_options.RealGatewaySelftest) arguments.Add("--selftest-real-gateway");
        var startInfo = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false, CreateNoWindow = true };
        foreach (var arg in arguments) startInfo.ArgumentList.Add(arg);
        using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("无法启动初始化失败测试进程。");
        try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(55)); }
        catch (TimeoutException) { _log.Warn("init-failure-test-timeout"); }
        return process.HasExited ? process.ExitCode : -1;
    }

    private static async Task<int?> ReadPidAsync(string path)
    {
        try
        {
            using var document = JsonDocument.Parse(await File.ReadAllTextAsync(path));
            return document.RootElement.GetProperty("pid").GetInt32();
        }
        catch { return null; }
    }

    private static bool IsValidSession(GatewaySession session) => session.Origin.IsLoopback && !session.Origin.IsDefaultPort &&
        session.GatewayPid > 0 && session.BackendPid > 0 && !string.IsNullOrWhiteSpace(session.ShutdownPipe);

    private void Check(string name, bool passed, string detail, object? data = null)
    {
        var check = new SelfTestCheck(name, passed ? "PASS" : "FAIL", detail, data);
        lock (_checks) _checks.Add(check);
        _log.Info("selftest-check", check);
    }
}

internal sealed record SelfTestCheck(string Name, string Status, string Detail, object? Data);
