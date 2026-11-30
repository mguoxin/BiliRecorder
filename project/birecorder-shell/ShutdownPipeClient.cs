using System.IO.Pipes;
using System.Text;
using System.Text.Json;

namespace BiliRecorder.Shell;

internal static class ShutdownPipeClient
{
    public static async Task<string> RequestAsync(GatewaySession session, string? shutdownSecret, TimeSpan timeout, ShellLog log, CancellationToken cancellationToken = default)
    {
        var pipeName = session.ShutdownPipe.StartsWith(@"\\.\pipe\", StringComparison.OrdinalIgnoreCase)
            ? session.ShutdownPipe[@"\\.\pipe\".Length..]
            : session.ShutdownPipe;
        using var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        linked.CancelAfter(timeout);
        log.Info("shutdown-pipe-connect", new { pipeName, gatewayPid = session.GatewayPid, protocol = shutdownSecret is null ? "mock-json-v1" : "backend-secret-v1" });
        await pipe.ConnectAsync(linked.Token);
        if (shutdownSecret is not null)
        {
            if (shutdownSecret.Length is < 32 or > 256 || shutdownSecret.Any(char.IsWhiteSpace))
                throw new InvalidDataException("网关关闭 secret 格式不合法。");
            await pipe.WriteAsync(Encoding.UTF8.GetBytes($"shutdown {shutdownSecret}\n"), linked.Token);
            await pipe.FlushAsync(linked.Token);
            using var reader = new StreamReader(pipe, Encoding.UTF8, false, 128, leaveOpen: true);
            var response = (await reader.ReadLineAsync(linked.Token))?.Trim() ?? "";
            if (response.Length > 128) throw new InvalidDataException("网关关闭确认过长。");
            if (!response.Equals("ok", StringComparison.Ordinal)) throw new InvalidDataException("网关拒绝了关闭请求。");
            log.Info("shutdown-pipe-ack", new { protocol = "backend-secret-v1", accepted = true });
            return response;
        }

        var request = JsonSerializer.Serialize(new { action = "shutdown", source = "desktop-shell", requestId = Guid.NewGuid().ToString("N") });
        await pipe.WriteAsync(Encoding.UTF8.GetBytes(request + "\n"), linked.Token);
        await pipe.FlushAsync(linked.Token);
        using var jsonReader = new StreamReader(pipe, Encoding.UTF8, false, 4096, leaveOpen: true);
        var jsonResponse = (await jsonReader.ReadLineAsync(linked.Token))?.Trim() ?? "";
        if (jsonResponse.Length == 0) throw new EndOfStreamException("网关关闭管道未返回确认。");
        try
        {
            using var document = JsonDocument.Parse(jsonResponse);
            if (document.RootElement.TryGetProperty("status", out var status) &&
                !new[] { "accepted", "ok", "shutting-down", "shutting_down" }.Contains(status.GetString(), StringComparer.OrdinalIgnoreCase))
                throw new InvalidDataException("网关拒绝了关闭请求。");
        }
        catch (JsonException ex) { throw new InvalidDataException("网关关闭确认不是有效 JSON。", ex); }
        log.Info("shutdown-pipe-ack", new { protocol = "mock-json-v1", response = jsonResponse });
        return jsonResponse;
    }
}
