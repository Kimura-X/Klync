using System.Text;
using System.Text.RegularExpressions;
using System.Text.Json;

namespace Klync.Core;

public sealed class DesktopBridge(
    WorkspaceStore workspace,
    Func<JsonElement, Task<JsonElement>> query,
    Func<string, JsonElement, object> native,
    BackupService? backup = null, Func<bool>? installing = null)
{
    public const string Host = "klync.example";
    public const string Index = "https://" + Host + "/index.html";
    private static readonly JsonDocumentOptions Strict = new() { AllowDuplicateProperties = false };
    public static bool Trusted(string? uri) => uri == Index;
    public static bool CanOpenCalendar(string? source, string uri, bool initiated) =>
        initiated && Trusted(source) && uri.Length <= 512 && Regex.IsMatch(uri,
            @"\Ahttps://www\.(bls\.gov/(schedule/[0-9]{4}/[0-9]{2}_sched_list|news\.release/archives/[a-z0-9]+_[0-9]{8})\.htm|bea\.gov/news/(schedule(?:/next-year)?|archive|20[0-9]{2}/[a-z0-9-]+))\z");

    public static bool CanOpenThemeDraft(string? source, string uri, bool initiated)
    {
        const string prefix = "https://github.com/Kimura-X/Klync/issues/new?title=Klync%20Theme%20-%20";
        if (!initiated || !Trusted(source) || uri.Length > 4096 || !uri.StartsWith(prefix, StringComparison.Ordinal) ||
            uri.IndexOfAny(['#', '\r', '\n']) >= 0) return false;
        var parts = uri[prefix.Length..].Split('&');
        if (parts.Length != 2 || !parts[1].StartsWith("body=", StringComparison.Ordinal)) return false;
        string body = Uri.UnescapeDataString(parts[1][5..]);
        if (body.Length <= 12 || !body.StartsWith("```json\n", StringComparison.Ordinal) ||
            !body.EndsWith("\n```", StringComparison.Ordinal)) return false;
        string json = body[8..^4];
        if (json.IndexOfAny(['\r', '\n']) >= 0) return false;
        try { ThemeFile.FileSuffix(json); return true; }
        catch (Exception ex) when (ex is InvalidDataException or JsonException or ArgumentException) { return false; }
    }

    private readonly WorkspacePackets packets = new(workspace);
    private long flushTicket;
    private TaskCompletionSource<bool>? flush;
    public bool Flushing => flush != null;

    public void ResetPage()
    {
        // Only the host can start a new page. A stale renderer sending "load"
        // on its own must not reauthorize writes to other restored stores.
        workspace.ReloadRequired = false;
        packets.NewPage();
        flush?.TrySetResult(false);
    }

    public async Task<bool> FlushAsync(Action<long> request, TimeSpan timeout)
    {
        if (flush != null) throw new InvalidOperationException();
        flush = new(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            request(++flushTicket);
            return await flush.Task.WaitAsync(timeout);
        }
        catch (TimeoutException) { return false; }
        finally { flush = null; }
    }

    private static readonly HashSet<string> Operations = [
        "get_settings", "save_sources", "save_source_item", "delete_source_item", "restore_builtin_sources",
        "batch_quotes", "ashare_timeshare", "market_overview", "stock_ranking", "search_symbols", "search_ashare",
        "save_dingtalk", "test_dingtalk", "push_dingtalk",
        "ai_plugin_status", "ai_plugin_update", "ai_plugin_rollback", "ai_save_config", "ai_list_models", "ai_test_config", "ai_pack_context",
        "ai_run_tool", "ai_start_task", "ai_poll_task", "ai_cancel_task", "ai_list_reports",
        "ai_read_report", "ai_delete_report",
        "list_scripts", "save_script", "delete_script", "run_script",
        "paper_pending", "paper_snapshot", "paper_preview", "paper_confirm", "paper_cancel", "paper_match", "paper_reset"
    ];

    private static string Field(JsonElement obj, string key) =>
        obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(key, out var value)
        && value.ValueKind == JsonValueKind.String ? value.GetString()! : "";

    private static bool Fits(JsonElement body, int max) =>
        body.ValueKind == JsonValueKind.Object && Encoding.UTF8.GetByteCount(body.GetRawText()) <= max;

    public async Task<string?> HandleAsync(string source, string json)
    {
        if (!Trusted(source) || json.Length > 24 * 1024 * 1024) return null;
        long id = 0;
        try
        {
            using var message = JsonDocument.Parse(json, Strict);
            var obj = message.RootElement;
            if (obj.ValueKind != JsonValueKind.Object || !obj.TryGetProperty("id", out var token) ||
                token.ValueKind != JsonValueKind.Number || !token.TryGetInt64(out id) || id <= 0) return null;
            var body = obj.GetProperty("body");
            object result = await DispatchAsync(Field(obj, "channel"), body);
            return JsonSerializer.Serialize(new { id, result });
        }
        catch (Exception ex)
        {
            if (id <= 0) return null;
            string error = ex switch
            {
                BackupException => ex.Message,
                OperationCanceledException or TimeoutException => "行情服务响应超时，请稍后重试。",
                EndOfStreamException => "行情后台已退出，请检查 Python 及 tzdata 后重试。",
                UnauthorizedAccessException => "没有访问本机文件的权限。",
                IOException => "本机文件或行情进程读写失败，请检查可用空间和权限。",
                _ => "请求无效或当前版本暂不支持此操作。"
            };
            return JsonSerializer.Serialize(new { id, error });
        }
    }

    private async Task<object> DispatchAsync(string channel, JsonElement body)
    {
        if (backup?.Restoring == true) throw new BackupException("正在恢复工作台。");
        // A worker can exit after a successful file replacement but before the
        // acknowledgement. An old chart must not match orders in a new ledger.
        if (workspace.ReloadRequired)
            throw new BackupException("导入后需要重新加载工作区，请稍后重试。");
        if (channel == "marketBars")
        {
            if (!Fits(body, 1024) || body.EnumerateObject().Any(p =>
                    p.Name is not ("source" or "symbol" or "period" or "before" or "refresh") ||
                    p.Value.ValueKind != JsonValueKind.String) ||
                Field(body, "source").Length == 0 || Field(body, "period").Length == 0 ||
                Field(body, "symbol").Length == 0) throw new InvalidDataException();
            return await query(body);
        }
        if (channel != "workspace") throw new InvalidDataException();
        string action = Field(body, "action");
        switch (action)
        {
            case "flush_complete":
                if (body.EnumerateObject().Count() != 3 || !body.GetProperty("ticket").TryGetInt64(out long ticket))
                    throw new InvalidDataException();
                return ticket == flushTicket && flush?.TrySetResult(body.GetProperty("ok").GetBoolean()) == true;
            case "load":
                if (body.TryGetProperty("token", out _)) return await packets.ReadAsync(body);
                packets.NewPage();
                return await workspace.LoadAsync();
            case "load_part": return packets.Continue(body);
            case "save_part": return await packets.WriteAsync(body);
            case "save":
                await packets.SaveAsync(body.GetProperty("value"));
                return true;
            case "backend":
                var request = body.GetProperty("payload");
                string op = Field(request, "op");
                int limit = op switch
                {
                    "run_script" or "save_script" => 512 * 1024,
                    "ai_pack_context" or "ai_start_task" or "ai_run_tool" => 2 * 1024 * 1024,
                    _ => 65536
                };
                if (!Fits(request, limit) || !Operations.Contains(op) ||
                    request.TryGetProperty("localTransfer", out _)) throw new InvalidDataException();
                if (op is "ai_plugin_update" or "ai_plugin_rollback")
                {
                    if (request.EnumerateObject().Count() != 1) throw new InvalidDataException();
                    if (native(op, request) is not true)
                        return new { error = "已取消插件操作，当前版本未变。" };
                }
                return await query(request);
            case "export_backup" or "import_backup":
                if (installing?.Invoke() == true) throw new BackupException("正在更新应用，请稍后再试。");
                packets.Reset();
                bool exporting = action == "export_backup";
                if (backup == null || !Fits(body, 256) || body.EnumerateObject().Any(p =>
                    p.Name != "action" && (!exporting || p.Name != "connections" ||
                    p.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))))
                    throw new InvalidDataException();
                return await backup.RunAsync(exporting, exporting && body.TryGetProperty("connections", out var flag) && flag.GetBoolean());
            case "update_auto":
                if (body.EnumerateObject().Count() != 2 ||
                    body.GetProperty("enabled").ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new InvalidDataException();
                return native(action, body);
            case "skip_update":
                if (body.EnumerateObject().Count() != 2 || !UpdateChannel.ValidVersion(Field(body, "version")))
                    throw new InvalidDataException();
                return native(action, body);
            case "update_status" or "check_update" or "release_seen" or "guide_seen":
            case "paper_focus_main" or "paper_resume":
            case "show_backups" or "about" or "minimize" or "quit":
                if (body.EnumerateObject().Count() != 1) throw new InvalidDataException();
                return native(action, body);
            case "price_alert":
                string text = Field(body, "text");
                if (body.EnumerateObject().Count() != 2 || text.Length is 0 or > 180 || text.Any(char.IsControl))
                    throw new InvalidDataException();
                return native(action, body);
            case "menubar_copy_result":
                var receipt = body.GetProperty("payload");
                string requestId = Field(receipt, "reqId");
                if (body.EnumerateObject().Count() != 2 || receipt.EnumerateObject().Count() != 2 ||
                    requestId.Length is 0 or > 256 || requestId.Any(char.IsControl) ||
                    receipt.GetProperty("ok").ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new InvalidDataException();
                return native(action, body);
            case "menubar_sync" or "menubar_status" or "menubar_chart_data":
                if (!Fits(body, action == "menubar_sync" ? 8 * 1024 * 1024 : 1024 * 1024) ||
                    body.EnumerateObject().Count() != 2 ||
                    (action == "menubar_status" ? Field(body, "text").Length is 0 or > 256 :
                        body.GetProperty("payload").ValueKind != JsonValueKind.Object))
                    throw new InvalidDataException();
                return native(action, body);
            case "icon":
                if (!Fits(body, 128) || body.EnumerateObject().Count() != 2 ||
                    Field(body, "mode") is not ("dark" or "dark-green" or "dark-red" or "light" or "light-green" or "light-red"))
                    throw new InvalidDataException();
                return native(action, body);
            case "theme_catalog":
            case "import_theme":
                if (body.EnumerateObject().Count() != 1) throw new InvalidDataException();
                return native(action, body);
            case "export_theme":
                if (body.EnumerateObject().Count() != 2) throw new InvalidDataException();
                ThemeFile.FileSuffix(Field(body, "text"));
                return native(action, body);
            case "theme":
                if (body.EnumerateObject().Count() != 2 || Field(body, "theme") is not ("light" or "dark" or "black" or "nord"))
                    throw new InvalidDataException();
                return native(action, body);
            case "fullscreen":
                if (body.EnumerateObject().Any(p => p.Name != "action" &&
                    (p.Name != "exit" || p.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))))
                    throw new InvalidDataException();
                return native(action, body);
            case "png":
                if (body.EnumerateObject().Count() != 3 || Field(body, "filename").Length is 0 or > 512 ||
                    !Field(body, "data").StartsWith("data:image/png;base64,", StringComparison.Ordinal))
                    throw new InvalidDataException();
                return native(action, body);
            case "copy_text":
                string copy = Field(body, "text");
                if (body.EnumerateObject().Count() != 2 || copy.Length is 0 or > 1_000_000 || copy.Contains('\0'))
                    throw new InvalidDataException();
                return native(action, body);
            default: throw new InvalidDataException();
        }
    }
}
