using System.Text;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed class ShellLog : IDisposable
{
    private readonly string _path;
    private readonly object _sync = new();
    private readonly StreamWriter _writer;

    public ShellLog(string logDir)
    {
        Directory.CreateDirectory(logDir);
        _path = System.IO.Path.Combine(logDir, $"shell-ux-{DateTime.Now:yyyyMMdd-HHmmss}-{Environment.ProcessId}.log");
        _writer = new StreamWriter(_path, true, new UTF8Encoding(false)) { AutoFlush = true };
        Info("shell-log-open", new { shellPid = Environment.ProcessId, logPath = _path });
    }

    public string Path => _path;

    public void Info(string state, object? data = null) => Write("INFO", state, data, null);
    public void Warn(string state, object? data = null) => Write("WARN", state, data, null);
    public void Error(string state, Exception exception, object? data = null) => Write("ERROR", state, data, exception);

    private void Write(string level, string state, object? data, Exception? exception)
    {
        var entry = new
        {
            time = DateTimeOffset.Now.ToString("O"),
            level,
            shellPid = Environment.ProcessId,
            state,
            data,
            error = exception is null ? null : new { type = exception.GetType().Name, message = exception.Message }
        };
        lock (_sync)
        {
            try { _writer.WriteLine(JsonSerializer.Serialize(entry)); }
            catch (IOException) { /* Logging must never take down the UI or gateway. */ }
        }
    }

    public void Dispose()
    {
        Info("shell-log-close");
        lock (_sync) _writer.Dispose();
    }
}
