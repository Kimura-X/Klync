using System.Text.Json;
using Klync.Core;

internal static class TrayChecks
{
    public static void Run(string root)
    {
        // Restore by monitor-relative position; dragging and opening work in physical pixels.
        foreach (var area in new[] { new PopupBounds(-1920, -260, 1920, 1080),
                     new PopupBounds(8, 42, 1440, 850), new PopupBounds(-2560, 72, 2560, 1380) })
        foreach (var factor in new[] { 1d, 1.25, 1.5, 2, 2.5 })
        foreach (var x in new[] { 0d, .25, .5, .8, 1 })
        foreach (var y in new[] { 0d, .45, 1 })
        {
            var ball = new FloatingPosition("screen", x, y).Restore(area, factor);
            var panel = ball.Beside(area, factor);
            bool Contains(PopupBounds r) => r.Left >= area.Left && r.Top >= area.Top && r.Width > 0 && r.Height > 0 &&
                r.Left + r.Width <= area.Left + area.Width && r.Top + r.Height <= area.Top + area.Height;
            if (!Contains(ball) || !Contains(panel) ||
                FloatingPosition.Capture("screen", ball, area).Restore(area, factor) != ball)
                throw new InvalidOperationException("Floating layout drifted outside its display");
            if (area.Width >= 2 * (panel.Width + 6 * factor) + ball.Width &&
                ball.Left < panel.Left + panel.Width && panel.Left < ball.Left + ball.Width)
                throw new InvalidOperationException("Floating panel covers its anchor");
        }
        var saved = new FloatingPosition("中文显示器", .36, .65);
        saved.Save(root);
        if (FloatingPosition.Load(root) != saved) throw new InvalidOperationException("Lost floating position");
        string coordinates = Path.Combine(root, "floating-position.json");
        File.WriteAllText(coordinates, """{"Monitor":"A","X":1.5,"Y":0}""");
        if (FloatingPosition.Load(root) != null) throw new InvalidOperationException("Bad display coordinates");
        File.WriteAllText(coordinates, "{");
        if (FloatingPosition.Load(root) != null) throw new InvalidOperationException("Corrupt display coordinates");
        File.Delete(coordinates);
        var portrait = new PopupBounds(-500, 0, 500, 1180);
        var upper = new FloatingPosition("A", .5, .1).Restore(portrait, 1);
        if (upper.Beside(portrait, 1).Top <= upper.Top + upper.Height)
            throw new InvalidOperationException("A portrait screen should expand below the ball");
        var tiny = new PopupBounds(-720, 270, 320, 480);
        var small = saved.Restore(tiny, 2).Beside(tiny, 2);
        if (small != tiny) throw new InvalidOperationException("Tiny display bounds");
        if (FloatingPosition.Dragged(2, 0, 1.5) || !FloatingPosition.Dragged(0, -9, 2))
            throw new InvalidOperationException("A click must not become a drag");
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
        var history = new { action = "load_chart", source = "ashare", symbol = "SH600111", period = "1d", reqId = "mb_3", before = 1700000000000L };
        Test(history);
        Test(history with { before = 0 }, false);
        Test(history with { period = "ts" }, false);
        Test(history with { period = "1w" }, false);
        Test(history with { symbol = "UNKNOWN" }, false);
        Test(new { action = "load_chart", source, symbol, period = "1h", reqId = "mb_4", before = "1700000000000" }, false);
        Test(new { action = "load_chart", source, symbol, period = "1h", reqId = "mb_5", before = history.before, refresh = true }, false);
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
