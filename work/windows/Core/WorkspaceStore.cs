using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Klync.Core;

/// One private workspace per Windows user. Never accept a path from the renderer.
public sealed class WorkspaceStore(string root)
{
    public const int MaxBytes = 128 * 1024 * 1024;
    private readonly string file = Path.Combine(root, "workspace.json");
    private readonly SemaphoreSlim gate = new(1, 1);
    private bool writable;
    internal bool ReloadRequired { get; set; }
    private byte[]? original;

    private static readonly JsonSerializerOptions ReadOptions = new() { AllowDuplicateProperties = false };

    public static void RejectLink(string path)
    {
        try
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new UnauthorizedAccessException();
        }
        catch (FileNotFoundException) { }
        catch (DirectoryNotFoundException) { }
    }

    private void EnsureAccessible()
    {
        RejectLink(root);
        RejectLink(file);
        string pending = Path.Combine(root, ".restore-pending");
        RejectLink(pending);
        if (Directory.Exists(pending) || File.Exists(pending))
            throw new BackupException("上次恢复未完成，已暂停写入。请检查磁盘并重新打开 Klync。");
    }

    private static bool HasText(JsonElement obj, string key) =>
        obj.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String &&
        !string.IsNullOrWhiteSpace(value.GetString());

    private static bool Objects(JsonElement list) =>
        list.ValueKind == JsonValueKind.Array && list.EnumerateArray().All(v => v.ValueKind == JsonValueKind.Object);

    // The page round-trips this through JSON.stringify. A non-finite value would silently become null.
    private static bool Readable(JsonElement value, int depth = 0) => value.ValueKind switch
    {
        JsonValueKind.Object => depth < 60 && value.EnumerateObject().All(p => Readable(p.Value, depth + 1)),
        JsonValueKind.Array => depth < 60 && value.EnumerateArray().All(v => Readable(v, depth + 1)),
        JsonValueKind.Number => value.TryGetDouble(out var number) && double.IsFinite(number),
        JsonValueKind.String => value.GetString() != null, // Validate escaped UTF-16.
        _ => true
    };

    private static bool Valid(JsonElement data)
    {
        if (data.ValueKind != JsonValueKind.Object ||
            !data.TryGetProperty("watch", out var watch) || watch.ValueKind != JsonValueKind.Array)
            return false;
        foreach (var name in new[] { "appearance", "indicators", "drawings", "positions", "pen", "indicatorPrefs", "collapsedGroups" })
            if (data.TryGetProperty(name, out var obj) && obj.ValueKind != JsonValueKind.Object) return false;
        foreach (var name in new[] { "watchGroups", "alerts", "alertHistory", "indicatorTemplates", "tabs", "watch" })
            if (data.TryGetProperty(name, out var list) && !Objects(list)) return false;
        if (!watch.EnumerateArray().All(item => HasText(item, "source") && HasText(item, "symbol"))) return false;
        if (data.TryGetProperty("watchGroups", out var groups))
            foreach (var group in groups.EnumerateArray())
                if (!group.TryGetProperty("name", out var name) || name.ValueKind != JsonValueKind.String ||
                    !group.TryGetProperty("members", out var members) || members.ValueKind != JsonValueKind.Array ||
                    members.EnumerateArray().Any(v => v.ValueKind != JsonValueKind.String)) return false;
        if (data.TryGetProperty("tabs", out var tabs))
            foreach (var tab in tabs.EnumerateArray())
            {
                if (!tab.TryGetProperty("panes", out var panes) || !Objects(panes) || panes.GetArrayLength() == 0 ||
                    panes.EnumerateArray().Any(p => !HasText(p, "source") || !HasText(p, "symbol") ||
                        (p.TryGetProperty("period", out _) && !HasText(p, "period")))) return false;
                if (tab.TryGetProperty("activePane", out var active) && (active.ValueKind != JsonValueKind.Number ||
                    !active.TryGetInt32(out int index) || index < 0 || index >= panes.GetArrayLength())) return false;
            }
        if (data.TryGetProperty("drawings", out var drawings))
            foreach (var group in drawings.EnumerateObject())
                if (!Objects(group.Value) || group.Value.EnumerateArray().Any(d =>
                    d.TryGetProperty("points", out var points) && !Objects(points))) return false;
        foreach (var key in new[] { "positions", "indicators" })
            if (data.TryGetProperty(key, out var map) && map.EnumerateObject().Any(p =>
                p.Value.ValueKind != JsonValueKind.Object && !(key == "indicators" && p.Value.ValueKind == JsonValueKind.Array)))
                return false;
        return Readable(data);
    }

    public async Task<JsonElement> LoadAsync()
    {
        await gate.WaitAsync().ConfigureAwait(false);
        try
        {
            writable = false;
            EnsureAccessible();
            Directory.CreateDirectory(root);
            JsonElement data;
            try
            {
                await using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 8192, true);
                if (stream.Length > MaxBytes) throw new InvalidDataException();
                data = await JsonSerializer.DeserializeAsync<JsonElement>(stream, ReadOptions).ConfigureAwait(false);
                if (!Valid(data)) throw new InvalidDataException();
                stream.Position = 0;
                original = await SHA256.HashDataAsync(stream).ConfigureAwait(false);
            }
            catch (FileNotFoundException)
            {
                original = null;
                data = JsonSerializer.SerializeToElement(new { });
            }
            writable = true;
            return data;
        }
        finally { gate.Release(); }
    }

    public async Task SaveAsync(JsonElement data)
    {
        if (!Valid(data)) throw new InvalidDataException();
        var bytes = Encoding.UTF8.GetBytes(data.GetRawText());
        await ReplaceAsync(bytes).ConfigureAwait(false);
    }

    internal async Task SaveUtf8Async(ReadOnlyMemory<byte> bytes)
    {
        if (bytes.Length > MaxBytes) throw new InvalidDataException();
        using (var parsed = JsonDocument.Parse(bytes, new JsonDocumentOptions { AllowDuplicateProperties = false }))
            if (!Valid(parsed.RootElement)) throw new InvalidDataException();
        await ReplaceAsync(bytes).ConfigureAwait(false);
    }

    // A cloud sync tool or another editor can change the file while a dialog is open.
    // A timestamp and length alone would miss replacements of the same size.
    private async Task CheckOriginalAsync()
    {
        EnsureAccessible();
        try
        {
            await using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 8192, true);
            if (original != null && stream.Length <= MaxBytes)
            {
                var actual = await SHA256.HashDataAsync(stream).ConfigureAwait(false);
                if (original.AsSpan().SequenceEqual(actual)) return;
            }
        }
        catch (FileNotFoundException) when (original == null) { return; }
        catch (FileNotFoundException) { }
        writable = false;
        throw new BackupException("工作区文件已更改或移走，已暂停写入。请核对本机数据后重新打开 Klync。");
    }

    private async Task ReplaceAsync(ReadOnlyMemory<byte> bytes)
    {
        if (bytes.Length > MaxBytes) throw new InvalidDataException();
        await gate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (!writable) throw new BackupException("工作区已暂停写入，请核对本机数据后重新打开 Klync。");
            EnsureAccessible();
            var next = SHA256.HashData(bytes.Span);
            var temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            bool created = false;
            try
            {
                await using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write,
                    FileShare.None, 8192, FileOptions.Asynchronous | FileOptions.WriteThrough))
                {
                    created = true;
                    await stream.WriteAsync(bytes).ConfigureAwait(false);
                    stream.Flush(flushToDisk: true);
                }
                // Windows readers without FILE_SHARE_DELETE can briefly block a
                // rename with ACCESS_DENIED, even though the hash was readable.
                // Keep saves ordered, cap the delay and recheck *every* attempt.
                for (int attempt = 0; ; attempt++)
                {
                    try
                    {
                        await CheckOriginalAsync().ConfigureAwait(false);
                        File.Move(temp, file, overwrite: original != null);
                        break;
                    }
                    catch (Exception ex) when (OperatingSystem.IsWindows() && attempt < 5 &&
                        ex is IOException or UnauthorizedAccessException && (ex.HResult & 0xffff) is 5 or 32 or 33)
                    {
                        await Task.Delay(20 << attempt).ConfigureAwait(false);
                    }
                }
                created = false;
                original = next;
            }
            finally { if (created) File.Delete(temp); }
        }
        finally { gate.Release(); }
    }

    // Flush earlier saves and hold the gate until the Python transaction has finished.
    // After replacement only a fresh load can authorize another save.
    internal async Task<JsonElement> WithSnapshotAsync(Func<Task<JsonElement>> transfer, bool restoring)
    {
        await gate.WaitAsync();
        try
        {
            if (!writable) throw new BackupException("工作区已暂停写入，请核对本机数据后重新打开 Klync。");
            await CheckOriginalAsync();
            JsonElement result;
            try { result = await transfer(); }
            catch (Exception ex) when (restoring && ex is not BackupException)
            {
                // Loss of IPC after committing is indistinguishable from a failed restore.
                writable = false;
                ReloadRequired = true;
                throw new BackupException("后台通信中断，已暂停保存。请重新打开 Klync 并核对自动备份。");
            }
            if (restoring)
            {
                writable = false;
                ReloadRequired = true;
            }
            return result;
        }
        finally { gate.Release(); }
    }

    // Called after the host stops accepting new messages.
    public async Task DrainAsync()
    {
        await gate.WaitAsync().ConfigureAwait(false);
        gate.Release();
    }
}
