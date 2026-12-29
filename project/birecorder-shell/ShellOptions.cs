using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed class ShellOptions
{
    public bool SelfTest { get; private init; }
    public bool RealGatewaySelftest { get; private init; }
    public bool InjectWebViewInitFailure { get; private init; }
    public required string RuntimeDir { get; init; }
    public required string LogDir { get; init; }
    public required string GatewayScript { get; init; }
    public required string UiStaticRoot { get; init; }
    public string? NodePath { get; init; }
    public string? CliDll { get; init; }
    public string? DotnetPath { get; init; }
    public List<string> CliArgs { get; init; } = [];
    public required string ResultsPath { get; init; }
    public TimeSpan StartupTimeout { get; private init; } = TimeSpan.FromSeconds(45);
    public TimeSpan ShutdownTimeout { get; private init; } = TimeSpan.FromSeconds(20);

    public static ShellOptions Parse(string[] args)
    {
        string? runtimeDir = null, logDir = null, gatewayScript = null, resultsPath = null, dataDir = null;
        string? nodePath = null, cliDll = null, dotnetPath = null;
        var cliArgs = new List<string>();
        var selfTest = false;
        var realGatewaySelftest = false;
        var injectFailure = false;
        var startupTimeout = 45;
        var shutdownTimeout = 20;
        for (var i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--selftest": selfTest = true; break;
                case "--selftest-real-gateway": selfTest = true; realGatewaySelftest = true; break;
                case "--selftest-fail-webview": injectFailure = true; break;
                case "--runtime-dir": runtimeDir = NextValue(args, ref i); break;
                case "--data-dir": dataDir = NextValue(args, ref i); break;
                case "--log-dir": logDir = NextValue(args, ref i); break;
                case "--gateway-script": gatewayScript = NextValue(args, ref i); break;
                case "--node": nodePath = NextValue(args, ref i); break;
                case "--cli": cliDll = NextValue(args, ref i); break;
                case "--dotnet": dotnetPath = NextValue(args, ref i); break;
                case "--cli-arg":
                    if (++i >= args.Length) throw new ArgumentException("--cli-arg 缺少值。");
                    cliArgs.Add(args[i]);
                    break;
                case "--selftest-results": resultsPath = NextValue(args, ref i); break;
                case "--startup-timeout": startupTimeout = int.Parse(NextValue(args, ref i)); break;
                case "--shutdown-timeout": shutdownTimeout = int.Parse(NextValue(args, ref i)); break;
                case "--help" or "-h": throw new HelpRequestedException();
                default: throw new ArgumentException($"未知参数：{args[i]}");
            }
        }
        if (injectFailure && !selfTest) throw new ArgumentException("--selftest-fail-webview 只能与 --selftest 一起使用。");
        if (startupTimeout is < 5 or > 300) throw new ArgumentOutOfRangeException(nameof(startupTimeout));
        if (shutdownTimeout is < 2 or > 120) throw new ArgumentOutOfRangeException(nameof(shutdownTimeout));

        var shellRoot = FindShellRoot();
        var projectRoot = FindProjectRoot();
        var isPortable = File.Exists(Path.Combine(shellRoot, "portable.flag"));
        if (isPortable && dataDir is not null && runtimeDir is not null)
            throw new ArgumentException("--data-dir 与 --runtime-dir 不能同时使用。");
        if (!isPortable && dataDir is not null)
        {
            runtimeDir = Path.Combine(dataDir, "runtime");
            logDir ??= Path.Combine(dataDir, "logs");
        }
        if (isPortable && !selfTest && runtimeDir is null)
        {
            var dataRoot = dataDir is not null
                ? Path.GetFullPath(dataDir)
                : ReadPortableDataDir(shellRoot)
                    ?? (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("BILIRECORDER_PORTABLE_DATA_DIR"))
                        ? null
                        : Path.GetFullPath(Environment.GetEnvironmentVariable("BILIRECORDER_PORTABLE_DATA_DIR")!))
                    ?? DefaultPortableDataRoot(shellRoot);
            runtimeDir = Path.Combine(dataRoot, "runtime");
            logDir ??= Path.Combine(dataRoot, "logs");
        }
        runtimeDir = Path.GetFullPath(runtimeDir ?? Path.Combine(shellRoot, ".runtime", selfTest ? $"selftest-{DateTime.Now:yyyyMMdd-HHmmss}-{Environment.ProcessId}" : "manual"));
        logDir = Path.GetFullPath(logDir ?? (projectRoot is not null && !isPortable
            ? Path.Combine(projectRoot, "research", "stage-2", "logs")
            : Path.Combine(runtimeDir, "logs")));
        var packageRoot = isPortable ? shellRoot : Path.GetFullPath(Path.Combine(shellRoot, ".."));
        if (!File.Exists(Path.Combine(packageRoot, "birecorder-gateway", "gateway.js")) && File.Exists(Path.Combine(shellRoot, "birecorder-gateway", "gateway.js")))
            packageRoot = shellRoot;
        var packagedGateway = Path.Combine(packageRoot, "birecorder-gateway", "gateway.js");
        var packagedUi = Path.Combine(packageRoot, "birecorder-ui", "dist-gateway");
        if (gatewayScript is null)
        {
            gatewayScript = selfTest && !realGatewaySelftest
                ? Path.Combine(AppContext.BaseDirectory, "MockGateway.exe")
                : File.Exists(packagedGateway)
                    ? packagedGateway
                    : projectRoot is not null
                        ? Path.Combine(projectRoot, "project", "birecorder-gateway", "gateway.js")
                        : packagedGateway;
        }
        gatewayScript = Path.GetFullPath(gatewayScript);
        resultsPath = Path.GetFullPath(resultsPath ?? Path.Combine(runtimeDir, selfTest ? "shell-selftest.json" : "shell-last-run.json"));
        var packagedNode = Path.Combine(packageRoot, "runtime", "node.exe");
        var packagedCli = Path.Combine(packageRoot, "backend", "BililiveRecorder.Cli.dll");
        var packagedDotnet = Path.Combine(packageRoot, "runtime", "dotnet.exe");
        if (nodePath is null && File.Exists(packagedNode)) nodePath = packagedNode;
        if (cliDll is null && File.Exists(packagedCli)) cliDll = packagedCli;
        if (dotnetPath is null && File.Exists(packagedDotnet)) dotnetPath = packagedDotnet;
        return new ShellOptions
        {
            SelfTest = selfTest,
            RealGatewaySelftest = realGatewaySelftest,
            InjectWebViewInitFailure = injectFailure,
            RuntimeDir = runtimeDir,
            LogDir = logDir,
            GatewayScript = gatewayScript,
            UiStaticRoot = Path.GetFullPath(File.Exists(Path.Combine(packagedUi, "index.html"))
                ? packagedUi
                : projectRoot is not null
                    ? Path.Combine(projectRoot, "project", "birecorder-ui", "dist-gateway")
                    : packagedUi),
            NodePath = nodePath is null ? null : Path.GetFullPath(nodePath),
            CliDll = cliDll is null ? null : Path.GetFullPath(cliDll),
            DotnetPath = dotnetPath is null ? null : Path.GetFullPath(dotnetPath),
            CliArgs = cliArgs,
            ResultsPath = resultsPath,
            StartupTimeout = TimeSpan.FromSeconds(startupTimeout),
            ShutdownTimeout = TimeSpan.FromSeconds(shutdownTimeout)
        };
    }

    public string InstanceKey
    {
        get
        {
            var canonical = Path.TrimEndingDirectorySeparator(RuntimeDir).ToUpperInvariant();
            return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)))[..24];
        }
    }

    public static string Usage => """
        BiliRecorder 阶段 2 WebView2 桌面壳
        用法：BiliRecorder.Shell.exe [--runtime-dir <目录>] [--data-dir <目录>] [--log-dir <目录>]
             [--gateway-script <gateway.js>] [--node <node.exe>] [--cli <dll>] [--dotnet <exe>]
             [--cli-arg <arg>]... [--selftest] [--selftest-real-gateway]
             [--selftest-results <JSON>] [--startup-timeout <秒>] [--shutdown-timeout <秒>]

        普通启动默认读取 project/birecorder-gateway/gateway.js，并服务 project/birecorder-ui/dist-gateway。
        --selftest 默认使用同目录独立 .NET mock 网关；不会访问真实直播服务。
        网关会话：runtime-dir/gateway-session.json，字段 origin、gatewayPid、backendPid、shutdownPipe。
        关闭窗口默认隐藏到托盘；可在页面发送 shell:settings 调整 closeToTray/minimizeToTray。
        页面桥接：shell:minimize、shell:maximize、shell:close、shell:settings、shell:ready、shell:state。
        窗口边界与托盘策略保存在 runtime-dir/shell-state.json；托盘“退出”通过 shutdownPipe 发送一行 JSON：
        {"action":"shutdown","source":"desktop-shell","requestId":"<GUID>"}
        """;

    private static string? ReadPortableDataDir(string shellRoot)
    {
        var configPath = Path.Combine(shellRoot, "portable-config.json");
        if (!File.Exists(configPath)) return null;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(configPath));
            if (doc.RootElement.TryGetProperty("dataDir", out var value) && value.ValueKind == JsonValueKind.String)
            {
                var configured = value.GetString();
                if (!string.IsNullOrWhiteSpace(configured))
                    return Path.GetFullPath(Path.IsPathRooted(configured) ? configured : Path.Combine(shellRoot, configured));
            }
        }
        catch (JsonException) { }
        return null;
    }

    private static string DefaultPortableDataRoot(string shellRoot)
    {
        var localData = Path.Combine(shellRoot, "data");
        try
        {
            Directory.CreateDirectory(localData);
            var probe = Path.Combine(localData, $".write-probe-{Environment.ProcessId}");
            File.WriteAllText(probe, "ok");
            File.Delete(probe);
            return localData;
        }
        catch (Exception)
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var fallback = Path.Combine(localAppData, "BiliRecorder", "Portable-0.8.3", "data");
            var legacyFallback = Path.Combine(localAppData, "BiliRecorder", "Portable-0.8.2", "data");
            if (!Directory.Exists(fallback) && Directory.Exists(legacyFallback)) fallback = legacyFallback;
            Directory.CreateDirectory(fallback);
            return fallback;
        }
    }

    private static string NextValue(string[] args, ref int index)
    {
        if (++index >= args.Length) throw new ArgumentException($"参数 {args[index - 1]} 缺少值。");
        return args[index];
    }

    private static string FindShellRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "BiliRecorder.Shell.csproj"))) return dir.FullName;
        return AppContext.BaseDirectory;
    }

    public static string? FindProjectRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "AGENTS.md")) && Directory.Exists(Path.Combine(dir.FullName, "project"))) return dir.FullName;
        return null;
    }
}

internal sealed class HelpRequestedException : Exception;
