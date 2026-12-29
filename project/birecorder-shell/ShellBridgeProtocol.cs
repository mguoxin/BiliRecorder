using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows.Forms;

namespace BiliRecorder.Shell;

internal enum ShellAction
{
    None,
    Minimize,
    Maximize,
    Restore,
    ToggleMaximize,
    Close,
    Drag,
    Resize,
    GetWindowState,
    Settings,
    Ready,
    State,
    Notify
}

internal enum NativeResizeEdge
{
    Left,
    Right,
    Top,
    Bottom,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight
}

internal readonly record struct ShellMessage(
    ShellAction Action,
    bool? CloseToTray = null,
    bool? MinimizeToTray = null,
    string? Title = null,
    string? Body = null,
    NativeResizeEdge? Edge = null);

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
                // Kept as a toggle for 0.8.1 compatibility; newer clients use shell:toggleMaximize.
                "shell:maximize" => ShellAction.Maximize,
                "shell:toggleMaximize" => ShellAction.ToggleMaximize,
                "shell:restore" => ShellAction.Restore,
                "shell:close" => ShellAction.Close,
                "shell:drag" => ShellAction.Drag,
                "shell:resize" => ShellAction.Resize,
                "shell:getWindowState" => ShellAction.GetWindowState,
                "shell:settings" => ShellAction.Settings,
                "shell:ready" => ShellAction.Ready,
                "shell:state" => ShellAction.State,
                "shell:notify" => ShellAction.Notify,
                _ => ShellAction.None
            };
            if (action == ShellAction.Notify)
            {
                var title = ReadText(root, "title", 120);
                if (string.IsNullOrWhiteSpace(title)) return new ShellMessage(ShellAction.None);
                return new ShellMessage(action, Title: title, Body: ReadText(root, "body", 400));
            }
            if (action == ShellAction.Resize)
            {
                if (!TryReadEdge(root, out var edge)) return new ShellMessage(ShellAction.None);
                return new ShellMessage(action, Edge: edge);
            }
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
        var info = JsonSerializer.Serialize(new { available = true, version, platform, dpi, frameless = true, windowControls = true });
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
        => BuildStateJson(settings, dpi, version, bounds, windowState, windowState != FormWindowState.Minimized);

    public static string BuildStateJson(ShellSettings settings, int dpi, string version, ShellWindowBounds? bounds, FormWindowState windowState, bool visible)
    {
        return JsonSerializer.Serialize(new
        {
            type = "shell:state",
            available = true,
            version,
            platform = "windows",
            frameless = true,
            dpi,
            closeToTray = settings.CloseToTray,
            minimizeToTray = settings.MinimizeToTray,
            windowState = windowState.ToString().ToLowerInvariant(),
            maximized = windowState == FormWindowState.Maximized,
            minimized = windowState == FormWindowState.Minimized || !visible,
            visible,
            window = bounds is null ? null : new { left = bounds.Left, top = bounds.Top, width = bounds.Width, height = bounds.Height }
        });
    }

    public static bool TryGetResizeHitTest(NativeResizeEdge edge, out int hitTest) =>
        (hitTest = edge switch
        {
            NativeResizeEdge.Left => 10,      // HTLEFT
            NativeResizeEdge.Right => 11,     // HTRIGHT
            NativeResizeEdge.Top => 12,       // HTTOP
            NativeResizeEdge.TopLeft => 13,   // HTTOPLEFT
            NativeResizeEdge.TopRight => 14,  // HTTOPRIGHT
            NativeResizeEdge.Bottom => 15,    // HTBOTTOM
            NativeResizeEdge.BottomLeft => 16,// HTBOTTOMLEFT
            NativeResizeEdge.BottomRight => 17,// HTBOTTOMRIGHT
            _ => 0
        }) != 0;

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

    private static bool TryReadEdge(JsonElement root, out NativeResizeEdge edge)
    {
        edge = default;
        if (!root.TryGetProperty("edge", out var value) || value.ValueKind != JsonValueKind.String) return false;
        switch (value.GetString())
        {
            case "left": edge = NativeResizeEdge.Left; return true;
            case "right": edge = NativeResizeEdge.Right; return true;
            case "top": edge = NativeResizeEdge.Top; return true;
            case "bottom": edge = NativeResizeEdge.Bottom; return true;
            case "topleft": edge = NativeResizeEdge.TopLeft; return true;
            case "topright": edge = NativeResizeEdge.TopRight; return true;
            case "bottomleft": edge = NativeResizeEdge.BottomLeft; return true;
            case "bottomright": edge = NativeResizeEdge.BottomRight; return true;
            default: return false;
        }
    }

    private static bool? ReadBool(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean() : null;

    private static string? ReadText(JsonElement root, string name, int maxLength)
    {
        if (!root.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String) return null;
        var text = value.GetString();
        if (string.IsNullOrWhiteSpace(text)) return null;
        text = text.Trim();
        return text.Length <= maxLength ? text : text[..maxLength];
    }
}
