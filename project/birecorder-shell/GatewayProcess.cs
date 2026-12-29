using System.Diagnostics;
using System.Net.Http;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed class GatewayProcess : IDisposable
{
    private readonly ShellOptions _options;
    private readonly ShellLog _log;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(3) };
    private Process? _process;
    private string? _gatewayLogPath;
    private readonly System.Threading.Timer _monitorTimer;
    private readonly SemaphoreSlim _restartLock = new(1, 1);
    private volatile bool _stopping;
    private int _restartAttempts;
    private DateTime _restartWindowStarted;
    private DateTime _nextRestartAt;

    public event Action? Restarted;

    public GatewayProcess(ShellOptions options, ShellLog log)
    {
        _options = options;
        _log = log;
        _monitorTimer = new System.Threading.Timer(_ => _ = MonitorAsync(), null, Timeout.Infinite, Timeout.Infinite);
    }

    public GatewaySession? Session { get; private set; }
    public int? GatewayPid => _process?.Id ?? Session?.GatewayPid;
    public bool IsRunning => Session is not null && ProcessIsAlive(Session.GatewayPid);

    public async Task<GatewaySession> StartAsync()
    {
        Directory.CreateDirectory(_options.RuntimeDir);
        Directory.CreateDirectory(_options.LogDir);
        if (!File.Exists(_options.GatewayScript)) throw new FileNotFoundException("找不到网关脚本。", _options.GatewayScript);
        var sessionPath = Path.Combine(_options.RuntimeDir, "gateway-session.json");
        // A previous UI crash deliberately leaves the gateway alive. Adopt its live session instead
        // of starting a duplicate service; an explicit tray exit still shuts it down through the authenticated gateway API.
        if (await TryAttachAsync(sessionPath))
        {
            _monitorTimer.Change(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(1));
            return Session!;
        }
        var session = await LaunchAsync();
        _monitorTimer.Change(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(1));
        return session;
    }

    private async Task<GatewaySession> LaunchAsync()
    {
        var sessionPath = Path.Combine(_options.RuntimeDir, "gateway-session.json");
        // The shell owns this runtime directory only after acquiring its per-runtime mutex.
        if (File.Exists(sessionPath)) File.Delete(sessionPath);
        var controlPath = Path.Combine(_options.RuntimeDir, "gateway-control.json");
        if (File.Exists(controlPath)) File.Delete(controlPath);
        _gatewayLogPath = Path.Combine(_options.LogDir, $"shell-ux-gateway-{Environment.ProcessId}.log");
        var isNodeScript = IsNodeScript(_options.GatewayScript);
        var node = isNodeScript ? (_options.NodePath ?? FindNode()) : _options.GatewayScript;
        var startInfo = isNodeScript
            ? new ProcessStartInfo(node)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = Path.GetDirectoryName(_options.GatewayScript)!,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            }
            : new ProcessStartInfo(_options.GatewayScript)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = Path.GetDirectoryName(_options.GatewayScript)!,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
        if (isNodeScript)
        {
            startInfo.ArgumentList.Add(_options.GatewayScript);
            startInfo.ArgumentList.Add("--static-root");
            startInfo.ArgumentList.Add(_options.UiStaticRoot);
            if (_options.CliDll is not null) { startInfo.ArgumentList.Add("--cli"); startInfo.ArgumentList.Add(_options.CliDll); }
            if (_options.DotnetPath is not null) { startInfo.ArgumentList.Add("--dotnet"); startInfo.ArgumentList.Add(_options.DotnetPath); }
            foreach (var cliArg in _options.CliArgs)
            {
                startInfo.ArgumentList.Add("--cli-arg");
                startInfo.ArgumentList.Add(cliArg);
            }
        }
        if (!string.IsNullOrWhiteSpace(_options.DotnetPath))
        {
            var dotnetRoot = Path.GetDirectoryName(_options.DotnetPath);
            if (!string.IsNullOrWhiteSpace(dotnetRoot))
            {
                startInfo.Environment["DOTNET_ROOT"] = dotnetRoot;
                startInfo.Environment["DOTNET_MULTILEVEL_LOOKUP"] = "0";
            }
        }
        startInfo.ArgumentList.Add("--runtime-dir");
        startInfo.ArgumentList.Add(_options.RuntimeDir);
        startInfo.ArgumentList.Add("--log-dir");
        startInfo.ArgumentList.Add(_options.LogDir);
        _log.Info("gateway-starting", new { node, script = _options.GatewayScript, runtimeDir = _options.RuntimeDir, sessionPath });
        _process = Process.Start(startInfo) ?? throw new InvalidOperationException("网关进程启动失败。");
        _process.OutputDataReceived += (_, e) => AppendGatewayOutput(e.Data);
        _process.ErrorDataReceived += (_, e) => AppendGatewayOutput(e.Data);
        _process.BeginOutputReadLine();
        _process.BeginErrorReadLine();
        _log.Info("gateway-started", new { gatewayPid = _process.Id });
        Session = await WaitForSessionAsync(sessionPath);
        _log.Info("gateway-session-ready", new
        {
            origin = Session.Origin.AbsoluteUri,
            gatewayPid = Session.GatewayPid,
            backendPid = Session.BackendPid,
            shutdownPipe = Session.ShutdownPipe
        });
        return Session;
    }

    private async Task MonitorAsync()
    {
        if (_stopping || Session is null || IsRunning) return;
        if (!await _restartLock.WaitAsync(0)) return;
        try
        {
            if (_stopping || Session is null || IsRunning) return;
            var now = DateTime.UtcNow;
            if (now < _nextRestartAt) return;
            if (_restartAttempts == 0 || now - _restartWindowStarted > TimeSpan.FromMinutes(10))
            {
                _restartWindowStarted = now;
                _restartAttempts = 0;
            }
            if (_restartAttempts >= 3)
            {
                _log.Warn("gateway-restart-limit", new { gatewayPid = Session.GatewayPid, attempts = _restartAttempts });
                _monitorTimer.Change(Timeout.Infinite, Timeout.Infinite);
                return;
            }
            _restartAttempts++;
            var delay = TimeSpan.FromSeconds(Math.Pow(2, _restartAttempts - 1));
            _nextRestartAt = now + delay;
            _log.Warn("gateway-unexpected-exit", new { gatewayPid = Session.GatewayPid, attempt = _restartAttempts, retryDelaySeconds = delay.TotalSeconds });
            await Task.Delay(delay);
            if (_stopping) return;
            var previousPid = Session.GatewayPid;
            var session = await LaunchAsync();
            _restartAttempts = 0;
            _nextRestartAt = DateTime.MinValue;
            _log.Info("gateway-restart-complete", new { previousGatewayPid = previousPid, gatewayPid = session.GatewayPid, backendPid = session.BackendPid });
            Restarted?.Invoke();
        }
        catch (Exception ex)
        {
            _log.Error("gateway-restart-failed", ex, new { attempt = _restartAttempts });
            _nextRestartAt = DateTime.UtcNow + TimeSpan.FromSeconds(Math.Pow(2, _restartAttempts));
        }
        finally
        {
            _restartLock.Release();
        }
    }

    private async Task<bool> TryAttachAsync(string path)
    {
        if (!File.Exists(path)) return false;
        try
        {
            var session = await ReadSessionAsync(path, IsNodeScript(_options.GatewayScript));
            if (session.GatewayPid == Environment.ProcessId || !ProcessIsAlive(session.GatewayPid) || !ProcessIsAlive(session.BackendPid)) return false;
            Session = session;
            _log.Info("gateway-session-adopted", new
            {
                origin = session.Origin.AbsoluteUri,
                gatewayPid = session.GatewayPid,
                backendPid = session.BackendPid,
                shutdownPipe = session.ShutdownPipe
            });
            return true;
        }
        catch (Exception ex) when (ex is IOException or JsonException or InvalidDataException or UnauthorizedAccessException)
        {
            _log.Warn("stale-gateway-session-ignored", new { message = ex.Message });
            return false;
        }
    }

    private async Task<GatewaySession> WaitForSessionAsync(string path)
    {
        var deadline = DateTime.UtcNow + _options.StartupTimeout;
        string? lastError = null;
        while (DateTime.UtcNow < deadline)
        {
            if (_process?.HasExited == true)
                throw new InvalidOperationException($"网关在会话就绪前退出，退出码 {_process.ExitCode}。日志：{_gatewayLogPath}");
            try
            {
                if (File.Exists(path))
                {
                    var session = await ReadSessionAsync(path, IsNodeScript(_options.GatewayScript));
                    if (session.GatewayPid != _process!.Id) throw new InvalidDataException("会话 gatewayPid 与本次启动的网关不一致。");
                    if (!ProcessIsAlive(session.BackendPid)) throw new InvalidDataException("会话 backendPid 未运行。");
                    return session;
                }
            }
            catch (Exception ex) when (ex is IOException or JsonException or InvalidDataException or UnauthorizedAccessException)
            {
                lastError = ex.Message;
            }
            await Task.Delay(200);
        }
        throw new TimeoutException($"等待 gateway-session.json 超时。最后错误：{lastError ?? "文件尚未生成"}");
    }

    private static async Task<GatewaySession> ReadSessionAsync(string path, bool isNodeScript)
    {
        using var document = JsonDocument.Parse(await File.ReadAllTextAsync(path));
        if (!isNodeScript) return GatewaySession.Parse(document.RootElement);
        var controlPath = Path.Combine(Path.GetDirectoryName(path)!, "gateway-control.json");
        if (!File.Exists(controlPath)) throw new InvalidDataException("真实网关会话缺少受 ACL 保护的 gateway-control.json。");
        using var control = JsonDocument.Parse(await File.ReadAllTextAsync(controlPath));
        return GatewaySession.Parse(document.RootElement, control.RootElement);
    }

    private static bool IsNodeScript(string path) =>
        Path.GetExtension(path).Equals(".js", StringComparison.OrdinalIgnoreCase) ||
        Path.GetExtension(path).Equals(".mjs", StringComparison.OrdinalIgnoreCase);

    public async Task<bool> HealthAsync()
    {
        if (!IsRunning) return false;
        try
        {
            using var response = await _http.GetAsync(Session!.Origin.AbsoluteUri.TrimEnd('/') + "/health");
            return response.IsSuccessStatusCode;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return false;
        }
    }

    public async Task ShutdownAsync()
    {
        _stopping = true;
        _monitorTimer.Change(Timeout.Infinite, Timeout.Infinite);
        if (Session is null)
        {
            _log.Warn("shutdown-skipped-no-session", new { gatewayAlive = _process is { HasExited: false } });
            return;
        }
        if (!IsRunning)
        {
            _log.Info("gateway-already-stopped", new { gatewayPid = Session.GatewayPid });
            return;
        }
        if (Session.Credentials is { } credentials)
        {
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, Session.Origin.AbsoluteUri.TrimEnd('/') + "/__shutdown");
                request.Headers.Add("Origin", Session.Origin.GetLeftPart(UriPartial.Authority));
                request.Headers.Add("X-BRec-Token", credentials.Token);
                request.Headers.Add("X-BRec-CSRF", credentials.Csrf);
                request.Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json");
                using var response = await _http.SendAsync(request);
                if (response.IsSuccessStatusCode)
                {
                    if (_process is not null)
                    {
                        var exited = await Task.WhenAny(_process.WaitForExitAsync(), Task.Delay(_options.ShutdownTimeout));
                        if (!_process.HasExited)
                            _log.Warn("shutdown-confirmation-timeout", new { gatewayPid = Session.GatewayPid });
                    }
                    else
                    {
                        var deadline = DateTime.UtcNow + _options.ShutdownTimeout;
                        while (ProcessIsAlive(Session.GatewayPid) && DateTime.UtcNow < deadline) await Task.Delay(100);
                        if (ProcessIsAlive(Session.GatewayPid)) _log.Warn("adopted-gateway-shutdown-timeout", new { gatewayPid = Session.GatewayPid });
                    }
                    _log.Info("gateway-exit-observed", new
                    {
                        gatewayAlive = IsRunning,
                        backendAlive = ProcessIsAlive(Session.BackendPid),
                        gatewayExitCode = _process is { HasExited: true } exitProcess ? (int?)exitProcess.ExitCode : null
                    });
                    return;
                }
                _log.Warn("gateway-http-shutdown-rejected", new { statusCode = (int)response.StatusCode, gatewayPid = Session.GatewayPid });
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                _log.Warn("gateway-http-shutdown-failed", new { type = ex.GetType().Name, gatewayPid = Session.GatewayPid });
            }
        }

        try
        {
            await ShutdownPipeClient.RequestAsync(Session, Session.Credentials?.ShutdownSecret, _options.ShutdownTimeout, _log);
        }
        catch (Exception ex)
        {
            // Never kill the gateway from UI shutdown. Failure is explicit and operator-diagnosable.
            _log.Error("shutdown-request-failed", ex, new { gatewayPid = Session.GatewayPid, backendPid = Session.BackendPid });
            return;
        }
        if (_process is not null)
        {
            var exited = await Task.WhenAny(_process.WaitForExitAsync(), Task.Delay(_options.ShutdownTimeout));
            if (!_process.HasExited)
                _log.Warn("shutdown-confirmation-timeout", new { gatewayPid = Session.GatewayPid });
        }
        else
        {
            var deadline = DateTime.UtcNow + _options.ShutdownTimeout;
            while (ProcessIsAlive(Session.GatewayPid) && DateTime.UtcNow < deadline) await Task.Delay(100);
            if (ProcessIsAlive(Session.GatewayPid)) _log.Warn("adopted-gateway-shutdown-timeout", new { gatewayPid = Session.GatewayPid });
        }
        _log.Info("gateway-exit-observed", new
        {
            gatewayAlive = IsRunning,
            backendAlive = ProcessIsAlive(Session.BackendPid),
            gatewayExitCode = _process is { HasExited: true } pipeExitProcess ? (int?)pipeExitProcess.ExitCode : null
        });
    }

    public void LogCrashIsolation() => _log.Warn("ui-abnormal-exit-gateway-left-running", new
    {
        gatewayPid = GatewayPid,
        gatewayAlive = IsRunning,
        backendPid = Session?.BackendPid,
        note = "UI abnormal exit never sends shutdown and never kills the gateway."
    });

    public static bool ProcessIsAlive(int pid)
    {
        try { using var process = Process.GetProcessById(pid); return !process.HasExited; }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
    }

    private void AppendGatewayOutput(string? line)
    {
        if (line is null || _gatewayLogPath is null) return;
        try { File.AppendAllText(_gatewayLogPath, $"{DateTimeOffset.Now:O} {line}{Environment.NewLine}"); }
        catch (IOException) { }
    }

    private static string FindNode()
    {
        var path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var directory in path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            foreach (var name in new[] { "node.exe", "node" })
            {
                var candidate = Path.Combine(directory, name);
                if (File.Exists(candidate)) return candidate;
            }
        }
        throw new FileNotFoundException("PATH 中找不到 Node.js；桌面壳不会改写全局环境。");
    }

    public void Dispose()
    {
        _stopping = true;
        _monitorTimer.Dispose();
        _restartLock.Dispose();
        _http.Dispose();
        _process?.Dispose();
    }
}
