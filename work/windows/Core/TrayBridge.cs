using System.Text.Json;

namespace Klync.Core;

/// Separate origin and small protocol. Only currently displayed items can be acted on.
public sealed class TrayBridge
{
    public const string Host = "tray.klync.example";
    public const string Page = "https://" + Host + "/menubar.html";
    public JsonElement? Snapshot { get; private set; }
    public bool Enabled => Snapshot != null;
    public string Status { get; private set; } = "";
    private readonly HashSet<string> groups = new(StringComparer.Ordinal);
    private readonly HashSet<string> assets = new(StringComparer.Ordinal);
    private readonly HashSet<string> watched = new(StringComparer.Ordinal);
    private static readonly JsonDocumentOptions Strict = new() { AllowDuplicateProperties = false, MaxDepth = 4 };

    private static string Text(JsonElement obj, string key) =>
        obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(key, out var field) &&
        field.ValueKind == JsonValueKind.String ? field.GetString()! : "";

    private static bool Flag(JsonElement obj, string key) =>
        obj.TryGetProperty(key, out var field) && field.ValueKind == JsonValueKind.True;

    private static bool Clean(string value) => value.Length is > 0 and <= 256 && !value.Any(char.IsControl);

    public void Reset()
    {
        Snapshot = null;
        Status = "";
        groups.Clear();
        watched.Clear();
        assets.Clear();
    }

    // Call only for messages authenticated by DesktopBridge.
    public void Update(string action, JsonElement body)
    {
        if (action == "menubar_status")
        {
            var text = Text(body, "text");
            if (Snapshot is { } current && Text(current, "tickerMode") == "rotate" && Clean(text)) Status = text;
            return;
        }
        if (action != "menubar_sync") throw new InvalidDataException();
        var state = body.GetProperty("payload");
        if (state.ValueKind != JsonValueKind.Object ||
            !state.TryGetProperty("enabled", out var enabled) ||
            enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
            !state.TryGetProperty("items", out var list) || list.ValueKind != JsonValueKind.Array ||
            !state.TryGetProperty("groups", out var folders) || folders.ValueKind != JsonValueKind.Array)
            throw new InvalidDataException();
        Reset();
        if (!enabled.GetBoolean()) return;
        foreach (var folder in folders.EnumerateArray())
        {
            string id = Text(folder, "id");
            if (Clean(id)) groups.Add(id);
        }
        foreach (var item in list.EnumerateArray())
        {
            string key = Text(item, "key");
            if (!Clean(key) || key != Text(item, "source") + ":" + Text(item, "symbol")) continue;
            assets.Add(key);
            if (Flag(item, "watched")) watched.Add(key);
        }
        Snapshot = state.Clone();
        var status = Text(state, "statusText");
        if (Text(state, "tickerMode") is "pin" or "rotate" && Clean(status)) Status = status;
    }

    private static bool SupportsQuote(JsonElement state, string source, string symbol, string period)
    {
        if (!Clean(source) || !Clean(symbol) || !Clean(period)) return false;
        // The A-share intraday graph uses the daily bars for a text snapshot.
        if (period == "ts")
        {
            if (source != "ashare") return false;
            period = "1d";
        }
        return state.GetProperty("items").EnumerateArray().Any(item =>
            Text(item, "source") == source && Text(item, "symbol") == symbol &&
            item.TryGetProperty("periods", out var list) && list.ValueKind == JsonValueKind.Array &&
            list.EnumerateArray().Any(p => p.ValueKind == JsonValueKind.String && p.GetString() == period));
    }

    public JsonElement? Command(string source, string json)
    {
        if (source != Page || json.Length > 8192 || Snapshot is not { } current) return null;
        try
        {
            using var doc = JsonDocument.Parse(json, Strict);
            var body = doc.RootElement;
            string action = Text(body, "action");
            if (!Clean(action)) return null;
            bool Only(params string[] fields) => body.EnumerateObject().All(p => p.Name == "action" || fields.Contains(p.Name));
            bool Bool(string field, bool optional = false) => body.TryGetProperty(field, out var b)
                ? b.ValueKind is JsonValueKind.True or JsonValueKind.False : optional;
            bool Number(string field, bool positive) => body.TryGetProperty(field, out var n) &&
                n.ValueKind == JsonValueKind.Number && n.TryGetDouble(out var x) && double.IsFinite(x) &&
                (positive ? x > 0 : x >= 0);
            string Get(string field) => Text(body, field);
            bool Group(string field) => Get(field) == "all" || groups.Contains(Get(field));
            string key = Get("source") + ":" + Get("symbol");
            bool unlocked = !Flag(current, "locked");
            bool valid = action switch
            {
                "ready" or "open_main" or "refresh" or "toggle_show_price" or "toggle_privacy" or "toggle_lock" or
                "open_settings" or "check_update" or "quit" => Only(),
                "copy_ai_snapshot" => Only("reqId") && Clean(Get("reqId")),
                "copy_symbol_snapshot" => Only("source", "symbol", "period", "reqId") && Clean(Get("reqId")) &&
                    assets.Contains(key) && SupportsQuote(current, Get("source"), Get("symbol"), Get("period")),
                "pin" => Only("pinned") && Bool("pinned"),
                "set_ticker_mode" => Only("mode") && Get("mode") is "off" or "pin" or "rotate",
                "set_pnl_currency" => Only("currency") && Get("currency") is "native" or "CNY" or "USD",
                "open_asset" => Only("source", "symbol", "askAI") && assets.Contains(key) && Bool("askAI", true),
                "remove_watch" => Only("source", "symbol") && watched.Contains(key),
                "load_chart" => assets.Contains(key) && Clean(Get("reqId")) && Clean(Get("period")) &&
                    (body.TryGetProperty("before", out var cursor)
                        ? Only("source", "symbol", "reqId", "period", "before") && Get("period") != "ts" &&
                          SupportsQuote(current, Get("source"), Get("symbol"), Get("period")) &&
                          cursor.ValueKind == JsonValueKind.Number && cursor.TryGetInt64(out var before) &&
                          before > 0 && before <= DateTimeOffset.UtcNow.AddDays(1).ToUnixTimeMilliseconds()
                        : Only("source", "symbol", "reqId", "period", "refresh") && Bool("refresh", true)),
                "reorder_watch" => unlocked && Only("fromKey", "toKey", "groupId", "placeAfter") &&
                    watched.Contains(Get("fromKey")) && watched.Contains(Get("toKey")) &&
                    Group("groupId") && Bool("placeAfter"),
                "reorder_group" => unlocked && Only("fromId", "toId", "placeAfter") &&
                    groups.Contains(Get("fromId")) && groups.Contains(Get("toId")) && Bool("placeAfter"),
                "assign_group" => unlocked && Only("key", "targetGroupId", "fromGroupId") &&
                    watched.Contains(Get("key")) && groups.Contains(Get("targetGroupId")) && Group("fromGroupId"),
                "save_position" => !Flag(current, "privacyMode") && assets.Contains(Get("key")) &&
                    (Only("key", "remove") && Flag(body, "remove") ||
                     Only("key", "qty", "cost") && Number("qty", true) && Number("cost", false)),
                _ => false
            };
            return valid ? body.Clone() : null;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException) { return null; }
    }
}
