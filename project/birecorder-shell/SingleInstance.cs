using System.Text;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed class SingleInstance : IDisposable
{
    private readonly Mutex _mutex;
    private readonly string _pidPath;
    private readonly string _mutexName;
    private readonly ShellLog _log;
    private bool _owned;

    public SingleInstance(string runtimeDir, string instanceKey, ShellLog log)
    {
        _log = log;
        _pidPath = Path.Combine(runtimeDir, "shell.pid");
        _mutexName = $@"Global\BiliRecorder.Shell.{instanceKey}";
        _mutex = new Mutex(false, _mutexName, out _owned);
        if (!_owned)
        {
            _log.Info("duplicate-shell-rejected", new { instanceKey, mutex = _mutexName, pidFile = _pidPath });
            throw new DuplicateInstanceException();
        }
        try
        {
            var atomicPath = _pidPath + ".tmp-" + Environment.ProcessId;
            var json = JsonSerializer.Serialize(new { pid = Environment.ProcessId, startedUtc = DateTimeOffset.UtcNow, runtimeDir });
            File.WriteAllText(atomicPath, json, new UTF8Encoding(false));
            File.Move(atomicPath, _pidPath, true);
            _log.Info("single-instance-acquired", new { mutex = _mutexName, pidFile = _pidPath });
        }
        catch
        {
            _mutex.Dispose();
            throw;
        }
    }

    public void Release()
    {
        if (!_owned) return;
        try { File.Delete(_pidPath); }
        catch (Exception ex) { _log.Warn("shell-pid-cleanup-failed", new { path = _pidPath, message = ex.Message }); }
        _owned = false;
        _mutex.Dispose();
    }

    public void Dispose() => Release();
}

internal sealed class DuplicateInstanceException : Exception;
