using System.Diagnostics;
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

namespace BiliRecorder.Shell.TestFixtures;

internal static class Program
{
    private static async Task<int> Main(string[] args)
    {
        if (args.Contains("--mock-backend"))
        {
            Console.WriteLine(JsonSerializer.Serialize(new { name = "mock-backend-ready", backendPid = Environment.ProcessId }));
            var command = Console.ReadLine();
            Console.WriteLine(JsonSerializer.Serialize(new { name = "mock-backend-graceful-stop", backendPid = Environment.ProcessId, command }));
            return 0;
        }

        var runtimeDir = Path.GetFullPath(Value("--runtime-dir") ?? Path.Combine(AppContext.BaseDirectory, "mock-runtime"));
        var logDir = Path.GetFullPath(Value("--log-dir") ?? Path.Combine(runtimeDir, "logs"));
        Directory.CreateDirectory(runtimeDir);
        Directory.CreateDirectory(logDir);
        var eventsPath = Path.Combine(runtimeDir, "mock-gateway-events.jsonl");
        var eventSync = new object();
        void Record(string name, object? data = null)
        {
            var line = JsonSerializer.Serialize(new { time = DateTimeOffset.UtcNow, name, gatewayPid = Environment.ProcessId, data });
            lock (eventSync) File.AppendAllText(eventsPath, line + Environment.NewLine);
            Console.WriteLine(line);
        }

        var backendStart = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true };
        backendStart.ArgumentList.Add("--mock-backend");
        using var backend = Process.Start(backendStart) ?? throw new InvalidOperationException("mock backend failed to start");
        backend.OutputDataReceived += (_, e) => { if (e.Data is not null) Console.WriteLine("[mock-backend] " + e.Data); };
        backend.BeginOutputReadLine();

        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var origin = $"http://127.0.0.1:{port}";
        var pipeName = $"birecorder-shell-test-{Environment.ProcessId}-{Guid.NewGuid():N}";
        using var pipe = new NamedPipeServerStream(pipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
        var shutdown = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var cancellation = new CancellationTokenSource();
        _ = shutdown.Task.ContinueWith(_ => cancellation.Cancel(), TaskScheduler.Default);
        var pipeTask = Task.Run(async () =>
        {
            await pipe.WaitForConnectionAsync();
            using var reader = new StreamReader(pipe, Encoding.UTF8, false, 4096, leaveOpen: true);
            using var writer = new StreamWriter(pipe, new UTF8Encoding(false), 4096, leaveOpen: true) { AutoFlush = true };
            var line = await reader.ReadLineAsync();
            using var request = JsonDocument.Parse(line ?? "{}");
            if (!request.RootElement.TryGetProperty("action", out var action) || action.GetString() != "shutdown")
            {
                await writer.WriteLineAsync(JsonSerializer.Serialize(new { status = "rejected", error = "unsupported action" }));
                return;
            }
            Record("mock-gateway-shutdown-received", new { requestId = request.RootElement.GetProperty("requestId").GetString() });
            await writer.WriteLineAsync(JsonSerializer.Serialize(new { status = "accepted", action = "shutdown" }));
            shutdown.TrySetResult();
        });

        var sessionPath = Path.Combine(runtimeDir, "gateway-session.json");
        var temporary = sessionPath + ".tmp-" + Environment.ProcessId;
        await File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(new { origin, gatewayPid = Environment.ProcessId, backendPid = backend.Id, shutdownPipe = pipeName }, new JsonSerializerOptions { WriteIndented = true }));
        File.Move(temporary, sessionPath, true);
        Record("mock-gateway-ready", new { origin, backendPid = backend.Id, shutdownPipe = pipeName, sessionPath });

        async Task HandleClientAsync(TcpClient client)
        {
            using (client)
            using (var stream = client.GetStream())
            {
                var buffer = new byte[8192];
                var length = await stream.ReadAsync(buffer.AsMemory(), cancellation.Token);
                if (length == 0) return;
                var requestLine = Encoding.ASCII.GetString(buffer, 0, length).Split("\r\n", StringSplitOptions.None)[0];
                var path = requestLine.Split(' ')[1];
                Record("http-request", new { path });
                var missing = path == "/__shell_missing__";
                var health = path == "/health";
                var body = health ? "{\"ok\":true,\"mock\":true}" : missing ? "not found" :
                    path == "/ui/" ? $"<!doctype html><html><head><meta charset=\"utf-8\"><title>BiliRecorder shell mock UI</title><script>window.__shellBootProbe={{marker:window.__BILIRECORDER_SHELL__||null}};window.__shellMessages=[];window.chrome.webview.addEventListener('message',event=>window.__shellMessages.push(event.data));window.chrome.webview.postMessage({{type:'shell:ready'}});</script></head><body><h1>WebView2 shell selftest</h1><p>Isolated mock gateway PID {Environment.ProcessId}</p></body></html>" : "not found";
                var status = health || path == "/ui/" ? "200 OK" : "404 Not Found";
                var contentType = health ? "application/json" : "text/html; charset=utf-8";
                var response = Encoding.UTF8.GetBytes(body);
                var header = Encoding.ASCII.GetBytes($"HTTP/1.1 {status}\r\nContent-Type: {contentType}\r\nContent-Length: {response.Length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
                await stream.WriteAsync(header, cancellation.Token);
                await stream.WriteAsync(response, cancellation.Token);
            }
        }

        var httpTask = Task.Run(async () =>
        {
            while (!shutdown.Task.IsCompleted)
            {
                try
                {
                    var client = await listener.AcceptTcpClientAsync(cancellation.Token);
                    // Chromium may open speculative idle sockets; never let one block health checks or other requests.
                    _ = Task.Run(() => HandleClientAsync(client), cancellation.Token);
                }
                catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException or ObjectDisposedException)
                {
                    if (shutdown.Task.IsCompleted) break;
                }
            }
        });

        Console.CancelKeyPress += (_, e) => { e.Cancel = true; shutdown.TrySetResult(); };
        await shutdown.Task;
        listener.Stop();
        await Task.WhenAny(pipeTask, httpTask).WaitAsync(TimeSpan.FromSeconds(5));
        if (!backend.HasExited)
        {
            await backend.StandardInput.WriteLineAsync("shutdown");
            await backend.StandardInput.FlushAsync();
        }
        if (!backend.WaitForExit(5000)) backend.Kill(); // Test fixture owns only this explicitly spawned mock child.
        Record("mock-gateway-stopped", new { backendExitCode = backend.ExitCode });
        return 0;

        string? Value(string name)
        {
            var index = Array.IndexOf(args, name);
            return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
        }
    }
}
