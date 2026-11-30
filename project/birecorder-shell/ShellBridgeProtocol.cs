using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows.Forms;

namespace BiliRecorder.Shell;

internal enum ShellAction
{
    None,
    Minimize,
    Close,
    Settings,
    Ready,
    State
}

internal readonly record struct ShellMessage(ShellAction Action, bool? CloseToTray = null, bool? MinimizeToTray = null);

internal static class ShellBridgeProtocol
{
    public const int MaxMessageLength = 16384;

    public static ShellMessage Parse(string json)
    {
        if (string.IsNullOrWhiteSpace(json) || json.Length > MaxMessageLength) return default;
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String) return default;
            var action = type.GetString() switch
            {
                "shell:minimize" => ShellAction.Minimize,
                "shell:close" => ShellAction.Close,
                "shell:settings" => ShellAction.Settings,
                "shell:ready" => ShellAction.Ready,
                "shell:state" => ShellAction.State,
                _ => ShellAction.None
            };
            return action == ShellAction.Settings
                ? new ShellMessage(action, ReadBool(root, "closeToTray"), ReadBool(root, "minimizeToTray"))
                : new ShellMessage(action);
        }
        catch (JsonException) { return default; }
    }

    public static string BuildInjectionScript(int dpi, string version)
    {
        var platform = RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? "windows" :
            RuntimeInformation.IsOSPlatform(OSPlatform.Linux) ? "linux" :
            RuntimeInformation.IsOSPlatform(OSPlatform.OSX) ? "macos" : "unknown";
        var info = JsonSerializer.Serialize(new { available = true, version, platform, dpi });
        return $$"""
            (() => {
              if (window.__BILIRECORDER_SHELL__) return;
              Object.defineProperty(window, '__BILIRECORDER_SHELL__', {
                value: Object.freeze({{info}}), configurable: false, enumerable: true, writable: false
              });
            })();
            """;
    }

    public static string BuildStateJson(ShellSettings settings, int dpi, string version, ShellWindowBounds? bounds, FormWindowState windowState)
    {
        return JsonSerializer.Serialize(new
        {
            type = "shell:state",
            available = true,
            version,
            platform = "windows",
            dpi,
            closeToTray = settings.CloseToTray,
            minimizeToTray = settings.MinimizeToTray,
            windowState = windowState.ToString().ToLowerInvariant(),
            window = bounds is null ? null : new { left = bounds.Left, top = bounds.Top, width = bounds.Width, height = bounds.Height }
        });
    }

    public static ShellWindowBounds? RestoreBounds(ShellWindowBounds? saved, Size minimum)
    {
        if (saved is null || !saved.IsUsable) return null;
        var bounds = new Rectangle(saved.Left, saved.Top, saved.Width, saved.Height);
        var visible = false;
        foreach (var screen in Screen.AllScreens)
            if (Rectangle.Intersect(bounds, screen.WorkingArea).Width >= 80 && Rectangle.Intersect(bounds, screen.WorkingArea).Height >= 60)
            {
                visible = true;
                break;
            }
        if (!visible)
        {
            // A disconnected monitor is not an invalid preference: move it back to the primary screen.
            var work = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1120, 740);
            var width = Math.Min(saved.Width, work.Width);
            var height = Math.Min(saved.Height, work.Height);
            bounds = new Rectangle(work.Left + Math.Max(0, (work.Width - width) / 2),
                work.Top + Math.Max(0, (work.Height - height) / 2), width, height);
        }
        if (bounds.Width < minimum.Width) bounds.Width = minimum.Width;
        if (bounds.Height < minimum.Height) bounds.Height = minimum.Height;
        return new ShellWindowBounds(bounds.Left, bounds.Top, bounds.Width, bounds.Height);
    }

    private static bool? ReadBool(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean() : null;
}
