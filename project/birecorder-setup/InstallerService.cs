using System.Diagnostics;
using System.IO.Compression;
using System.Text;
using Microsoft.Win32;

namespace BiliRecorder.Setup;

internal sealed class InstallerService : IDisposable
{
    private const string PackageMagic = "BRECSET1";
    private const int FooterLength = 16;
    private const string WebView2DownloadUrl = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    private string? _temporaryRoot;
    private string? _packageRoot;

    public string PackageRoot => _packageRoot ?? throw new InvalidOperationException("安装包尚未解压。");

    public static string DefaultInstallRoot =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BiliRecorder");

    public static string DefaultDataDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "BiliRecorder");

    public static string DefaultShortcutRoot =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Start Menu", "Programs", "BiliRecorder");

    public static string DefaultDesktopShortcutDir =>
        Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);

    public static InstalledState? ReadInstalledState(string? installRoot = null)
    {
        var root = installRoot ?? DefaultInstallRoot;
        var path = Path.Combine(root, "current.json");
        if (!File.Exists(path)) return null;
        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(File.ReadAllText(path));
            var rootElement = document.RootElement;
            return new InstalledState(
                ReadString(rootElement, "version"),
                ReadString(rootElement, "installRoot") ?? root,
                ReadString(rootElement, "dataDir") ?? DefaultDataDir);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Text.Json.JsonException)
        {
            return null;
        }
    }

    public string ExtractEmbeddedPackage(IProgress<string> progress)
    {
        var executable = Environment.ProcessPath ?? throw new InvalidOperationException("无法确定安装器路径。");
        _temporaryRoot = Path.Combine(Path.GetTempPath(), "BiliRecorder-Setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_temporaryRoot);
        var zipPath = Path.Combine(_temporaryRoot, "BiliRecorder-0.8.3-win-x64.zip");
        _packageRoot = Path.Combine(_temporaryRoot, "package");

        progress.Report("正在读取安装器内置数据…");
        using (var input = new FileStream(executable, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (input.Length < FooterLength) throw new InvalidDataException("安装器文件不完整。");
            input.Seek(-FooterLength, SeekOrigin.End);
            var footer = new byte[FooterLength];
            input.ReadExactly(footer);
            var magic = Encoding.ASCII.GetString(footer, 8, 8);
            if (!magic.Equals(PackageMagic, StringComparison.Ordinal)) throw new InvalidDataException("安装器缺少有效的内置安装包。");
            var payloadLength = BitConverter.ToInt64(footer, 0);
            var payloadOffset = input.Length - FooterLength - payloadLength;
            if (payloadLength <= 0 || payloadOffset < 0) throw new InvalidDataException("安装器内置安装包长度无效。");
            input.Seek(payloadOffset, SeekOrigin.Begin);
            using var output = new FileStream(zipPath, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            CopyExactly(input, output, payloadLength, progress);
        }

        progress.Report("正在解压 BiliRecorder 0.8.3…");
        ZipFile.ExtractToDirectory(zipPath, _packageRoot, overwriteFiles: true);
        if (!File.Exists(Path.Combine(_packageRoot, "install.ps1"))) throw new FileNotFoundException("安装包缺少 install.ps1。");
        var manifestPath = Path.Combine(_packageRoot, "manifest.json");
        if (!File.Exists(manifestPath)) throw new FileNotFoundException("安装包缺少 manifest.json。");
        using var manifest = System.Text.Json.JsonDocument.Parse(File.ReadAllText(manifestPath));
        var version = ReadString(manifest.RootElement, "version");
        if (version != "0.8.3") throw new InvalidDataException($"安装器内嵌版本不正确：{version}");
        return _packageRoot;
    }

    public static bool IsWebView2Installed()
    {
        var keys = new[]
        {
            @"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
            @"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
        };
        foreach (var hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64);
            foreach (var keyName in keys)
            {
                using var key = baseKey.OpenSubKey(keyName);
                if (key?.GetValue("pv") is string version && version.Split('.').Length == 4) return true;
            }
        }
        return false;
    }

    public async Task EnsureWebView2Async(IProgress<string> progress)
    {
        if (IsWebView2Installed())
        {
            progress.Report("已检测到 Microsoft Edge WebView2 Runtime。");
            return;
        }

        progress.Report("未检测到 WebView2 Runtime，正在下载官方安装器…");
        var bootstrapper = Path.Combine(Path.GetTempPath(), "MicrosoftEdgeWebView2Runtime-" + Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
            var bytes = await client.GetByteArrayAsync(WebView2DownloadUrl);
            await File.WriteAllBytesAsync(bootstrapper, bytes);
            progress.Report("正在安装 WebView2 Runtime…");
            var startInfo = new ProcessStartInfo(bootstrapper)
            {
                UseShellExecute = true,
                Verb = "runas",
                Arguments = "/silent /install /norestart"
            };
            using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("无法启动 WebView2 安装器。");
            await process.WaitForExitAsync();
            if (process.ExitCode != 0) throw new InvalidOperationException($"WebView2 安装失败，退出码 {process.ExitCode}。");
        }
        finally
        {
            if (File.Exists(bootstrapper)) File.Delete(bootstrapper);
        }

        if (!IsWebView2Installed()) throw new InvalidOperationException("WebView2 安装后仍未被检测到，请重启 Windows 后重试。");
        progress.Report("WebView2 Runtime 安装完成。");
    }

    public async Task<int> RunInstallAsync(
        string installRoot,
        string dataDir,
        string shortcutRoot,
        string desktopShortcutDir,
        IProgress<string> progress,
        bool noRegister = false)
    {
        var script = Path.Combine(PackageRoot, "install.ps1");
        var startInfo = new ProcessStartInfo("powershell.exe")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        // Let Windows PowerShell 5.1 load its own default module path; an inherited PowerShell 7 PSModulePath hides Get-FileHash.
        startInfo.Environment.Remove("PSModulePath");
        startInfo.ArgumentList.Add("-NoProfile");
        startInfo.ArgumentList.Add("-NonInteractive");
        startInfo.ArgumentList.Add("-ExecutionPolicy");
        startInfo.ArgumentList.Add("Bypass");
        startInfo.ArgumentList.Add("-File");
        startInfo.ArgumentList.Add(script);
        startInfo.ArgumentList.Add("-PackagePath");
        startInfo.ArgumentList.Add(PackageRoot);
        startInfo.ArgumentList.Add("-InstallRoot");
        startInfo.ArgumentList.Add(installRoot);
        startInfo.ArgumentList.Add("-DataDir");
        startInfo.ArgumentList.Add(dataDir);
        startInfo.ArgumentList.Add("-ShortcutRoot");
        startInfo.ArgumentList.Add(shortcutRoot);
        startInfo.ArgumentList.Add("-DesktopShortcutDir");
        startInfo.ArgumentList.Add(desktopShortcutDir);
        if (noRegister) startInfo.ArgumentList.Add("-NoRegister");

        using var process = new Process { StartInfo = startInfo };
        process.OutputDataReceived += (_, e) => { if (!string.IsNullOrWhiteSpace(e.Data)) progress.Report(e.Data); };
        process.ErrorDataReceived += (_, e) => { if (!string.IsNullOrWhiteSpace(e.Data)) progress.Report(e.Data); };
        progress.Report("正在安装 BiliRecorder…");
        process.Start();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        await process.WaitForExitAsync();
        return process.ExitCode;
    }

    public static bool IsInstalledProcessRunning(string installRoot)
    {
        var root = Path.GetFullPath(installRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        foreach (var process in Process.GetProcessesByName("birecorder-shell"))
        {
            try
            {
                var path = process.MainModule?.FileName;
                if (path is not null && path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return true;
            }
            catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
            {
            }
            finally
            {
                process.Dispose();
            }
        }
        return false;
    }

    public static void LaunchInstalled(string installRoot, string dataDir)
    {
        var state = ReadInstalledState(installRoot);
        var version = state?.Version ?? "0.8.3";
        var executable = Path.Combine(installRoot, "app", version, "birecorder-shell", "birecorder-shell.exe");
        if (!File.Exists(executable)) throw new FileNotFoundException("找不到已安装的 BiliRecorder 主程序。", executable);
        var startInfo = new ProcessStartInfo(executable)
        {
            UseShellExecute = true,
            WorkingDirectory = Path.GetDirectoryName(executable)
        };
        startInfo.ArgumentList.Add("--runtime-dir");
        startInfo.ArgumentList.Add(Path.Combine(dataDir, "runtime"));
        startInfo.ArgumentList.Add("--log-dir");
        startInfo.ArgumentList.Add(Path.Combine(dataDir, "logs"));
        Process.Start(startInfo);
    }

    private static string? ReadString(System.Text.Json.JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == System.Text.Json.JsonValueKind.String
            ? value.GetString()
            : null;

    private static void CopyExactly(Stream input, Stream output, long length, IProgress<string> progress)
    {
        var buffer = new byte[1024 * 1024];
        long total = 0;
        int read;
        while ((read = input.Read(buffer, 0, (int)Math.Min(buffer.Length, length - total))) > 0)
        {
            output.Write(buffer, 0, read);
            total += read;
            if (total % (16 * 1024 * 1024) < read)
                progress.Report($"正在读取内置安装包… {total / (1024 * 1024)} MB / {length / (1024 * 1024)} MB");
        }
        if (total != length) throw new EndOfStreamException("安装器内置数据不完整。");
    }

    public void Dispose()
    {
        if (_temporaryRoot is not null && Directory.Exists(_temporaryRoot))
        {
            try { Directory.Delete(_temporaryRoot, recursive: true); } catch { }
        }
    }
}

internal sealed record InstalledState(string? Version, string InstallRoot, string DataDir);
