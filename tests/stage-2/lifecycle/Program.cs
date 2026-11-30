using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

if (args.Length < 5 || args[0] != "host")
{
    Console.Error.WriteLine("Usage: CtrlSignal host <control-prefix> <stdout-log> <stderr-log> -- <dotnet> <cli-dll> [cli args...]");
    return 2;
}

if (!OperatingSystem.IsWindows())
{
    Console.Error.WriteLine("Console host helper is Windows-only.");
    return 3;
}

var controlPrefix = Path.GetFullPath(args[1]);
var stdoutLog = Path.GetFullPath(args[2]);
var stderrLog = Path.GetFullPath(args[3]);
if (args[4] != "--" || args.Length < 7)
{
    Console.Error.WriteLine("Missing -- command separator or CLI command.");
    return 2;
}

Directory.CreateDirectory(Path.GetDirectoryName(controlPrefix)!);
Directory.CreateDirectory(Path.GetDirectoryName(stdoutLog)!);
Directory.CreateDirectory(Path.GetDirectoryName(stderrLog)!);

// This private console contains only this host and its CLI child. The host
// ignores console control events; the child receives CTRL_BREAK and executes
// its normal Console.CancelKeyPress shutdown path.
if (!AllocConsole())
{
    Console.Error.WriteLine($"AllocConsole failed: {Marshal.GetLastWin32Error()}");
    return 4;
}
ShowWindow(GetConsoleWindow(), 0); // SW_HIDE
SetConsoleCtrlHandler(Native.IgnoreConsoleControl, true);

var startInfo = new ProcessStartInfo
{
    FileName = args[5],
    UseShellExecute = false,
    CreateNoWindow = false,
    RedirectStandardOutput = true,
    RedirectStandardError = true,
    WorkingDirectory = Directory.GetCurrentDirectory(),
};
for (var i = 6; i < args.Length; i++) startInfo.ArgumentList.Add(args[i]);

using var child = new Process { StartInfo = startInfo };
if (!child.Start())
{
    Console.Error.WriteLine("Failed to start CLI child.");
    return 5;
}

var pidFile = controlPrefix + ".pid.json";
var signalFile = controlPrefix + ".signal";
var signalResultFile = controlPrefix + "-signal.json";
var exitFile = controlPrefix + ".exit.json";
File.WriteAllText(pidFile, JsonSerializer.Serialize(new { pid = child.Id, startedAt = DateTimeOffset.UtcNow }));

using var stdout = new FileStream(stdoutLog, FileMode.Create, FileAccess.Write, FileShare.ReadWrite);
using var stderr = new FileStream(stderrLog, FileMode.Create, FileAccess.Write, FileShare.ReadWrite);
var stdoutPump = child.StandardOutput.BaseStream.CopyToAsync(stdout);
var stderrPump = child.StandardError.BaseStream.CopyToAsync(stderr);

var signalSent = false;
while (!child.HasExited && !File.Exists(signalFile))
{
    await Task.Delay(100).ConfigureAwait(false);
}

if (!child.HasExited && File.Exists(signalFile))
{
    var sent = GenerateConsoleCtrlEvent(1u, 0u); // CTRL_BREAK_EVENT to private console
    File.WriteAllText(signalResultFile, JsonSerializer.Serialize(new
    {
        pid = child.Id,
        eventName = "CTRL_BREAK_EVENT",
        sent,
        win32Error = sent ? 0 : Marshal.GetLastWin32Error(),
        sentAt = DateTimeOffset.UtcNow,
    }));
    signalSent = sent;
}

using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
try
{
    await child.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
}
catch (OperationCanceledException)
{
    child.Kill(entireProcessTree: true);
    await child.WaitForExitAsync().ConfigureAwait(false);
}

await Task.WhenAll(stdoutPump, stderrPump).ConfigureAwait(false);
File.WriteAllText(exitFile, JsonSerializer.Serialize(new
{
    pid = child.Id,
    exitCode = child.ExitCode,
    signalSent,
    exitedAt = DateTimeOffset.UtcNow,
}));

return child.ExitCode;

[DllImport("kernel32.dll", SetLastError = true)]
static extern bool AllocConsole();

[DllImport("kernel32.dll", SetLastError = true)]
static extern IntPtr GetConsoleWindow();

[DllImport("user32.dll", SetLastError = true)]
static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

[DllImport("kernel32.dll", SetLastError = true)]
static extern bool SetConsoleCtrlHandler(ConsoleCtrlHandler handlerRoutine, bool add);

[DllImport("kernel32.dll", SetLastError = true)]
static extern bool GenerateConsoleCtrlEvent(uint dwCtrlEvent, uint dwProcessGroupId);

[UnmanagedFunctionPointer(CallingConvention.Winapi)]
delegate bool ConsoleCtrlHandler(uint ctrlType);

internal static class Native
{
    internal static readonly ConsoleCtrlHandler IgnoreConsoleControl = _ => true;
}
