using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace Klync.Core;

/// Path arguments come only from the native host. Credentials never go on the command line.
public sealed class MarketWorker : IAsyncDisposable
{
    private readonly Process process;
    private readonly Task reader, errors;
    private readonly IDisposable? job;
    private readonly object lifecycle = new();
    private Task? shutdown;
    private readonly SemaphoreSlim slots = new(128, 128);
    private static readonly JsonDocumentOptions Strict = new() { AllowDuplicateProperties = false };
    private readonly SemaphoreSlim input = new(1, 1);
    private readonly ConcurrentDictionary<long, TaskCompletionSource<JsonElement>> pending = new();
    private long sequence;
    private readonly TimeSpan replyTimeout;
    private volatile bool stopped;
    public bool IsRunning => !stopped && !process.HasExited;

    public MarketWorker(string python, string workerPath, string dataRoot, TimeSpan? replyTimeout = null)
    {
        this.replyTimeout = replyTimeout ?? TimeSpan.FromSeconds(45);
        if (this.replyTimeout <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(replyTimeout));
        var utf8 = new UTF8Encoding(false, true);
        var start = new ProcessStartInfo(python)
        {
            WorkingDirectory = Path.GetDirectoryName(workerPath)!,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true, StandardInputEncoding = utf8,
            RedirectStandardOutput = true, StandardOutputEncoding = utf8,
            RedirectStandardError = true, StandardErrorEncoding = utf8
        };
        foreach (var arg in new[] { "-I", "-B", "-u", "-X", "utf8", workerPath, "--daemon" })
            start.ArgumentList.Add(arg);
        // This desktop profile only uses credentials saved in its own configuration directory.
        foreach (string name in new[] { "APCA_API_KEY_ID", "APCA_API_SECRET_KEY", "KLINE_ALPACA_FILE" })
            start.Environment.Remove(name);
        start.Environment["KLYNC_WINDOWS_ROOT"] = Path.GetFullPath(dataRoot);
        // Use the trusted application entry point, also when run as "dotnet Klync.dll".
        var exe = Environment.ProcessPath ?? throw new InvalidOperationException();
        var command = new List<string> { exe };
        if (Path.GetFileNameWithoutExtension(exe).Equals("dotnet", StringComparison.OrdinalIgnoreCase))
            command.Add(System.Reflection.Assembly.GetEntryAssembly()!.Location);
        command.Add("--backup-crypto");
        start.Environment["KLYNC_BACKUP_HELPER"] = JsonSerializer.Serialize(command);
        process = Process.Start(start) ?? throw new InvalidOperationException("无法启动行情进程。");
        try
        {
            if (OperatingSystem.IsWindows()) job = WindowsJob.Attach(process);
            // A long stderr line must not consume memory or leak user data in diagnostics.
            errors = process.StandardError.BaseStream.CopyToAsync(Stream.Null);
            reader = ReadRepliesAsync();
        }
        catch
        {
            Abort();
            process.Dispose();
            throw;
        }
    }

    public Task<JsonElement> QueryAsync(JsonElement request) => SendAsync(request, false);
    internal Task<JsonElement> TransferAsync(object request) => SendAsync(request, true);

    private async Task<JsonElement> SendAsync(object request, bool transfer)
    {
        if (!IsRunning) throw new EndOfStreamException();
        if (!slots.Wait(0)) throw new InvalidOperationException("请求过多，请稍后再试。");
        long id = Interlocked.Increment(ref sequence);
        try
        {
            // Rebuild the envelope instead of trusting request fields such as id or localTransfer.
            var wire = JsonSerializer.Serialize(new { id, req = request, localTransfer = transfer });
            var done = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
            string? op = request is JsonElement { ValueKind: JsonValueKind.Object } data &&
                data.TryGetProperty("op", out var operation) && operation.ValueKind == JsonValueKind.String
                ? operation.GetString() : null;
            using var timeout = new CancellationTokenSource(op == "ai_test_config" ? TimeSpan.FromSeconds(140) : replyTimeout);
            pending[id] = done;
            await input.WaitAsync(timeout.Token).ConfigureAwait(false);
            try
            {
                if (!IsRunning) throw new EndOfStreamException();
                await process.StandardInput.WriteLineAsync(wire.AsMemory(), timeout.Token).ConfigureAwait(false);
                await process.StandardInput.FlushAsync(timeout.Token).ConfigureAwait(false);
            }
            catch (Exception e) when (e is IOException or OperationCanceledException or ObjectDisposedException)
            {
                // A partially written JSON line must never prefix the next command.
                if (!stopped) Abort();
                throw new EndOfStreamException("后台通信中断", e);
            }
            finally { input.Release(); }
            // No misleading failure during file replacement. A broken pipe resolves these jobs as well.
            if (transfer || op is "ai_plugin_update" or "ai_plugin_rollback")
                return await done.Task.ConfigureAwait(false);
            return await done.Task.WaitAsync(timeout.Token).ConfigureAwait(false);
        }
        finally
        {
            pending.TryRemove(id, out _);
            slots.Release();
        }
    }

    private void Receive(string line)
    {
        using var doc = JsonDocument.Parse(line, Strict);
        var obj = doc.RootElement;
        if (obj.ValueKind != JsonValueKind.Object || !obj.TryGetProperty("id", out var id) ||
            id.ValueKind != JsonValueKind.Number || !id.TryGetInt64(out var key) || key < 1 ||
            key > Interlocked.Read(ref sequence) || !obj.TryGetProperty("res", out var result))
            throw new InvalidDataException("Invalid daemon response");
        // An expired request can still complete. Never substitute that result for a different call.
        if (pending.TryGetValue(key, out var receiver)) receiver.TrySetResult(result.Clone());
    }

    private async Task ReadRepliesAsync()
    {
        try
        {
            var buffer = new char[16384];
            var line = new StringBuilder();
            int length;
            while ((length = await process.StandardOutput.ReadAsync(buffer.AsMemory()).ConfigureAwait(false)) != 0)
            {
                int start = 0;
                while (start < length)
                {
                    int end = Array.IndexOf(buffer, '\n', start, length - start);
                    int count = (end < 0 ? length : end) - start;
                    if (line.Length + count > 32 * 1024 * 1024) throw new InvalidDataException();
                    line.Append(buffer, start, count);
                    if (end < 0) break;
                    Receive(line.ToString());
                    if (line.Capacity > 1024 * 1024) line = new StringBuilder();
                    else line.Clear();
                    start = end + 1;
                }
            }
        }
        catch (Exception ex) when (ex is IOException or InvalidDataException or DecoderFallbackException
            or JsonException or InvalidOperationException)
        {
            Abort();
        }
        finally { EndPending(); }
    }

    private void EndPending()
    {
        stopped = true;
        foreach (var job in pending.Values) job.TrySetException(new EndOfStreamException());
    }

    private void Abort()
    {
        EndPending();
        try
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception
            or AggregateException or NotSupportedException) { }
        job?.Dispose();
    }

    public ValueTask DisposeAsync()
    {
        lock (lifecycle) return new ValueTask(shutdown ??= StopAsync());
    }

    private async Task StopAsync()
    {
        stopped = true;
        try
        {
            if (await input.WaitAsync(TimeSpan.FromSeconds(1)).ConfigureAwait(false))
            {
                try { process.StandardInput.Close(); }
                catch (IOException) { }
                finally { input.Release(); }
            }
            try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(2)).ConfigureAwait(false); }
            catch (TimeoutException)
            {
                Abort();
                await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(2)).ConfigureAwait(false);
            }
            // Descendants must not keep inherited pipes open after the parent exits.
            job?.Dispose();
            await Task.WhenAll(reader, errors).WaitAsync(TimeSpan.FromSeconds(1)).ConfigureAwait(false);
        }
        catch (Exception e) when (e is TimeoutException or IOException or InvalidOperationException)
        {
            Abort();
        }
        finally
        {
            EndPending();
            job?.Dispose();
            process.Dispose();
        }
    }
}
