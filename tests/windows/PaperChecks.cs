using System.Text.Json;
using Klync.Core;

internal static class PaperChecks
{
    public static async Task Run(DesktopBridge bridge, string root)
    {
        static void Check(bool pass, string reason)
        {
            if (!pass) throw new InvalidOperationException(reason);
        }
        async Task<JsonElement> Send(object payload)
        {
            var json = JsonSerializer.Serialize(new { id = 40, channel = "workspace", body = new { action = "backend", payload } });
            var reply = await bridge.HandleAsync(DesktopBridge.Index, json);
            var message = JsonSerializer.Deserialize<JsonElement>(reply!);
            Check(message.TryGetProperty("result", out var result), "paper operation rejected by bridge");
            return result;
        }

        const string ccy = "USDT", source = "binance", symbol = "ETH/USDT";
        var ledger = Path.Combine(root, "Paper", "ledger.sqlite3");
        var workspace = Path.Combine(root, "workspace.json");
        string original = File.ReadAllText(workspace);
        Check((await Send(new { op = "paper_pending" })).GetProperty("pending").GetArrayLength() == 0 &&
            !File.Exists(ledger), "opening chart must not create an account");
        foreach (var unit in new[] { "USDT", "USDC", "USD", "CNY", "HKD" })
        {
            var account = await Send(new { op = "paper_snapshot", ccy = unit });
            Check(account.GetProperty("cash").GetString() == "100000" &&
                account.GetProperty("pending").GetArrayLength() == 0, "independent initial balances");
        }
        long stamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var expired = await Send(new { op = "paper_confirm", ccy, source, symbol, side = "buy", price = "1",
            qty = "1", revision = 0, quoteAt = stamp - 16000 });
        Check(expired.TryGetProperty("error", out _), "old quote");
        object Order(string op, int revision) => new { op, ccy, source, symbol, side = "buy", price = "100",
            qty = "2", revision, quoteAt = stamp, kind = "limit", limitPrice = "50" };
        var preview = await Send(Order("paper_preview", 0));
        Check(preview.GetProperty("fee").GetString() == "0.10000000" &&
            !(await Send(new { op = "paper_pending" })).GetProperty("pending").EnumerateArray().Any(),
            "preview must not place orders");
        var pairs = await Task.WhenAll(Send(Order("paper_confirm", 0)), Send(Order("paper_confirm", 0)));
        Check(pairs.Count(p => p.TryGetProperty("error", out _)) == 1, "stale revision");
        var open = pairs.Single(p => p.TryGetProperty("outcome", out _));
        Check(open.GetProperty("frozen").GetString() == "100.10000000", "reserve includes fee");
        var canceled = await Send(new { op = "paper_cancel", orderId = 1, ccy, revision = 1 });
        Check(canceled.GetProperty("available").GetString() == "100000", "cancel releases funds");
        await Send(Order("paper_confirm", 2));
        var fill = await Send(new { op = "paper_match", ccy, source, symbol, price = "49", quoteAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
        Check(fill.GetProperty("matched").GetInt32() == 1 &&
            fill.GetProperty("positions")[0].GetProperty("basis").GetString() == "98.09800000", "match");
        Check((await Send(new { op = "paper_reset", ccy, resetCurrency = "USD", revision = 4 })).TryGetProperty("error", out _), "wrong currency");
        var reset = await Send(new { op = "paper_reset", ccy, resetCurrency = ccy, revision = 4 });
        Check(reset.GetProperty("trades").GetArrayLength() == 0 && reset.GetProperty("cash").GetString() == "100000", "reset");
        Check(File.Exists(ledger) && File.ReadAllText(workspace) == original, "paper must not write workspace");
        Console.WriteLine("PASS paper-only bridge, 5 currencies, expiry, preview, double confirm, fees, cancel, matching, reset and isolation");
    }
}
