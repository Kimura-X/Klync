using System.Text.Json;
using Klync.Core;

internal static class TrayChecks
{
    public static void Run()
    {
        // Screen coordinates are physical pixels. The monitor to the left can have negative bounds.
        foreach (var scale in new[] { 1.0, 1.25, 1.5, 2.0, 2.5 })
        foreach (var (x, y) in new[] { (-1920, -10), (-20, 1000), (5, 1100), (-740, 370) })
        {
            var pos = PopupBounds.Fit(x, y, -1920, -140, 1920, 1080, scale);
            if (pos.Width < 1 || pos.Height < 1 || pos.Left < -1920 || pos.Top < -140 ||
                pos.Left + pos.Width > 0 || pos.Top + pos.Height > 940)
                throw new InvalidOperationException("Tray clipped on a second monitor");
        }
        var tray = new TrayBridge();
        const string coin = "binance:ETH/USDT";
        const string symbol = "ETH/USDT";
        const string source = "binance";
        void Update(bool privacy = false, bool locked = false, bool enabled = true)
        {
            tray.Update("menubar_sync", JsonSerializer.SerializeToElement(new { action = "menubar_sync", payload = new
            {
                enabled, locked, privacyMode = privacy, tickerMode = "pin", statusText = "ETH 2,422.21 +1.2%",
                items = new[] { new { source, symbol, key = coin, watched = true, periods = new[] { "1h", "1d" } },
                   new { source = "ashare", symbol = "SH600111", key = "ashare:SH600111", watched = true, periods = new[] { "1d" } } },
                groups = new[] { new { id = "cn", name = "沪深" }, new { id = "us", name = "海外" } }
            }}));
        }
        void Test(object body, bool expected = true)
        {
            var json = JsonSerializer.Serialize(body);
            if ((tray.Command(TrayBridge.Page, json) != null) != expected ||
                tray.Command(DesktopBridge.Index, json) != null ||
                tray.Command(TrayBridge.Page + "#x", json) != null)
                throw new InvalidOperationException("Unexpected tray command " + json);
        }
        var position = new { action = "save_position", key = coin, qty = 0.001m, cost = 1.25m };
        var move = new { action = "reorder_watch", fromKey = coin, toKey = "ashare:SH600111", groupId = "all", placeAfter = true };
        Test(position, false);
        Update();
        foreach (var action in new[] { "ready", "open_main", "toggle_show_price", "toggle_privacy", "toggle_lock",
                                       "refresh", "open_settings", "check_update", "quit" })
            Test(new { action });
        Test(new { action = "check_update", url = "https://example.com/" }, false);
        Test(new { action = "update_auto", enabled = false }, false);
        Test(new { action = "copy_ai_snapshot", reqId = "rcpt" });
        Test(new { action = "copy_ai_snapshot" }, false);
        Test(new { action = "copy_ai_snapshot", reqId = "rcpt", text = "inject" }, false);
        const string copy = "copy_symbol_snapshot";
        var quote = new { action = copy, reqId = "rcpt", source, symbol, period = "1h" };
        Test(quote);
        Test(new { action = copy, reqId = "rcpt", source = "ashare", symbol = "SH600111", period = "ts" });
        Test(new { action = copy, reqId = "rcpt", source, symbol, period = "ts" }, false);
        Test(new { action = copy, reqId = "rcpt", source, symbol, period = "3m" }, false);
        Test(new { action = copy, reqId = "rcpt", source, symbol = "UNKNOWN", period = "1h" }, false);
        Test(new { action = copy, source, symbol, period = "1h" }, false);
        Test(new { action = copy, reqId = "rcpt", source, symbol, period = "1h", text = "inject" }, false);
        Test(new { action = copy, reqId = "rcpt", source, symbol, period = "1h", positions = true }, false);
        Test(new { action = "open_asset", source, symbol, askAI = true });
        Test(new { action = "load_chart", source, symbol, period = "1h", reqId = "mb_1", refresh = true });
        Test(new { action = "load_chart", source = "ashare", symbol = "SH600111", period = "ts", reqId = "mb_2" });
        Test(new { action = "remove_watch", source, symbol });
        Test(new { action = "edit_position", source, symbol }, false);
        Test(new { action = "open_portfolio" }, false);
        Test(new { action = "set_pnl_currency", currency = "CNY" });
        Test(new { action = "set_ticker_mode", mode = "rotate" });
        Test(new { action = "reorder_group", fromId = "cn", toId = "us", placeAfter = true });
        Test(new { action = "assign_group", key = coin, targetGroupId = "cn", fromGroupId = "all" });
        Test(new { action = "pin", pinned = true });
        Test(position);
        Test(move);
        Test(new { action = "save_position", key = coin, remove = true });
        Test(new { action = "set_pnl_currency", currency = "OTHER" }, false);
        Test(new { action = "open_asset", source, symbol = "NOT-WATCHED" }, false);
        Test(new { action = "open_asset", source, symbol, askAI = "true" }, false);
        Test(new { action = "remove_watch", source, symbol, arbitrary = "other" }, false);
        Test(new { action = "pin", pinned = "true" }, false);
        Test(new { action = "backend", op = "paper_confirm" }, false);
        Test(new { action = "import_backup" }, false);
        Test(new { action = "save_position", key = coin, qty = -1, cost = 10 }, false);
        Test(new { action = "save_position", key = "__proto__", qty = 1, cost = 10 }, false);
        Test(new { action = "assign_group", key = coin, targetGroupId = "missing", fromGroupId = "all" }, false);
        foreach (var text in new[] { "[]", "null", "{", """{"action":"quit","action":"refresh"}""", new string('x', 8193) })
            if (tray.Command(TrayBridge.Page, text) != null) throw new InvalidOperationException("Malformed tray command");
        Update(locked:true);
        Test(move, false);
        Update(privacy:true);
        Test(position, false);
        Test(quote);
        Update(enabled:false);
        Test(quote, false);
        Test(new { action = "refresh" }, false);
        if (tray.Enabled || tray.Status.Length > 0 || tray.Snapshot != null)
            throw new InvalidOperationException("Tray retained a disabled snapshot");
        Console.WriteLine("PASS tray origin, action and asset limits, locking, privacy, invalid payloads and state reset");
    }
}
