using System.Text.Json;

namespace BiliRecorder.Shell;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        Application.ThreadException += (_, e) => Console.Error.WriteLine($"UI thread exception: {e.Exception}");

        ShellOptions? options = null;
        ShellLog? log = null;
        SingleInstance? singleInstance = null;
        GatewayProcess? gateway = null;
        MainForm? form = null;
        var normalExit = false;
        var exitCode = 0;
        try
        {
            options = ShellOptions.Parse(args);
            if (!options.SelfTest)
            {
                try { Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString(); }
                catch (Exception)
                {
                    MessageBox.Show(
                        "未检测到 Microsoft Edge WebView2 Runtime。\n\nBiliRecorder 使用系统 WebView2 Runtime 显示界面。请安装 Microsoft Edge WebView2 Evergreen Runtime 后重新启动：\nhttps://developer.microsoft.com/microsoft-edge/webview2/\n\n下载页面中的“Evergreen Bootstrapper”或“常青版引导程序”即可。",
                        "BiliRecorder - 缺少 WebView2 Runtime", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return 2;
                }
            }
            Directory.CreateDirectory(options.RuntimeDir);
            log = new ShellLog(options.LogDir);
            log.Info("shell-starting", new
            {
                runtimeDir = options.RuntimeDir,
                logDir = options.LogDir,
                gatewayScript = options.GatewayScript,
                selftest = options.SelfTest,
                staThreadId = Environment.CurrentManagedThreadId,
                apartmentState = Thread.CurrentThread.GetApartmentState().ToString(),
                os = Environment.OSVersion.ToString(),
                framework = Environment.Version.ToString(),
                webView2Sdk = "1.0.4370.26"
            });
            singleInstance = new SingleInstance(options.RuntimeDir, options.InstanceKey, log);
            gateway = new GatewayProcess(options, log);
            // Keep the WinForms message loop and the first WebView2 initialization on this STA thread.
            gateway.StartAsync().GetAwaiter().GetResult();
            form = new MainForm(options, log, gateway);
            singleInstance.Listen(form.RequestRestoreFromTray);
            if (options.SelfTest)
            {
                var runner = new SelfTestRunner(options, log, gateway, form);
                form.Shown += async (_, _) =>
                {
                    try { await runner.RunAsync(); }
                    catch (Exception ex) { log.Error("selftest-runner-unhandled", ex); form.RequestExit(); }
                };
            }
            Application.Run(form);
            normalExit = form.AllowExit;
        }
        catch (DuplicateInstanceException)
        {
            exitCode = 0;
        }
        catch (HelpRequestedException)
        {
            Console.WriteLine(ShellOptions.Usage);
        }
        catch (Exception ex)
        {
            exitCode = 1;
            log?.Error("shell-fatal", ex, new { gatewayPid = gateway?.GatewayPid, gatewayLeftRunning = gateway?.IsRunning == true });
            if (options is not null && !options.SelfTest)
                MessageBox.Show($"桌面壳启动失败：{ex.Message}\n\n本地网关未被强杀。请查看日志：{log?.Path}", "BiliRecorder", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            form?.Dispose();
            if (gateway is not null)
            {
                if (normalExit) gateway.ShutdownAsync().GetAwaiter().GetResult();
                else gateway.LogCrashIsolation(); // Abnormal UI exit never sends shutdown or kills the gateway.
            }
            singleInstance?.Release();
            if (options?.SelfTest == true && exitCode == 0)
            {
                try
                {
                    using var document = JsonDocument.Parse(File.ReadAllText(options.ResultsPath));
                    exitCode = document.RootElement.GetProperty("status").GetString() == "PASS" ? 0 : 1;
                }
                catch (Exception ex) { log?.Error("selftest-result-read-failed", ex); exitCode = 1; }
            }
            log?.Info("shell-stopped", new { normalExit, exitCode, gatewayPid = gateway?.GatewayPid });
            gateway?.Dispose();
            log?.Dispose();
        }
        return exitCode;
    }
}
