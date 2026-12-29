using System.Text;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed class SingleInstance : IDisposable
{
    private readonly Mutex _mutex;
    private readonly string _pidPath;
    private readonly string _mutexName;
    private readonly string _activateEventName;
    private readonly ShellLog _log;
    private EventWaitHandle? _activateEvent;
    private RegisteredWaitHandle? _activateRegistration;
    private bool _owned;

    public SingleInstance(string runtimeDir, string instanceKey, ShellLog log)
    {
        _log = log;
        _pidPath = Path.Combine(runtimeDir, "shell.pid");
        _mutexName = $@"Global\BiliRecorder.Shell.{instanceKey}";
        _activateEventName = $@"Global\BiliRecorder.Shell.{instanceKey}.Activate";
        _mutex = new Mutex(false, _mutexName, out _owned);
        if (!_owned)
        {
            ActivateExisting(instanceKey);
            throw new DuplicateInstanceException();
        }
        try
        {
            _activateEvent = new EventWaitHandle(false, EventResetMode.AutoReset, _activateEventName);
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

    private void ActivateExisting(string instanceKey)
    {
        try
        {
            using var activate = EventWaitHandle.OpenExisting(_activateEventName);
            var signaled = activate.Set();
            _log.Info("duplicate-shell-activation-signaled", new { instanceKey, signaled });
        }
        catch (Exception ex) when (ex is WaitHandleCannotBeOpenedException or IOException or UnauthorizedAccessException)
        {
            _log.Warn("duplicate-shell-activation-failed", new { instanceKey, type = ex.GetType().Name, message = ex.Message });
        }
        _log.Info("duplicate-shell-rejected", new { instanceKey, mutex = _mutexName, pidFile = _pidPath });
    }

    // The duplicate process sets a named event instead of touching the owner's window directly
    // (different process / potentially hidden tray window). The owning shell restores itself.
    public void Listen(Action onActivate)
    {
        if (_activateEvent is null) throw new InvalidOperationException("SingleInstance 尚未取得所有权。");
        _activateRegistration = ThreadPool.RegisterWaitForSingleObject(
            _activateEvent,
            (_, timedOut) =>
            {
                if (timedOut) return;
                try
                {
                    _log.Info("duplicate-shell-activation-received");
                    onActivate();
                }
                catch (Exception ex)
                {
                    _log.Warn("duplicate-shell-activation-handler-failed", new { type = ex.GetType().Name, message = ex.Message });
                }
            },
            null, Timeout.Infinite, executeOnlyOnce: false);
    }

    public void Release()
    {
        if (!_owned) return;
        try { _activateRegistration?.Unregister(null); _activateRegistration = null; } catch { }
        try { _activateEvent?.Dispose(); _activateEvent = null; } catch { }
        try { File.Delete(_pidPath); }
        catch (Exception ex) { _log.Warn("shell-pid-cleanup-failed", new { path = _pidPath, message = ex.Message }); }
        _owned = false;
        _mutex.Dispose();
    }

    public void Dispose() => Release();
}

internal sealed class DuplicateInstanceException : Exception;
