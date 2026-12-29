using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.VisualBasic.FileIO;
using Microsoft.Win32.SafeHandles;

internal static class FileOperations
{
    internal const int MaxInputBytes = 64 * 1024;
    private const int MaxPathCharacters = 32_767;
    private const int ExitRejected = 2;
    private const int ExitFailed = 3;
    private const int ExitCancelled = 4;
    private const uint FileShareReadWriteDelete = 0x00000007;
    private const uint OpenExisting = 3;
    private const uint FileFlagBackupSemantics = 0x02000000;
    private const uint FileFlagOpenReparsePoint = 0x00200000;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static readonly Regex LocalDrivePath = new(@"^[A-Za-z]:[\\/]", RegexOptions.CultureInvariant);
    private static readonly Regex ReservedName = new(
        @"^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:[ .]|$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly char[] ControlCharacters = Enumerable.Range(0, 32).Select(value => (char)value).ToArray();

    internal static async Task<int> RunAsync(string operation)
    {
        try
        {
            var request = await ReadRequestAsync().ConfigureAwait(false);
            var root = NormalizePath(request.Root, "root");
            var target = NormalizePath(request.Path, "path");
            EnsureContained(root, target, operation == "file-open");
            ValidateExistingPath(root, requireDirectory: true);
            var targetAttributes = ValidateExistingPath(target, requireDirectory: false);
            var targetType = (targetAttributes & FileAttributes.Directory) != 0 ? "directory" : "file";

            if (operation == "file-closed-check")
            {
                if (targetType != "file") throw new FileOperationRejectedException();
                using var handle = CreateFileW(
                    @"\\?\" + target,
                    0x80000000, // GENERIC_READ
                    0x00000001, // FILE_SHARE_READ: fail if another handle has write/delete access
                    IntPtr.Zero,
                    OpenExisting,
                    FileFlagBackupSemantics | FileFlagOpenReparsePoint,
                    IntPtr.Zero);
                if (handle.IsInvalid)
                {
                    var error = Marshal.GetLastWin32Error();
                    if (error is 32 or 33 or 5) // SHARING_VIOLATION, LOCK_VIOLATION, ACCESS_DENIED
                    {
                        WriteJson(new { operation, targetType, closed = false, reason = "WRITER_OPEN" });
                        return 0;
                    }
                    if (error is 2 or 3) throw new FileOperationRejectedException();
                    throw new Win32Exception(error);
                }
                WriteJson(new { operation, targetType, closed = true, reason = "NO_WRITER" });
                return 0;
            }

            if (operation == "file-open")
            {
                OpenWithExplorer(target, targetType);
                WriteJson(new
                {
                    operation,
                    targetType,
                    opened = targetType == "directory" ? "directory" : "parent-directory",
                    selected = targetType == "file",
                });
                return 0;
            }

            if (operation == "file-play")
            {
                if (targetType != "file") throw new FileOperationRejectedException();
                EnsurePlaybackTargetSupported(target);
                try
                {
                    var startInfo = new ProcessStartInfo("cmd.exe")
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true,
                        Arguments = "/d /c start \"\" \"%BREC_MEDIA_PATH%\""
                    };
                    startInfo.EnvironmentVariables["BREC_MEDIA_PATH"] = target;
                    using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("Default player could not be started.");
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    WriteJson(new { operation, targetType, played = true, method = "windows-default-association" });
                    return 0;
                }
                catch (Win32Exception)
                {
                    var fallback = new ProcessStartInfo("rundll32.exe")
                    {
                        UseShellExecute = true,
                        Arguments = $"shell32.dll,OpenAs_RunDLL \"{target}\""
                    };
                    if (Process.Start(fallback) is null) throw new InvalidOperationException("Default player could not be started.");
                    WriteJson(new { operation, targetType, played = true, method = "open-with-dialog" });
                    return 0;
                }
            }

            if (operation == "file-recycle")
            {
                EnsureRecycleTargetSupported(target);
                if (targetType == "directory")
                {
                    FileSystem.DeleteDirectory(
                        target,
                        UIOption.OnlyErrorDialogs,
                        RecycleOption.SendToRecycleBin,
                        UICancelOption.ThrowException);
                }
                else
                {
                    FileSystem.DeleteFile(
                        target,
                        UIOption.OnlyErrorDialogs,
                        RecycleOption.SendToRecycleBin,
                        UICancelOption.ThrowException);
                }

                if (File.Exists(target) || Directory.Exists(target))
                {
                    Console.Error.WriteLine("file-recycle-failed");
                    return ExitFailed;
                }

                WriteJson(new { operation, targetType, recycled = true });
                return 0;
            }

            Console.Error.WriteLine("file-operation-unsupported");
            return ExitRejected;
        }
        catch (FileOperationRejectedException)
        {
            Console.Error.WriteLine("file-operation-rejected");
            return ExitRejected;
        }
        catch (OperationCanceledException)
        {
            Console.Error.WriteLine("file-operation-cancelled");
            return ExitCancelled;
        }
        catch (Exception)
        {
            // Exception messages and stacks can contain the requested path. Never emit them.
            Console.Error.WriteLine("file-operation-failed");
            return ExitFailed;
        }
    }

    private static async Task<FileOperationRequest> ReadRequestAsync()
    {
        using var input = Console.OpenStandardInput();
        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (true)
        {
            var read = await input.ReadAsync(chunk.AsMemory(), timeout.Token).ConfigureAwait(false);
            if (read == 0) break;
            if (buffer.Length + read > MaxInputBytes) throw new FileOperationRejectedException();
            buffer.Write(chunk, 0, read);
        }

        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(
                StrictUtf8.GetString(buffer.ToArray()),
                new JsonDocumentOptions { MaxDepth = 8 });
        }
        catch (Exception ex) when (ex is JsonException or DecoderFallbackException)
        {
            throw new FileOperationRejectedException();
        }

        using (document)
        {
            var rootElement = document.RootElement;
            if (rootElement.ValueKind != JsonValueKind.Object) throw new FileOperationRejectedException();
            string? path = null;
            string? root = null;
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in rootElement.EnumerateObject())
            {
                if (!seen.Add(property.Name) ||
                    (property.Name != "path" && property.Name != "root") ||
                    property.Value.ValueKind != JsonValueKind.String)
                {
                    throw new FileOperationRejectedException();
                }

                if (property.Name == "path") path = property.Value.GetString();
                else root = property.Value.GetString();
            }

            if (path is null || root is null || !seen.Contains("path") || !seen.Contains("root"))
            {
                throw new FileOperationRejectedException();
            }

            return new FileOperationRequest(path, root);
        }
    }

    private static string NormalizePath(string value, string field)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > MaxPathCharacters ||
            value.IndexOfAny(ControlCharacters) >= 0 ||
            !LocalDrivePath.IsMatch(value) ||
            value.StartsWith(@"\\", StringComparison.Ordinal) ||
            value.Count(character => character == ':') != 1)
        {
            throw new FileOperationRejectedException();
        }

        var candidate = value;
        while (candidate.Length > 3 && (candidate.EndsWith('\\') || candidate.EndsWith('/')))
        {
            candidate = candidate[..^1];
        }

        var segments = candidate[3..].Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length == 0 && !string.Equals(candidate, @"C:\", StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(candidate, "C:/", StringComparison.OrdinalIgnoreCase))
        {
            throw new FileOperationRejectedException();
        }

        foreach (var segment in segments)
        {
            if (segment is "." or ".." ||
                segment.EndsWith(".", StringComparison.Ordinal) ||
                segment.EndsWith(" ", StringComparison.Ordinal) ||
                segment.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                ReservedName.IsMatch(segment))
            {
                throw new FileOperationRejectedException();
            }
        }

        string normalized;
        try
        {
            normalized = Path.GetFullPath(candidate);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            throw new FileOperationRejectedException();
        }

        normalized = Path.TrimEndingDirectorySeparator(normalized);
        if (!Path.IsPathFullyQualified(normalized) || !LocalDrivePath.IsMatch(normalized))
        {
            throw new FileOperationRejectedException();
        }

        return normalized;
    }

    private static void EnsureContained(string root, string target, bool allowEqual)
    {
        if (string.Equals(root, target, StringComparison.OrdinalIgnoreCase))
        {
            if (allowEqual) return;
            throw new FileOperationRejectedException();
        }

        var relative = Path.GetRelativePath(root, target);
        if (Path.IsPathRooted(relative) ||
            string.Equals(relative, "..", StringComparison.Ordinal) ||
            relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal) ||
            relative.StartsWith("../", StringComparison.Ordinal) ||
            relative.StartsWith(@"..\", StringComparison.Ordinal))
        {
            throw new FileOperationRejectedException();
        }
    }

    private static FileAttributes ValidateExistingPath(string path, bool requireDirectory)
    {
        var attributes = InspectEveryComponent(path);
        if (requireDirectory && (attributes & FileAttributes.Directory) == 0)
        {
            throw new FileOperationRejectedException();
        }

        return attributes;
    }

    private static FileAttributes InspectEveryComponent(string path)
    {
        var volumeRoot = Path.GetPathRoot(path) ?? throw new FileOperationRejectedException();
        var current = volumeRoot;
        var attributes = OpenWithoutFollowing(current);
        var relative = path[volumeRoot.Length..];
        foreach (var segment in relative.Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries))
        {
            current = Path.Combine(current, segment);
            attributes = OpenWithoutFollowing(current);
        }

        return attributes;
    }

    private static FileAttributes OpenWithoutFollowing(string path)
    {
        // The explicit \\?\ form is generated only after rejecting user-supplied
        // device/extended paths. It allows safe component checks beyond MAX_PATH.
        var nativePath = @"\\?\" + path;
        using var handle = CreateFileW(
            nativePath,
            0,
            FileShareReadWriteDelete,
            IntPtr.Zero,
            OpenExisting,
            FileFlagBackupSemantics | FileFlagOpenReparsePoint,
            IntPtr.Zero);
        if (handle.IsInvalid)
        {
            var error = Marshal.GetLastWin32Error();
            if (error is 2 or 3 or 123 or 206) throw new FileOperationRejectedException();
            throw new Win32Exception(error);
        }

        if (!GetFileInformationByHandle(handle, out var information))
        {
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }

        var attributes = (FileAttributes)information.FileAttributes;
        if ((attributes & FileAttributes.ReparsePoint) != 0)
        {
            throw new FileOperationRejectedException();
        }

        return attributes;
    }

    private static void EnsurePlaybackTargetSupported(string target)
    {
        var extension = Path.GetExtension(target);
        if (!new[] { ".flv", ".mp4", ".ts", ".m4v", ".mkv" }.Contains(extension, StringComparer.OrdinalIgnoreCase))
            throw new FileOperationRejectedException();
    }

    private static void EnsureRecycleTargetSupported(string target)
    {
        var volumeRoot = Path.GetPathRoot(target) ?? throw new FileOperationRejectedException();
        if (string.Equals(target, volumeRoot, StringComparison.OrdinalIgnoreCase))
        {
            throw new FileOperationRejectedException();
        }

        var drive = new DriveInfo(volumeRoot);
        if (!drive.IsReady || drive.DriveType != DriveType.Fixed)
        {
            // Recycle Bin behavior is not reliable on network/removable volumes.
            throw new FileOperationRejectedException();
        }
    }

    private static void OpenWithExplorer(string target, string targetType)
    {
        var windowsDirectory = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var systemDirectory = Environment.GetFolderPath(Environment.SpecialFolder.System);
        var explorerCandidates = new[]
        {
            Path.Combine(windowsDirectory, "explorer.exe"),
            Path.Combine(systemDirectory, "explorer.exe"),
        };
        var explorer = explorerCandidates.FirstOrDefault(candidate =>
            !string.IsNullOrWhiteSpace(candidate) && File.Exists(candidate));
        if (explorer is null)
        {
            throw new InvalidOperationException("Windows Explorer is unavailable.");
        }

        var startInfo = new ProcessStartInfo
        {
            FileName = explorer,
            UseShellExecute = true,
            WorkingDirectory = Environment.CurrentDirectory,
            Arguments = targetType == "directory"
                ? QuoteArgument(target)
                : "/select, " + QuoteArgument(target),
        };
        if (Process.Start(startInfo) is null)
        {
            throw new InvalidOperationException("Windows Explorer could not be started.");
        }
    }

    private static string QuoteArgument(string value) => "\"" + value + "\"";

    private static void WriteJson(object value)
    {
        Console.Out.WriteLine(JsonSerializer.Serialize(value));
        Console.Out.Flush();
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(
        string fileName,
        uint desiredAccess,
        uint shareMode,
        IntPtr securityAttributes,
        uint creationDisposition,
        uint flagsAndAttributes,
        IntPtr templateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetFileInformationByHandle(
        SafeFileHandle fileHandle,
        out ByHandleFileInformation fileInformation);

    [StructLayout(LayoutKind.Sequential)]
    private struct ByHandleFileInformation
    {
        public uint FileAttributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME CreationTime;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastAccessTime;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWriteTime;
        public uint VolumeSerialNumber;
        public uint FileSizeHigh;
        public uint FileSizeLow;
        public uint NumberOfLinks;
        public uint FileIndexHigh;
        public uint FileIndexLow;
    }

    private sealed record FileOperationRequest(string Path, string Root);

    private sealed class FileOperationRejectedException : Exception;
}
