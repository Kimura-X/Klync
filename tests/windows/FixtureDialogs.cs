using Klync.Core;
using System.Text.Json;

internal sealed class FixtureDialogs(string scratch, string root) : IBackupDialogs
{
    private readonly JsonElement fixture = JsonSerializer.Deserialize<JsonElement>(File.ReadAllText(
        Path.Combine(AppContext.BaseDirectory, "../../../../backup-v1/mac-v1.3.2.json")));
    private string? original;
    private int step;

    public void Record(RestoreNotice notice) => original ??= Path.Combine(root, "Backups", notice.RecoveryName);

    public BackupInput? Choose(bool exporting, bool connections)
    {
        var edited = Path.Combine(scratch, "Windows 中文 工作区.klyncbackup");
        var password = fixture.GetProperty("testPassword").GetString()!;
        if (exporting) return step == 1 && connections ? new BackupInput(edited, password) : null;
        step++;
        if (step == 3) return new BackupInput(edited, password);
        if (step == 4 && original != null) return new BackupInput(original, password);
        if (step > 2) return null;
        string name = step == 1 ? "standard" : "connections";
        var path = Path.Combine(scratch, name + ".klyncbackup");
        File.WriteAllBytes(path, Convert.FromBase64String(fixture.GetProperty(name).GetString()!));
        return new BackupInput(path, password);
    }

    public bool Confirm(JsonElement preview) => (step is 1 or 2 or 3 &&
        preview.GetProperty("watch").GetInt32() == 2 && preview.GetProperty("trades").GetInt32() == 1 &&
        preview.GetProperty("connections").GetBoolean() == (step > 1)) || step == 4;
}
