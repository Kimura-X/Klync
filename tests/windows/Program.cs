using System.Text;
using System.Text.Json;
using Klync.Core;

if (args is ["--backup-crypto", var operation])
{
    Environment.ExitCode = BackupCrypto.Run(operation);
    return;
}
Console.OutputEncoding = new UTF8Encoding(false);
Console.InputEncoding = new UTF8Encoding(false);
static void Check(bool pass, string message)
{
    if (!pass) throw new InvalidOperationException(message);
}
using var temp = new Scratch();
var root = Path.Combine(temp.FullName, "新用户 Klync");
Directory.CreateDirectory(root);
foreach (var key in new[] { "KLINE_ALPACA_FILE", "APCA_API_KEY_ID", "APCA_API_SECRET_KEY" })
    Environment.SetEnvironmentVariable(key, null);
var workerPath = Path.GetFullPath(Path.Combine(args[0], "backend", "market_request.py"));
var python = Environment.GetEnvironmentVariable("KLYNC_PYTHON") ?? (OperatingSystem.IsWindows() ? "python" : "python3");
if (args.Length == 3 && args[1] is "--export-fixtures" or "--check-backups")
{
    string fixtures = await new BackupChecks().RunAsync(args[2], root, python, workerPath);
    Console.WriteLine(args[1] == "--export-fixtures" ? fixtures :
        "PASS Windows v1 backup UI boundary, two original Mac scopes, cancellation, tamper, replacement, export and undo");
    return;
}
if (args.Contains("--ui"))
    workerPath = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../offline_worker.py"));
await using var worker = new MarketWorker(python, workerPath, root);
var store = new WorkspaceStore(root);
var bridge = new DesktopBridge(store, worker.QueryAsync, (_, _) => true);
var file = Path.Combine(root, "workspace.json");
async Task<JsonElement> Message(string channel, object body)
{
    var json = JsonSerializer.Serialize(new { id = 3, channel, body });
    var result = await bridge.HandleAsync(DesktopBridge.Index, json);
    Check(result != null, "missing bridge response");
    return JsonSerializer.Deserialize<JsonElement>(result!);
}
if (args.Contains("--ui"))
{
    // Keep the full transport and backend. The test launcher replaces external feeds.
    var tray = new TrayBridge();
    var dialogs = new FixtureDialogs(temp.FullName, root);
    var transfer = new BackupService(store, () => worker, dialogs);
    transfer.Restored += dialogs.Record;
    var ui = new DesktopBridge(store, worker.QueryAsync, (action, body) =>
    {
        if (action == "theme_catalog") return ThemeFile.Catalog(args[0]);
        if (action == "png") return ChartSnapshot.Read(body).SuggestedName != "Klync.png";
        if (action is "menubar_sync" or "menubar_status") tray.Update(action, body);
        return action != "show_backups";
    }, transfer);
    while (await Console.In.ReadLineAsync() is { } line)
    {
        using var envelope = JsonDocument.Parse(line);
        if (envelope.RootElement.TryGetProperty("newDocument", out _))
        {
            ui.ResetPage();
            tray.Reset();
            continue;
        }
        if (envelope.RootElement.TryGetProperty("tray", out var command))
            Console.WriteLine(JsonSerializer.Serialize(new { tray = tray.Command(TrayBridge.Page, command.GetRawText()) }));
        else Console.WriteLine(await ui.HandleAsync(DesktopBridge.Index, line));
    }
    await store.DrainAsync();
    return;
}

await UpdateChecks.Run(root, python);
await ProfileChecks.Run(temp.FullName);
await new BackupChecks().CheckLostAckAsync(python, temp.FullName);
SnapshotChecks.Run(root, args[0], python);
long ticket = 0;
var timeoutLimit = TimeSpan.FromSeconds(3);
var flushing = bridge.FlushAsync(id => ticket = id, timeoutLimit);
Check(bridge.Flushing && ticket > 0, "missing flush request");
await Message("workspace", new { action = "flush_complete", ticket = ticket + 1, ok = true });
Check(!flushing.IsCompleted, "stale flush accepted");
await Message("workspace", new { action = "flush_complete", ticket, ok = true });
Check(await flushing && !bridge.Flushing, "flush ack");
var aborted = bridge.FlushAsync(_ => { }, timeoutLimit);
bridge.ResetPage();
Check(!await aborted && !await bridge.FlushAsync(_ => { }, TimeSpan.FromMilliseconds(30)), "reload and timeout");
Console.WriteLine("PASS desktop exit barrier, stale page, timeout and reset");
foreach (var action in new[] { "about", "minimize", "quit", "update_status", "check_update", "release_seen", "guide_seen", "paper_focus_main", "paper_resume" })
{
    Check((await Message("workspace", new { action })).GetProperty("result").GetBoolean(), "window action");
    Check((await Message("workspace", new { action, force = true })).TryGetProperty("error", out _), "window action extras");
}
Check((await Message("workspace", new { action = "update_auto", enabled = false })).GetProperty("result").GetBoolean(), "auto preference");
Check((await Message("workspace", new { action = "skip_update", version = "1.3.10" })).GetProperty("result").GetBoolean(), "skip version");
foreach (object bad in new object[] {
    new { action = "update_auto", enabled = 1 },
    new { action = "skip_update" },
    new { action = "skip_update", version = 1 },
    new { action = "skip_update", version = "1.03.10" },
    new { action = "skip_update", version = "1.3.10", url = "https://example.com/" },
    new { action = "check_update", url = "https://example.com/" },
    new { action = "install_update" },
    new { action = "copy_text", text = "a\0b" },
    new { action = "copy_text", text = "x", path = file },
    new { action = "menubar_copy_result", payload = new { reqId = "a", ok = true, text = "private" } },
    new { action = "menubar_copy_result", payload = new { reqId = "a", ok = "true" } },
    new { action = "menubar_copy_result", payload = new { reqId = "", ok = false } },
    new { action = "png", data = "a", filename = "x.png", path = file },
    new { action = "theme_catalog", url = "elsewhere" },
    new { action = "import_theme", path = "elsewhere" }, new { action = "export_theme", text = "{}" },
    new { action = "export_theme", text = new string('界', 5500) },
    new { action = "theme", theme = "unknown" }, new { action = "fullscreen", exit = 1 }
})
    Check((await Message("workspace", bad)).TryGetProperty("error", out _), "invalid native system action");
Check(await bridge.HandleAsync("https://klync.example.bad/index.html", "{}") is null, "origin");
Check((await Message("workspace", new { action = "import_theme" })).GetProperty("result").GetBoolean(), "theme import");
var themeText = JsonSerializer.Serialize(new { schemaVersion = 2, name = "主题", @base = "light", style = "glass", colors = new {} });
Check((await Message("workspace", new { action = "export_theme", text = themeText })).GetProperty("result").GetBoolean(), "theme export");
var localTheme = Path.Combine(temp.FullName, "隔离主题" + ThemeFile.Suffix);
Directory.CreateDirectory(root);
foreach (var sample in new[] { "Glacier", "InkGold" })
{
    var fileName = Path.Combine("docs", "themes", sample + ThemeFile.Suffix);
    var fixture = ThemeFile.Read(fileName);
    ThemeFile.Save(localTheme, fixture);
    Check(File.ReadAllBytes(localTheme).SequenceEqual(File.ReadAllBytes(fileName)), "shared v1/v2 UTF-8 theme bytes");
}
foreach (var fileName in new[] { "Mist" + ThemeFile.PaletteSuffix, "Reading" + ThemeFile.StyleSuffix })
{
    string original = Path.Combine("docs", "themes", fileName);
    string text = ThemeFile.Read(original);
    string destination = Path.Combine(temp.FullName, fileName);
    Check((await Message("workspace", new { action = "export_theme", text })).GetProperty("result").GetBoolean(), "export part");
    ThemeFile.Save(destination, text);
    Check(ThemeFile.Read(destination) == text && File.ReadAllBytes(destination).SequenceEqual(File.ReadAllBytes(original)),
          "independent style / palette UTF-8 round trip");
    try { ThemeFile.Save(localTheme, text); throw new Exception("wrong export suffix"); } catch (InvalidDataException) { }
    File.WriteAllText(localTheme, text);
    try { ThemeFile.Read(localTheme); throw new Exception("wrong import suffix"); } catch (InvalidDataException) { }
}
ThemeFile.Save(localTheme, themeText);
Check(ThemeFile.Read(localTheme) == themeText, "theme UTF-8 round trip");
File.WriteAllBytes(localTheme, new byte[16385]);
try { ThemeFile.Read(localTheme); throw new Exception("oversized theme"); } catch (InvalidDataException) { }
File.WriteAllBytes(localTheme, [0xff, 0xff]);
try { ThemeFile.Read(localTheme); throw new Exception("invalid UTF-8"); } catch (DecoderFallbackException) { }
try { ThemeFile.Save(localTheme + ".txt", themeText); throw new Exception("theme extension"); } catch (InvalidDataException) { }
File.Delete(localTheme);
Check(await bridge.HandleAsync(DesktopBridge.Index + "?redirect", "{}") is null, "unexpected page");
var save = new { action = "save", value = new { watch = new[] { new { source = "ashare", symbol = "SH000001", name = "上证指数" } } } };
Check((await Message("workspace", save)).TryGetProperty("error", out _) && !File.Exists(file), "save without load");
Check(!(await Message("workspace", new { action = "load" })).TryGetProperty("error", out _), "fresh load");
Check((await Message("workspace", save)).GetProperty("result").GetBoolean(), "first save");
var concurrent = Enumerable.Range(0, 12).Select(n => store.SaveAsync(JsonSerializer.SerializeToElement(new
{
    watch = save.value.watch, revision = n
}))).ToArray();
await Task.WhenAll(concurrent);
var loaded = await new WorkspaceStore(root).LoadAsync();
Check(loaded.GetProperty("revision").GetInt32() == 11 && loaded.GetProperty("watch")[0].GetProperty("name").GetString() == "上证指数", "save ordering");
Check(!Directory.EnumerateFiles(root, "*.tmp").Any(), "temporary files");
var editTime = File.GetLastWriteTimeUtc(file);
var edited = (await File.ReadAllTextAsync(file)).Replace("\"revision\":11", "\"revision\":88");
Check(edited.Contains("\"revision\":88"), "edit fixture");
await File.WriteAllTextAsync(file, edited);
File.SetLastWriteTimeUtc(file, editTime);
var conflict = await Message("workspace", save);
Check(conflict.TryGetProperty("error", out var warning) && warning.GetString()!.Contains("已更改") &&
    await File.ReadAllTextAsync(file) == edited, "same length and timestamp external edit");
await store.LoadAsync();
File.Delete(file);
Check((await Message("workspace", save)).TryGetProperty("error", out _) && !File.Exists(file), "external deletion");
await store.LoadAsync();
await File.WriteAllTextAsync(file, edited);
Check((await Message("workspace", save)).TryGetProperty("error", out _) && await File.ReadAllTextAsync(file) == edited,
    "unexpected external file before first save");
await store.LoadAsync();
Check((await Message("workspace", save)).GetProperty("result").GetBoolean(), "fresh load permits saving");
Check(!Directory.EnumerateFiles(root, "*.tmp").Any(), "conflict left temp files");
Console.WriteLine("PASS newer file, deletion and replacement before first save protected until reload");
await SaveChecks.RunAsync(root);
await File.WriteAllTextAsync(file, "{broken");
Check((await Message("workspace", new { action = "load" })).TryGetProperty("error", out _), "corrupt load");
Check((await Message("workspace", save)).TryGetProperty("error", out _) && await File.ReadAllTextAsync(file) == "{broken", "overwrite blocked");
var protectedRoot = Path.Combine(root, "保护");
Directory.CreateDirectory(protectedRoot);
var protectedFile = Path.Combine(protectedRoot, "workspace.json");
var protectedStore = new WorkspaceStore(protectedRoot);
var protectedBridge = new DesktopBridge(protectedStore, worker.QueryAsync, (_, _) => false);
async Task<bool> Guarded(object body)
{
    var envelope = JsonSerializer.Serialize(new { id = 1, channel = "workspace", body });
    var result = await protectedBridge.HandleAsync(DesktopBridge.Index, envelope);
    return JsonSerializer.Deserialize<JsonElement>(result!).TryGetProperty("error", out _);
}
await protectedStore.LoadAsync();
var pendingFolder = Directory.CreateDirectory(Path.Combine(protectedRoot, ".restore-pending"));
Check(await Guarded(save) && await Guarded(new { action = "load" }) && !File.Exists(protectedFile),
    "pending recovery cannot be overwritten");
pendingFolder.Delete();
var other = Path.Combine(root, "external.json");
await File.WriteAllTextAsync(other, """{"watch":[],"private":true}""");
if (!OperatingSystem.IsWindows())
{
    File.CreateSymbolicLink(protectedFile, other);
    Check(await Guarded(new { action = "load" }) && await Guarded(save), "workspace symlink");
    File.Delete(protectedFile);
}
var cases = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../invalid-workspaces.json"));
var malformed = JsonSerializer.Deserialize<JsonElement[]>(await File.ReadAllTextAsync(cases))!;
foreach (string invalid in new[] { """{"watch":[],"watch":[]}""", """{"watch":[],"drawings":"oops"}""",
    """{"watch":[{"source":"ashare","symbol":""}]}""", """{"watch":[],"alerts":[null]}""" }.Concat(malformed.Select(item => item.GetRawText())))
{
    await File.WriteAllTextAsync(protectedFile, invalid);
    Check(await Guarded(new { action = "load" }) && await Guarded(save) &&
        await File.ReadAllTextAsync(protectedFile) == invalid, "damaged workspace shape");
}
await File.WriteAllTextAsync(protectedFile, "{\"watch\":[]}");
await protectedStore.LoadAsync();
foreach (var value in malformed)
    Check(await Guarded(new { action = "save", value }) &&
        await File.ReadAllTextAsync(protectedFile) == "{\"watch\":[]}", "damaged save must be rejected");
Console.WriteLine("PASS same nested workspace cases blocked at local load and save");
var attempts = new object[] {
    new { op = "get_settings", localTransfer = true },
    new { op = "restore", path = file },
    new { op = "paper_submit_order" },
    new { op = "live_order" },
    new { op = "desktop_ready" },
    new { op = "run_script", code = "", localTransfer = true },
    new { op = "get_settings", q = new string('x', 66000) }
};
foreach (var payload in attempts)
    Check((await Message("workspace", new { action = "backend", payload })).TryGetProperty("error", out _), "rejected backend operation");
Check((await Message("marketBars", new { source = "binance", symbol = "ETH/USDT", period = "1h", op = "save_sources" }))
    .TryGetProperty("error", out _), "market operation injection");
var preflight = await worker.QueryAsync(JsonSerializer.SerializeToElement(new { op = "desktop_ready" }));
Check(preflight.GetProperty("ready").GetBoolean(), "native startup checks independent of settings");
var prefs = await Message("workspace", new { action = "backend", payload = new { op = "save_sources", ashare_provider = "sina" } });
Check(!prefs.TryGetProperty("error", out _) && File.Exists(Path.Combine(root, "config", "sources.json")), "config location");
var results = await Task.WhenAll(Enumerable.Range(1, 12).Select(i => worker.QueryAsync(JsonSerializer.SerializeToElement(
    i % 2 == 0 ? (object)new { op = "get_settings" } : new { op = "unknown" }))));
for (var i = 0; i < results.Length; ++i)
{
    Check(i % 2 == 0 ? results[i].TryGetProperty("error", out _)
        : results[i].GetProperty("sources").GetProperty("ashare_provider").GetString() == "sina", "worker message ids");
}
Console.WriteLine("PASS workspace, corruption guard, origin, operation allowlist, request correlation and local Python settings");
const string submission = "https://github.com/Kimura-X/Klync/issues/new?title=Klync%20Theme%20-%20Test&body=";
string draft = submission + Uri.EscapeDataString("```json\n" + themeText + "\n```");
Check(DesktopBridge.CanOpenThemeDraft(DesktopBridge.Index, draft, true), "theme draft");
Check(!DesktopBridge.CanOpenThemeDraft(DesktopBridge.Index, draft, false) &&
      !DesktopBridge.CanOpenThemeDraft("https://klync.example/menubar.html", draft, true), "draft origin and gesture");
foreach (var altered in new[] { draft.Replace("github.com", "github.com.example"), draft + "&labels=unrelated",
    draft + "#extra", draft.Replace("Klync/issues", "Another/issues"), submission + "plain",
    submission + Uri.EscapeDataString("```json\n{}\n```"), draft + new string('a', 4096) })
    Check(!DesktopBridge.CanOpenThemeDraft(DesktopBridge.Index, altered, true), "invalid submission link");
Console.WriteLine("PASS fixed theme draft destination, main window gesture, JSON envelope and size limit");
foreach (var allowed in new[] { "https://www.bls.gov/schedule/2026/12_sched_list.htm",
        "https://www.bls.gov/news.release/archives/empsit_12042026.htm",
        "https://www.bea.gov/news/schedule", "https://www.bea.gov/news/schedule/next-year", "https://www.bea.gov/news/archive",
        "https://www.bea.gov/news/2026/gross-domestic-product-third-quarter" })
{
    Check(DesktopBridge.CanOpenCalendar(DesktopBridge.Index, allowed, true), "official calendar link");
    Check(!DesktopBridge.CanOpenCalendar(DesktopBridge.Index, allowed, false) &&
        !DesktopBridge.CanOpenCalendar("https://klync.example/menubar.html", allowed, true), "calendar origin and gesture");
    foreach (var altered in new[] { allowed + "?tracking", allowed + "#x", allowed + "/../else",
        allowed.Replace("https:", "http:"), allowed.Replace(".gov/", ".gov.example/"), allowed + "\n" })
        Check(!DesktopBridge.CanOpenCalendar(DesktopBridge.Index, altered, true), "unexpected external link");
}
Console.WriteLine("PASS BLS/BEA links require a local main-view gesture and an exact official URL");
foreach (var mode in new[] { "dark", "light", "dark-red", "light-green", "light-red", "dark-green" })
    Check((await Message("workspace", new { action = "icon", mode })).GetProperty("result").GetBoolean(), "icon theme");
foreach (var mode in new[] { "auto", "", "../Klync", "light.png", "C:\\file.ico" })
    Check((await Message("workspace", new { action = "icon", mode })).TryGetProperty("error", out _), "invalid icon name");
var prompts = new List<string>();
var calls = new List<string>();
bool confirm = false;
var plugins = new DesktopBridge(store, payload => {
    calls.Add(payload.GetProperty("op").GetString()!);
    return Task.FromResult(JsonSerializer.SerializeToElement(new { ok = true }));
}, (action, _) => { prompts.Add(action); return confirm; });
foreach (var pluginOp in new[] { "ai_plugin_update", "ai_plugin_rollback" })
{
    var wire = JsonSerializer.Serialize(new { id = 8, channel = "workspace", body = new { action = "backend", payload = new { op = pluginOp } } });
    confirm = false;
    int count = calls.Count;
    var cancelled = await plugins.HandleAsync(DesktopBridge.Index, wire);
    Check(prompts.LastOrDefault() == pluginOp && calls.Count == count && JsonSerializer.Deserialize<JsonElement>(cancelled!).GetProperty("result")
        .TryGetProperty("error", out _), "plugin code change requires native confirmation");
    confirm = true;
    await plugins.HandleAsync(DesktopBridge.Index, wire);
    Check(calls.Count == count + 1 && calls.Last() == pluginOp, "confirmed plugin operation");
}
var status = await Message("workspace", new { action = "backend", payload = new { op = "ai_plugin_status" } });
Check(status.GetProperty("result").GetProperty("skillsCount").GetInt32() == 23, "bundled plugin");
var matrix = await Message("workspace", new { action = "backend", payload = new { op = "ai_run_tool", tool = "terminal_value" } });
Check(matrix.GetProperty("result").GetProperty("result").GetProperty("raw").GetString()?.Length > 0, "terminal value CLI");
Console.WriteLine("PASS plugin native confirmation and offline tool CLI");
Check((await Message("workspace", new { action = "price_alert", text = "本机价格提醒" }))
    .GetProperty("result").GetBoolean(), "local notification");
foreach (var invalid in new object[] { new { action = "price_alert", text = "line\nbreak" },
    new { action = "price_alert", text = new string('a', 181) }, new { action = "price_alert", text = "test", uri = "file:" } })
    Check((await Message("workspace", invalid)).TryGetProperty("error", out _), "notification boundaries");
TrayChecks.Run(root);
await WorkerChecks.RunAsync(python, root);
await PaperChecks.Run(bridge, root);
if (args.Contains("--live"))
{
    await Message("workspace", new { action = "backend", payload = new { op = "save_sources", ashare_provider = "auto" } });
    var queries = new[] { new { source = "ashare", symbol = "SH000001", period = "1d" },
                          new { source = "okx", symbol = "ETH/USDT", period = "1h" } };
    foreach (var request in queries)
    {
        var data = (await Message("marketBars", request)).GetProperty("result");
        Check(!data.TryGetProperty("error", out var error), request.source + " " + error.ToString());
        int count = data.GetProperty("bars").GetArrayLength();
        Check(count > 0, "empty market data");
        Console.WriteLine($"PASS {request.source} {request.period} returned {count} candles");
    }
}

sealed class Scratch : IDisposable
{
    private readonly DirectoryInfo dir = Directory.CreateTempSubdirectory("Klync-");
    public string FullName => dir.FullName;
    public void Dispose() => dir.Delete(true);
}
