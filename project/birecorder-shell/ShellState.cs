using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed record ShellSettings(bool CloseToTray = true, bool MinimizeToTray = false);

internal sealed record ShellWindowBounds(int Left, int Top, int Width, int Height)
{
    public bool IsUsable => Width is >= 640 and <= 16384 && Height is >= 400 and <= 16384 &&
        Left is >= -100000 and <= 100000 && Top is >= -100000 and <= 100000;
}

internal sealed class ShellStateStore
{
    public const int CurrentVersion = 1;
    private readonly string _path;
    private readonly object _sync = new();
    private ShellSettings _settings = new();
    private ShellWindowBounds? _bounds;

    public ShellStateStore(string runtimeDir) => _path = Path.Combine(runtimeDir, "shell-state.json");
    public string StatePath => _path;
    public ShellSettings Settings => _settings;
    public ShellWindowBounds? LoadedBounds => _bounds;

    public void Load()
    {
        lock (_sync)
        {
            if (!File.Exists(_path)) return;
            try
            {
                using var document = JsonDocument.Parse(File.ReadAllText(_path));
                var root = document.RootElement;
                if (root.ValueKind != JsonValueKind.Object) return;
                _settings = new ShellSettings(
                    ReadBool(root, "closeToTray") ?? _settings.CloseToTray,
                    ReadBool(root, "minimizeToTray") ?? _settings.MinimizeToTray);
                var left = ReadInt(root, "left");
                var top = ReadInt(root, "top");
                var width = ReadInt(root, "width");
                var height = ReadInt(root, "height");
                if (left is int l && top is int t && width is int w && height is int h)
                {
                    var candidate = new ShellWindowBounds(l, t, w, h);
                    if (candidate.IsUsable) _bounds = candidate;
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
            {
                // Corrupt/inaccessible preferences never prevent startup; keep defaults/previous values.
            }
        }
    }

    public void UpdateSettings(bool? closeToTray, bool? minimizeToTray)
    {
        lock (_sync)
        {
            _settings = new ShellSettings(closeToTray ?? _settings.CloseToTray, minimizeToTray ?? _settings.MinimizeToTray);
            SaveCore();
        }
    }

    public void SaveBounds(ShellWindowBounds? bounds)
    {
        lock (_sync)
        {
            if (bounds is null || !bounds.IsUsable) return;
            _bounds = bounds;
            SaveCore();
        }
    }

    public void Save()
    {
        lock (_sync) SaveCore();
    }

    private void SaveCore()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            var payload = new
            {
                version = CurrentVersion,
                closeToTray = _settings.CloseToTray,
                minimizeToTray = _settings.MinimizeToTray,
                left = _bounds?.Left,
                top = _bounds?.Top,
                width = _bounds?.Width,
                height = _bounds?.Height
            };
            var temporary = _path + ".tmp-" + Environment.ProcessId;
            File.WriteAllText(temporary, JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true }));
            File.Move(temporary, _path, true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Preferences are best-effort and must not interrupt recording or exit.
        }
    }

    private static int? ReadInt(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number &&
        value.TryGetInt32(out var number) ? number : null;

    private static bool? ReadBool(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean() : null;
}
