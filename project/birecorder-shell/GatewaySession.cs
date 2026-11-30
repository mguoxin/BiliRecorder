using System.Net;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal sealed record GatewayCredentials(string Token, string Csrf, string ShutdownSecret)
{
    public static GatewayCredentials Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) throw new InvalidDataException("网关控制文件必须是 JSON 对象。");
        var version = RequiredInt(root, "version");
        if (version != 1) throw new InvalidDataException($"不支持的网关控制文件版本 {version}。");
        return new GatewayCredentials(
            RequiredSecret(root, "token"),
            RequiredSecret(root, "csrf"),
            RequiredSecret(root, "shutdownSecret"));
    }

    private static int RequiredInt(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var value) || !value.TryGetInt32(out var number))
            throw new InvalidDataException($"控制文件缺少有效整数字段 {name}。");
        return number;
    }

    private static string RequiredSecret(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String)
            throw new InvalidDataException($"控制文件缺少有效字段 {name}。");
        var text = value.GetString()!;
        if (text.Length is < 32 or > 256) throw new InvalidDataException($"控制文件字段 {name} 长度不合法。");
        return text;
    }
}

internal sealed record GatewaySession(Uri Origin, int GatewayPid, int BackendPid, string ShutdownPipe, GatewayCredentials? Credentials = null)
{
    public string UiUrl => Origin.AbsoluteUri.TrimEnd('/') + "/ui/";

    public static GatewaySession Parse(JsonElement root) => Parse(root, null);

    public static GatewaySession Parse(JsonElement root, JsonElement? controlRoot)
    {
        if (root.ValueKind != JsonValueKind.Object) throw new InvalidDataException("网关会话必须是 JSON 对象。");
        var originText = RequiredString(root, "origin");
        var gatewayPid = RequiredInt(root, "gatewayPid");
        var backendPid = RequiredInt(root, "backendPid");
        var shutdownPipe = RequiredString(root, "shutdownPipe");
        if (!Uri.TryCreate(originText, UriKind.Absolute, out var origin) ||
            origin.Scheme != Uri.UriSchemeHttp || origin.UserInfo.Length != 0 ||
            origin.AbsolutePath != "/" || origin.Query.Length != 0 || origin.Fragment.Length != 0 ||
            !IsLoopback(origin.Host) || origin.IsDefaultPort)
            throw new InvalidDataException("origin 必须是回环主机上的 HTTP 随机端口，且不能含路径、查询或片段。");
        if (gatewayPid <= 0 || backendPid <= 0) throw new InvalidDataException("gatewayPid/backendPid 必须是正数。");
        if (shutdownPipe.Length > 256) throw new InvalidDataException("shutdownPipe 名称不合法。");
        const string windowsPipePrefix = @"\\.\pipe\";
        var pipeName = shutdownPipe.StartsWith(windowsPipePrefix, StringComparison.OrdinalIgnoreCase)
            ? shutdownPipe[windowsPipePrefix.Length..]
            : shutdownPipe;
        if (string.IsNullOrWhiteSpace(pipeName) || pipeName.Length > 200 || pipeName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || pipeName.Contains('/'))
            throw new InvalidDataException("shutdownPipe 名称不合法。");

        GatewayCredentials? credentials = null;
        if (controlRoot is { } control)
        {
            if (control.ValueKind != JsonValueKind.Object) throw new InvalidDataException("网关控制文件必须是 JSON 对象。");
            if (RequiredString(control, "origin") != originText || RequiredInt(control, "gatewayPid") != gatewayPid || RequiredInt(control, "backendPid") != backendPid)
                throw new InvalidDataException("网关控制文件与会话文件的 origin/PID 不一致。");
            credentials = GatewayCredentials.Parse(control);
        }
        return new GatewaySession(origin, gatewayPid, backendPid, shutdownPipe, credentials);
    }

    private static bool IsLoopback(string host)
    {
        var address = host.Trim('[', ']');
        return Uri.CheckHostName(address) is UriHostNameType.IPv4 or UriHostNameType.IPv6 &&
            IPAddress.TryParse(address, out var parsed) && IPAddress.IsLoopback(parsed);
    }

    private static string RequiredString(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.GetString()))
            throw new InvalidDataException($"会话缺少有效字段 {name}。");
        return value.GetString()!;
    }

    private static int RequiredInt(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var value) || !value.TryGetInt32(out var number))
            throw new InvalidDataException($"会话缺少有效整数字段 {name}。");
        return number;
    }
}
