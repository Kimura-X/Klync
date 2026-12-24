using System.Text.Json;
using System.Text.Json.Nodes;
using Klync.Core;

// Only the native dialogs are substituted. The web router, process boundary, codec, and
// Python snapshot/restore code are the same ones used by the Windows host.
internal sealed class BackupChecks : IBackupDialogs
{
    private BackupInput? choice;
    private bool consent;
    private JsonElement summary;
    private Action? beforeConfirm;
    private Func<BackupInput?>? exportDialog;
    public BackupInput? Choose(bool exporting, bool connections) =>
        exporting && exportDialog != null ? exportDialog() : choice;

    public bool Confirm(JsonElement preview)
    {
        summary = preview;
        beforeConfirm?.Invoke();
        return consent;
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    // A daemon can disappear after the last file move, before the host receives a receipt.
    public async Task CheckLostAckAsync(string python, string parent)
    {
        var path = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../ipc_worker.py"));
        var root = Directory.CreateDirectory(Path.Combine(parent, "进程 测试")).FullName;
        foreach (var fault in new[] { "lost", "incomplete" })
        {
            await File.WriteAllTextAsync(Path.Combine(root, "workspace.json"), """{"watch":[],"old":true}""");
            await using var worker = new MarketWorker(python, path, root);
            choice = new(fault, "synthetic-only");
            consent = true;
            var store = new WorkspaceStore(root);
            var initial = await store.LoadAsync();
            var backup = new BackupService(store, () => worker, this);
            int queries = 0, warnings = 0;
            backup.RestoreInterrupted += () => warnings++;
            var bridge = new DesktopBridge(store, _ => {
                queries++;
                return Task.FromResult(JsonSerializer.SerializeToElement(new { ok = true }));
            }, (_, _) => false, backup);
            async Task<JsonElement> Action(object body)
            {
                var raw = JsonSerializer.Serialize(new { id = 1, channel = "workspace", body });
                return JsonSerializer.Deserialize<JsonElement>((await bridge.HandleAsync(DesktopBridge.Index, raw))!);
            }
            var result = await Action(new { action = "import_backup" });
            Check(result.TryGetProperty("error", out _), "receipt failure was reported as success");
            Check(warnings == 1, "missing native reload warning");
            var edit = new { action = "backend", payload = new { op = "paper_match" } };
            Check((await Action(edit)).TryGetProperty("error", out _) && queries == 0,
                "stale page reached the restored ledger after lost receipt");
            Check((await Action(new { action = "save", value = initial })).TryGetProperty("error", out _),
                "stale page overwrote the restored workspace");
            Check((await Action(new { action = "load" })).TryGetProperty("error", out _),
                "old document cannot reauthorize itself");
            bridge.ResetPage();
            Check((await Action(new { action = "load" })).GetProperty("result").GetProperty("restored").GetBoolean(),
                "restored workspace must survive a missing receipt");
            Check((await Action(edit)).TryGetProperty("result", out _) && queries == 1, "fresh page remained blocked");
        }
        Console.WriteLine("PASS lost and incomplete restore receipts block stale ledger writes until fresh load");
    }

    public async Task<string> RunAsync(string sampleFile, string folder, string python, string script)
    {
        var samples = JsonSerializer.Deserialize<JsonElement>(await File.ReadAllTextAsync(sampleFile));
        var password = samples.GetProperty("testPassword").GetString()!;
        var exports = new Dictionary<string, string>();
        foreach (var scope in new[] { "standard", "connections" })
        {
            bool include = scope == "connections";
            string root = Path.Combine(folder, "临时 用户 # " + scope);
            string config = Path.Combine(root, "config");
            string work = Path.Combine(root, "workspace.json");
            string key = Path.Combine(config, "ai-config.json");
            string report = Path.Combine(root, "ai-reports", "示例", "样例.md");
            string archive = Path.Combine(folder, "换机 " + scope + ".klyncbackup");
            var original = Convert.FromBase64String(samples.GetProperty(scope).GetString()!);
            Directory.CreateDirectory(config);
            await File.WriteAllBytesAsync(archive, original);
            await File.WriteAllTextAsync(work, """{"watch":[],"old":true}""");
            await File.WriteAllTextAsync(key, """{"apiKey":"LOCAL-TEST-ONLY"}""");
            await using var worker = new MarketWorker(python, script, root);
            var store = new WorkspaceStore(root);
            var saved = await store.LoadAsync();
            var backup = new BackupService(store, () => worker, this);
            RestoreNotice? notice = null;
            backup.Restored += observed => notice = observed;
            var bridge = new DesktopBridge(store, worker.QueryAsync, (_, _) => false, backup);
            async Task<JsonElement> Call(object action)
            {
                var json = JsonSerializer.Serialize(new { id = 5, channel = "workspace", body = action });
                var result = await bridge.HandleAsync(DesktopBridge.Index, json);
                Check(result != null && !result.Contains(folder) && !result.Contains("LOCAL-TEST") &&
                    !result.Contains("EXAMPLE-ONLY") && !result.Contains("digest") && !result.Contains("targetExists") && !result.Contains("targetState") && !result.Contains(password) &&
                    !result.Contains("klyncbackup") && !result.Contains("Klync-"), "private native response");
                return JsonSerializer.Deserialize<JsonElement>(result!);
            }
            var import = new { action = "import_backup" };
            async Task MustFail(object action)
            {
                Check((await Call(action)).TryGetProperty("error", out _), "expected rejected backup");
                Check((await File.ReadAllTextAsync(work)).Contains("old"), "original must survive rejection");
            }
            consent = false;
            choice = null;
            Check(!(await Call(import)).GetProperty("result").GetBoolean(), "cancel file");
            await MustFail(new { action = "import_backup", path = archive, password });
            await MustFail(new { action = "export_backup", localTransfer = true });
            await MustFail(new { action = "backend", payload = new { op = "export_target", path = archive } });
            await MustFail(new { action = "export_backup", targetState = "forged" });
            await MustFail(new { action = "backend", payload = new { op = "preview", path = archive } });
            choice = new(archive, password + "-wrong");
            await MustFail(import);
            choice = new(archive, password);
            var damaged = original.ToArray();
            damaged[^1] ^= 1;
            await File.WriteAllBytesAsync(archive, damaged);
            await MustFail(import);
            await File.WriteAllBytesAsync(archive, original);
            Check(!(await Call(import)).GetProperty("result").GetBoolean(), "cancel preview");
            Check(summary.GetProperty("connections").GetBoolean() == include &&
                summary.GetProperty("watch").GetInt32() == 2 && summary.GetProperty("trades").GetInt32() == 1 &&
                summary.GetProperty("scripts").GetInt32() == 1 && summary.GetProperty("reports").GetInt32() == 1,
                "authenticated preview");
            Check(!Directory.Exists(Path.Combine(root, "Backups")) && !File.Exists(report), "preview changed disk");
            consent = true;
            beforeConfirm = () => File.WriteAllBytes(archive, Convert.FromBase64String(
                samples.GetProperty(include ? "standard" : "connections").GetString()!));
            await MustFail(import);
            beforeConfirm = null;
            await File.WriteAllBytesAsync(archive, original);
            beforeConfirm = () => File.WriteAllText(work, """{"watch":[],"old":true,"edited":true}""");
            await MustFail(import);
            Check(!Directory.Exists(Path.Combine(root, "Backups")) && (await File.ReadAllTextAsync(work)).Contains("edited"),
                "stop before overwriting a file modified while the preview was open");
            beforeConfirm = null;
            await File.WriteAllTextAsync(work, saved.GetRawText());
            await store.LoadAsync();
            var restored = await Call(import);
            Check(restored.GetProperty("result").GetBoolean(), "restore");
            Check(notice is { CleanupPending: false, CheckSettings: false }, "native restore notice");
            var recovery = Path.Combine(root, "Backups", notice!.RecoveryName);
            Check(File.Exists(recovery), "verified recovery");
            Check((await Call(new { action = "save", value = saved })).TryGetProperty("error", out _), "stale save");
            Check((await Call(new { action = "backend", payload = new { op = "paper_pending" } })).TryGetProperty("error", out _),
                "a stale page read the new ledger before reload");
            bridge.ResetPage();
            // Traverse the same bounded packets as the WebView2 client. Unknown
            // wide fields must be exposed losslessly, including in the old Mac vector.
            var pieces = new System.Text.StringBuilder();
            while (true)
            {
                var part = (await Call(new { action = pieces.Length == 0 ? "load" : "load_part",
                    token = 80, offset = pieces.Length })).GetProperty("result");
                Check(part.GetProperty("offset").GetInt32() == pieces.Length, "backup page packet order");
                pieces.Append(part.GetProperty("text").GetString());
                if (part.GetProperty("last").GetBoolean()) break;
            }
            var data = JsonNode.Parse(pieces.ToString())!;
            if (data["unknownField"] is { } extra)
                Check(extra["value"]!.GetValue<string>() == "9007199254741009", "lossless extension on page");
            Check(data["watchGroups"]![0]!["name"]!.GetValue<string>() == "中文分组" &&
                data["activeScripts"]!.AsArray().Count == 0 &&
                data["drawings"]!["binance:ETH/USDT"]![0]!["type"]!.GetValue<string>() == "line", "workspace");
            Check((await File.ReadAllTextAsync(key)).Contains(include ? "EXAMPLE-ONLY" : "LOCAL-TEST"), "key scope");
            Check(await File.ReadAllTextAsync(report) == "期末示例\n第二行\n", "report");
            data["hubLayout"] = JsonNode.Parse("""{"order":["calendar","ranks"],"settings":{"calendar":{"mode":"past","limit":8},"ranks":{"scope":"us"}}}""");
            data["indicatorTemplates"] = JsonNode.Parse("""[{"name":"我的模板","indicators":{"MA":[5,20]}}]""");
            string edited = data.ToJsonString(new JsonSerializerOptions {
                Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
            for (int offset = 0; offset < edited.Length;)
            {
                int end = Math.Min(offset + 512 * 1024, edited.Length);
                if (end != edited.Length && char.IsHighSurrogate(edited[end - 1])) end--;
                var status = await Call(new { action = "save_part", token = 81, offset, total = edited.Length,
                    text = edited[offset..end], last = end == edited.Length });
                Check(status.GetProperty("result").GetBoolean(), "restored page save");
                offset = end;
            }
            var target = Path.Combine(folder, "导出 " + scope + ".klyncbackup");
            var export = new { action = "export_backup", connections = include };
            exportDialog = () => new BackupInput(target, () => null);
            Check(!(await Call(export)).GetProperty("result").GetBoolean() && !File.Exists(target), "cancel password");
            var races = new List<string>();
            foreach (var exists in new[] { false, true })
            {
                string name = target + (exists ? ".modified" : ".created") + ".klyncbackup";
                if (exists) File.WriteAllText(name, "earlier");
                exportDialog = () => new BackupInput(name, () =>
                {
                    var stamp = File.GetLastWriteTimeUtc(name);
                    File.WriteAllText(name, "changed");
                    if (exists) File.SetLastWriteTimeUtc(name, stamp);
                    return password;
                }) { ConfirmOverwrite = () => exists };
                var rejected = await Call(export);
                if (!rejected.TryGetProperty("error", out var error) ||
                    !error.GetString()!.Contains("目标文件已更改") || File.ReadAllText(name) != "changed")
                    races.Add(exists ? "equal-size rewrite" : "new file");
            }
            Check(races.Count == 0, "password dialog overwrite: " + string.Join(", ", races));
            if (include) File.WriteAllBytes(target, original);
            if (include)
            {
                bool asked = false;
                exportDialog = () => new BackupInput(target, () => throw new Exception("password before overwrite consent"))
                    { ConfirmOverwrite = () => { asked = true; return false; } };
                Check(!(await Call(export)).GetProperty("result").GetBoolean() && asked &&
                    File.ReadAllBytes(target).SequenceEqual(original), "declining overwrite preserves original");
            }
            bool consentRequested = false;
            exportDialog = () => new BackupInput(target, () => password)
                { ConfirmOverwrite = () => { consentRequested = true; return true; } };
            Check((await Call(new { action = "export_backup", connections = include })).GetProperty("result").GetBoolean(), "export");
            Check(consentRequested == include, "confirm existing target only");
            exportDialog = null;
            var bytes = await File.ReadAllBytesAsync(target);
            Check(bytes.AsSpan().StartsWith("KLYNCB1\n"u8) && !bytes.AsSpan()[8..36].SequenceEqual(original.AsSpan()[8..36]), "v1 header");
            exports[scope] = Convert.ToBase64String(bytes);
            choice = new(recovery, password);
            Check((await Call(import)).GetProperty("result").GetBoolean(), "undo");
            Check((await store.LoadAsync()).GetProperty("old").GetBoolean() && !File.Exists(report) &&
                !File.Exists(Path.Combine(root, "Paper", "ledger.sqlite3")) &&
                (await File.ReadAllTextAsync(key)).Contains("LOCAL-TEST"), "original local data after undo");
        }
        return JsonSerializer.Serialize(exports);
    }
}
