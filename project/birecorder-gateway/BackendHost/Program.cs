using System.ComponentModel;
using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

if (!OperatingSystem.IsWindows())
{
    Console.Error.WriteLine("BackendHost is Windows-only.");
    return 3;
}

if (args.Length == 1 && args[0] is "file-open" or "file-recycle" or "file-play" or "file-closed-check")
{
    return await FileOperations.RunAsync(args[0]).ConfigureAwait(false);
}

if (args.Length == 1 && args[0] is "credential-protect" or "credential-unprotect")
{
    try
    {
        var input = await ReadCredentialInputAsync().ConfigureAwait(false);
        var output = args[0] == "credential-protect"
            ? ProtectForCurrentUser(input)
            : UnprotectForCurrentUser(Convert.FromBase64String(Encoding.UTF8.GetString(input).Trim()));
        if (args[0] == "credential-protect") Console.Out.Write(Convert.ToBase64String(output));
        else Console.Out.Write(Encoding.UTF8.GetString(output));
        return 0;
    }
    catch (Exception ex) when (ex is CryptographicException or InvalidDataException or FormatException or ArgumentException)
    {
        Console.Error.WriteLine($"Credential operation failed: {ex.GetType().Name}: {ex.Message}");
        return 2;
    }
}

if (args.Length < 8 || args[0] != "host")
{
    Console.Error.WriteLine("Usage: BackendHost host <gatewayPid> <shutdownPipe> <eventLog> <stdoutLog> <stderrLog> -- <dotnet> <cliDll> [cli args...]");
    Console.Error.WriteLine("       BackendHost file-open|file-recycle < { \"path\": \"C:\\\\...\", \"root\": \"C:\\\\...\" }");
    Console.Error.WriteLine("The shutdown pipe secret is read from the first stdin line and is never written to disk or argv.");
    return 2;
}

if (!int.TryParse(args[1], out var gatewayPid) || gatewayPid <= 0 || args[6] != "--")
{
    Console.Error.WriteLine("Invalid gateway PID or missing -- separator.");
    return 2;
}

var shutdownPipe = args[2];
var eventLog = Path.GetFullPath(args[3]);
var stdoutLog = Path.GetFullPath(args[4]);
var stderrLog = Path.GetFullPath(args[5]);
if (!shutdownPipe.StartsWith(@"\\.\pipe\", StringComparison.OrdinalIgnoreCase))
{
    Console.Error.WriteLine("Shutdown endpoint must be a Windows named pipe.");
    return 2;
}

Directory.CreateDirectory(Path.GetDirectoryName(eventLog)!);
Directory.CreateDirectory(Path.GetDirectoryName(stdoutLog)!);
Directory.CreateDirectory(Path.GetDirectoryName(stderrLog)!);
AppDomain.CurrentDomain.UnhandledException += (_, eventArgs) =>
{
    try
    {
        var exception = eventArgs.ExceptionObject as Exception;
        File.AppendAllText(eventLog, JsonSerializer.Serialize(new
        {
            time = DateTimeOffset.UtcNow.ToString("O"),
            hostPid = Environment.ProcessId,
            name = "fatal-unhandled-exception",
            type = exception?.GetType().Name ?? "Unknown",
            message = "Exception details omitted from event log.",
        }) + Environment.NewLine);
    }
    catch { }
};

using var stdin = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
using var readSecret = new CancellationTokenSource(TimeSpan.FromSeconds(10));
string? secretLine;
try
{
    secretLine = await stdin.ReadLineAsync(readSecret.Token).ConfigureAwait(false);
}
catch (OperationCanceledException)
{
    Console.Error.WriteLine("Timed out waiting for the in-memory shutdown secret.");
    return 2;
}
string? shutdownSecret = null;
try
{
    using var document = JsonDocument.Parse(secretLine ?? string.Empty);
    shutdownSecret = document.RootElement.TryGetProperty("shutdownSecret", out var value)
        ? value.GetString() : null;
}
catch (JsonException)
{
    Console.Error.WriteLine("Invalid shutdown control message.");
    return 2;
}
if (string.IsNullOrWhiteSpace(shutdownSecret) || shutdownSecret.Length > 256)
{
    Console.Error.WriteLine("Missing or invalid shutdown secret.");
    return 2;
}

// A private console is required so CTRL_BREAK reaches only this CLI child,
// never the desktop shell, gateway, or unrelated processes in the user's console.
// Detach from any inherited console before allocating the private one.
_ = FreeConsole();
var privateConsole = AllocConsole();
if (privateConsole)
{
    _ = ShowWindow(GetConsoleWindow(), 0);
    if (!SetConsoleCtrlHandler(IgnoreConsoleControl, true))
    {
        Console.Error.WriteLine($"SetConsoleCtrlHandler failed: {Marshal.GetLastWin32Error()}");
        return 4;
    }
}
else
{
    // Session 0 / headless hosts may deny AllocConsole. Continuing without a
    // private console keeps recording available; the child runs without a
    // window and shutdown falls back to a bounded wait and process-tree kill.
    Event("console-unavailable", "win32Error", Marshal.GetLastWin32Error());
}

Process? gateway = null;
try
{
    gateway = Process.GetProcessById(gatewayPid);
    gateway.EnableRaisingEvents = true;
}
catch (ArgumentException)
{
    Event("gateway-missing", "requestedPid", gatewayPid);
    return 5;
}

var pipeName = shutdownPipe.Substring(@"\\.\pipe\".Length);
var job = CreateJobObject(IntPtr.Zero, null);
if (job == IntPtr.Zero)
{
    Event("job-create-failed", "win32Error", Marshal.GetLastWin32Error());
    return 5;
}

var startInfo = new ProcessStartInfo
{
    FileName = args[7],
    UseShellExecute = false,
    CreateNoWindow = !privateConsole,
    RedirectStandardOutput = true,
    RedirectStandardError = true,
    WorkingDirectory = Environment.CurrentDirectory,
};
for (var i = 8; i < args.Length; i++) startInfo.ArgumentList.Add(args[i]);

using var child = new Process { StartInfo = startInfo };
try
{
    if (!child.Start())
    {
        Event("child-start-failed");
        return 5;
    }
    var limits = new JobObjectExtendedLimitInformation
    {
        BasicLimitInformation = new IoBasicLimitInformation
        {
            LimitFlags = 0x00002000, // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        },
    };
    if (!SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf<JobObjectExtendedLimitInformation>()))
    {
        Event("job-configure-failed", "win32Error", Marshal.GetLastWin32Error());
        child.Kill(entireProcessTree: true);
        return 5;
    }
    if (!AssignProcessToJobObject(job, child.Handle))
    {
        Event("job-assign-failed", "win32Error", Marshal.GetLastWin32Error());
        child.Kill(entireProcessTree: true);
        return 5;
    }
}
catch (Exception ex) when (ex is InvalidOperationException or Win32Exception or NotSupportedException)
{
    Event("child-start-error", "errorCode", ex is Win32Exception win32 ? win32.NativeErrorCode : ex.HResult);
    return 5;
}

var stdoutPump = PumpLogAsync(child.StandardOutput, stdoutLog, (name, type) => Event(name, "type", type));
var stderrPump = PumpLogAsync(child.StandardError, stderrLog, (name, type) => Event(name, "type", type));

Event("child-start", "childPid", child.Id);
Console.Out.WriteLine(JsonSerializer.Serialize(new { type = "child-ready", pid = child.Id }));
Console.Out.Flush();

using var hostStop = new CancellationTokenSource();
var pipeTask = Task.Run(async () =>
{
    while (!hostStop.IsCancellationRequested)
    {
        try
        {
            using var connection = new NamedPipeServerStream(
                pipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous | PipeOptions.WriteThrough | PipeOptions.CurrentUserOnly);
            await connection.WaitForConnectionAsync(hostStop.Token).ConfigureAwait(false);
            using var readTimeout = CancellationTokenSource.CreateLinkedTokenSource(hostStop.Token);
            readTimeout.CancelAfter(TimeSpan.FromSeconds(10));
            var line = await ReadBoundedPipeLineAsync(connection, 512, readTimeout.Token).ConfigureAwait(false);
            var parts = (line ?? string.Empty).Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
            using var writer = new StreamWriter(connection, new UTF8Encoding(false), 1024, leaveOpen: true)
            {
                AutoFlush = true,
                NewLine = "\n",
            };
            if (parts.Length == 2 && parts[0] == "shutdown" &&
                CryptographicOperations.FixedTimeEquals(
                    Encoding.UTF8.GetBytes(parts[1]), Encoding.UTF8.GetBytes(shutdownSecret)))
            {
                await writer.WriteLineAsync("ok").ConfigureAwait(false);
                Event("shutdown-pipe-authorized");
                return "pipe-shutdown";
            }
            await writer.WriteLineAsync("rejected").ConfigureAwait(false);
            Event("shutdown-pipe-rejected");
            // A rejected or malformed local request must not terminate recording.
        }
        catch (OperationCanceledException) when (hostStop.IsCancellationRequested)
        {
            break;
        }
        catch (Exception ex) when (ex is IOException or InvalidDataException or TimeoutException)
        {
            Event("shutdown-pipe-error", "type", ex.GetType().Name);
            // Continue serving later valid shutdown requests.
        }
    }
    return "pipe-cancelled";
});

var gatewayExit = Task.Run(async () =>
{
    try
    {
        // Keep the original process handle; PID reuse must not make a dead
        // gateway look alive after its PID is reassigned.
        await gateway.WaitForExitAsync().ConfigureAwait(false);
        Event("gateway-exit-detected");
        return "gateway-exit";
    }
    catch (Exception ex)
    {
        Event("gateway-monitor-error", "type", ex.GetType().Name);
        return "gateway-exit";
    }
});
var childExit = Task.Run(async () =>
{
    await child.WaitForExitAsync().ConfigureAwait(false);
    return "backend-exit";
});

var completed = await Task.WhenAny(pipeTask, gatewayExit, childExit).ConfigureAwait(false);
string reason = completed == pipeTask ? await pipeTask.ConfigureAwait(false)
    : completed == gatewayExit ? await gatewayExit.ConfigureAwait(false)
    : await childExit.ConfigureAwait(false);
hostStop.Cancel();
await pipeTask.ConfigureAwait(false);

var signalSent = false;
var forced = false;
if (!child.HasExited && reason == "gateway-exit")
{
    // A crashed gateway cannot coordinate graceful shutdown. Record the reason
    // first, then terminate the complete backend process tree immediately.
    forced = true;
    Event("backend-force-kill", "reason", reason);
    try { child.Kill(entireProcessTree: true); }
    catch (InvalidOperationException) when (child.HasExited) { }
    await child.WaitForExitAsync().ConfigureAwait(false);
}
else if (!child.HasExited && reason != "pipe-rejected")
{
    if (privateConsole)
    {
        signalSent = GenerateConsoleCtrlEvent(1u, 0u); // CTRL_BREAK_EVENT
        Event("ctrl-break", "reason", reason, "signalSent", signalSent,
            "win32Error", signalSent ? 0 : Marshal.GetLastWin32Error());
    }
    else
    {
        Event("ctrl-break-unavailable", "reason", reason, "headless", true);
    }
}

using var gracefulTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(privateConsole ? 20 : 2));
if (!child.HasExited)
{
    try
    {
        await child.WaitForExitAsync(gracefulTimeout.Token).ConfigureAwait(false);
    }
    catch (OperationCanceledException)
    {
        forced = true;
        Event("backend-force-kill", "reason", reason);
        child.Kill(entireProcessTree: true);
        await child.WaitForExitAsync().ConfigureAwait(false);
    }
}

await Task.WhenAll(stdoutPump, stderrPump).ConfigureAwait(false);
Event("child-exit", "childPid", child.Id, "exitCode", child.ExitCode, "signalSent", signalSent, "forced", forced, "reason", reason);
CloseHandle(job);
return forced ? 124 : child.ExitCode;

void Event(string name, params object?[] values)
{
    var item = new Dictionary<string, object?>
    {
        ["time"] = DateTimeOffset.UtcNow.ToString("O"),
        ["hostPid"] = Environment.ProcessId,
        ["gatewayPid"] = gatewayPid,
        ["name"] = name,
    };
    for (var i = 0; i < values.Length; i += 2)
    {
        if (i + 1 < values.Length) item[values[i]?.ToString() ?? "value"] = values[i + 1];
    }
    lock (typeof(Program))
    {
        try { File.AppendAllText(eventLog, JsonSerializer.Serialize(item) + Environment.NewLine); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"BackendHost event log write failed: {ex.GetType().Name}");
        }
    }
}

internal static partial class Program
{
    private static async Task<byte[]> ReadCredentialInputAsync()
    {
        using var input = Console.OpenStandardInput();
        var buffer = new byte[65_537];
        var length = 0;
        while (length < buffer.Length)
        {
            var read = await input.ReadAsync(buffer.AsMemory(length), CancellationToken.None).ConfigureAwait(false);
            if (read == 0) break;
            length += read;
        }
        if (length > 65_536) throw new InvalidDataException("credential input too large");
        return buffer.AsMemory(0, length).ToArray();
    }

    [SupportedOSPlatform("windows")]
    private static byte[] ProtectForCurrentUser(byte[] plaintext)
        => ProtectedData.Protect(plaintext, Array.Empty<byte>(), DataProtectionScope.CurrentUser);

    [SupportedOSPlatform("windows")]
    private static byte[] UnprotectForCurrentUser(byte[] protectedBytes)
        => ProtectedData.Unprotect(protectedBytes, Array.Empty<byte>(), DataProtectionScope.CurrentUser);

    private static readonly Regex SecretAssignment = new(
        @"(?i)(cookie|set-cookie|sessdata|bili_jct|csrf|token|authorization|password|passwd|secret|credential)(\s*[=:]\s*)[^\s,;]+",
        RegexOptions.Compiled);
    private static readonly Regex BearerToken = new(
        @"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+", RegexOptions.Compiled);

    private static async Task PumpLogAsync(StreamReader source, string filePath, Action<string, string> logError)
    {
        StreamWriter? writer = null;
        var writeEnabled = true;
        try
        {
            while (true)
            {
                var line = await ReadBoundedLineAsync(source, 64 * 1024).ConfigureAwait(false);
                if (line is null) break;
                if (!writeEnabled) continue;
                try
                {
                    if (writer is null || writer.BaseStream.Length + line.Length > 5 * 1024 * 1024)
                    {
                        writer?.Dispose();
                        RotateLog(filePath);
                        writer = new StreamWriter(filePath, append: false, new UTF8Encoding(false)) { AutoFlush = true };
                    }
                    var safeLine = BearerToken.Replace(line, "Bearer [redacted]");
                    safeLine = SecretAssignment.Replace(safeLine, "$1$2[redacted]");
                    writer.WriteLine(safeLine);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    writeEnabled = false;
                    writer?.Dispose();
                    writer = null;
                    logError("log-pump-error", ex.GetType().Name);
                }
            }
        }
        finally { writer?.Dispose(); }
    }

    private static void RotateLog(string filePath)
    {
        for (var index = 2; index >= 1; index -= 1)
        {
            var older = filePath + "." + index;
            if (File.Exists(older)) File.Move(older, filePath + "." + (index + 1), true);
        }
        if (File.Exists(filePath)) File.Move(filePath, filePath + ".1", true);
    }

    private static async Task<string?> ReadBoundedLineAsync(StreamReader reader, int maxChars)
    {
        var buffer = new char[4096];
        var builder = new StringBuilder();
        var truncated = false;
        while (true)
        {
            var read = await reader.ReadAsync(buffer.AsMemory(0, buffer.Length)).ConfigureAwait(false);
            if (read == 0) return builder.Length == 0 ? null : builder.ToString();
            for (var i = 0; i < read; i += 1)
            {
                if (buffer[i] == '\n') return builder.ToString();
                if (truncated) continue;
                if (builder.Length < maxChars) builder.Append(buffer[i]);
                else
                {
                    builder.Append("…[truncated]");
                    truncated = true;
                }
            }
        }
    }

    internal static async Task<string?> ReadBoundedPipeLineAsync(Stream stream, int maxBytes, CancellationToken cancellationToken)
    {
        var buffer = new byte[maxBytes + 1];
        var length = 0;
        while (length < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(length), cancellationToken).ConfigureAwait(false);
            if (read == 0) return length == 0 ? null : Encoding.UTF8.GetString(buffer, 0, length);
            for (var i = 0; i < read; i += 1)
            {
                if (buffer[length + i] == (byte)'\n') return Encoding.UTF8.GetString(buffer, 0, length + i);
            }
            length += read;
            if (length > maxBytes) throw new InvalidDataException("shutdown pipe message too large");
        }
        throw new InvalidDataException("shutdown pipe message too large");
    }

    internal delegate bool ConsoleCtrlHandler(uint ctrlType);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool FreeConsole();

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool AllocConsole();

    [DllImport("kernel32.dll")]
    internal static extern IntPtr GetConsoleWindow();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool SetConsoleCtrlHandler(ConsoleCtrlHandler handlerRoutine, [MarshalAs(UnmanagedType.Bool)] bool add);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool GenerateConsoleCtrlEvent(uint dwCtrlEvent, uint dwProcessGroupId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    internal static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string? lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool SetInformationJobObject(IntPtr hJob, int jobObjectInfoClass, ref JobObjectExtendedLimitInformation lpJobObjectInfo, uint jobObjectInfoLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool CloseHandle(IntPtr hObject);

    internal static readonly ConsoleCtrlHandler IgnoreConsoleControl = _ => true;

    [StructLayout(LayoutKind.Sequential)]
    internal struct IoBasicLimitInformation
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct JobObjectExtendedLimitInformation
    {
        public IoBasicLimitInformation BasicLimitInformation;
        public IoCounters IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct IoCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }
}
