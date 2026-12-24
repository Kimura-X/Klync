using System.Diagnostics;
using System.Text.Json;
using Klync.Core;

internal static class WorkerChecks
{
    private static JsonElement Query(string operation) => JsonSerializer.SerializeToElement(
        new { op = operation, id = -1, localTransfer = true });

    private static async Task<string> Call(MarketWorker worker, string name)
    {
        var data = await worker.QueryAsync(Query(name)).WaitAsync(TimeSpan.FromSeconds(8));
        return data.GetProperty("operation").GetString()!;
    }

    public static async Task RunAsync(string python, string parent)
    {
        var path = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../ipc_worker.py"));
        var root = Directory.CreateDirectory(Path.Combine(parent, "进程 测试")).FullName;
        MarketWorker Create() => new(python, path, root, TimeSpan.FromMilliseconds(1500));
        Environment.SetEnvironmentVariable("KLINE_ALPACA_FILE", "unrelated-fixture");
        Environment.SetEnvironmentVariable("APCA_API_KEY_ID", "fixture-key");
        Environment.SetEnvironmentVariable("APCA_API_SECRET_KEY", "fixture-secret");
        try
        {
            await using (var worker = Create())
            {
                if (await Call(worker, "行情 · 上海") != "行情 · 上海") throw new InvalidDataException();
                var held = Call(worker, "hold");
                if (await Call(worker, "release") != "release" || await held != "hold")
                    throw new InvalidDataException("Out of order");
                try
                {
                    await Call(worker, "hold");
                    throw new InvalidDataException("Missing reply timeout");
                }
                catch (OperationCanceledException) { }
                if (await Call(worker, "release") != "release" || await Call(worker, "stderr") != "stderr")
                    throw new InvalidDataException("Late reply or stderr blocked");
                var waiting = Call(worker, "hold");
                var exit = Call(worker, "exit");
                foreach (var task in new[] { waiting, exit })
                {
                    try { await task; throw new InvalidDataException("Worker exit missed"); }
                    catch (EndOfStreamException) { }
                }
                if (worker.IsRunning) throw new InvalidDataException("Dead process marked alive");
            }
            foreach (var op in new[] { "malformed", "invalid", "duplicate", "bad-utf8", "oversize" })
            {
                await using var invalid = Create();
                try { await Call(invalid, op); throw new InvalidDataException("Accepted reply " + op); }
                catch (EndOfStreamException) { }
                if (invalid.IsRunning) throw new InvalidDataException("Invalid worker reusable");
            }
            var stubborn = Create();
            await Call(stubborn, "unresponsive");
            var timer = Stopwatch.StartNew();
            await Task.WhenAll(stubborn.DisposeAsync().AsTask(), stubborn.DisposeAsync().AsTask()).WaitAsync(TimeSpan.FromSeconds(7));
            await stubborn.DisposeAsync();
            if (stubborn.IsRunning || timer.Elapsed.TotalSeconds > 6) throw new InvalidDataException("Shutdown hung");
            try { await Call(stubborn, "late"); throw new InvalidDataException("Accepted after shutdown"); }
            catch (EndOfStreamException) { }
        }
        finally
        {
            foreach (var key in new[] { "KLINE_ALPACA_FILE", "APCA_API_KEY_ID", "APCA_API_SECRET_KEY" })
                Environment.SetEnvironmentVariable(key, null);
        }
        Console.WriteLine("PASS subprocess UTF-8, isolated credentials, late/out-of-order replies, protocol errors, large frames, timeout, exit and repeated shutdown");
    }
}
