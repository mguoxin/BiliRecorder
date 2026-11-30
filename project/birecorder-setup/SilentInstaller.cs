using System.Text;

namespace BiliRecorder.Setup;

internal static class SilentInstaller
{
    public static int Run(string[] args)
    {
        var logPath = Path.Combine(Path.GetTempPath(), "BiliRecorder-Setup-silent.log");
        using var writer = new StreamWriter(logPath, append: false, encoding: new UTF8Encoding(false)) { AutoFlush = true };
        void Log(string message)
        {
            var line = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}";
            writer.WriteLine(line);
            Console.WriteLine(line);
        }

        try
        {
            var installRoot = GetValue(args, "install") ?? InstallerService.DefaultInstallRoot;
            var dataDir = GetValue(args, "data") ?? InstallerService.DefaultDataDir;
            var shortcutRoot = GetValue(args, "shortcuts") ?? InstallerService.DefaultShortcutRoot;
            var desktopDir = GetValue(args, "desktop") ?? InstallerService.DefaultDesktopShortcutDir;
            var progress = new InlineProgress(Log);
            using var service = new InstallerService();
            service.ExtractEmbeddedPackage(progress);
            service.EnsureWebView2Async(progress).GetAwaiter().GetResult();
            var exitCode = service.RunInstallAsync(installRoot, dataDir, shortcutRoot, desktopDir, progress,
                args.Any(arg => arg.Equals("/noregister", StringComparison.OrdinalIgnoreCase))).GetAwaiter().GetResult();
            if (exitCode != 0) throw new InvalidOperationException($"安装脚本返回退出码 {exitCode}。");
            if (!args.Any(arg => arg.Equals("/nolaunch", StringComparison.OrdinalIgnoreCase)))
                InstallerService.LaunchInstalled(installRoot, dataDir);
            Log("BiliRecorder 0.5.1 安装完成。");
            return 0;
        }
        catch (Exception ex)
        {
            Log("安装失败：" + ex);
            return 1;
        }
    }

    private static string? GetValue(string[] args, string name)
    {
        var prefix = "/" + name + "=";
        return args.FirstOrDefault(arg => arg.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))?[prefix.Length..];
    }
}

internal sealed class InlineProgress : IProgress<string>
{
    private readonly Action<string> _report;
    public InlineProgress(Action<string> report) => _report = report;
    public void Report(string value) => _report(value);
}
