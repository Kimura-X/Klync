using System.Text;
using System.Text.Json;

namespace Klync.Core;

// Keep native dialog results and the privileged worker API out of the renderer.
public sealed class BackupInput(string path, Func<string?> prompt)
{
    internal string Path { get; } = path;
    public BackupInput(string path, string password) : this(path, () => password) { }
    internal Func<string?> Prompt { get; } = prompt;
    public Func<bool>? ConfirmOverwrite { get; init; }
}

public interface IBackupDialogs
{
    BackupInput? Choose(bool exporting, bool connections);
    bool Confirm(JsonElement preview);
}

internal sealed class BackupException(string message) : Exception(message);

public sealed record RestoreNotice(string RecoveryName, bool CheckSettings, bool CleanupPending);

public sealed class BackupService(WorkspaceStore workspace, Func<MarketWorker> worker, IBackupDialogs dialogs)
{
    public event Action<RestoreNotice>? Restored;
    public event Action? RestoreInterrupted;
    public bool Busy { get; private set; }
    public bool Restoring { get; private set; }

    public static bool ValidPassword(string password) =>
        password.Trim().EnumerateRunes().Count() >= 8 && Encoding.UTF8.GetByteCount(password) <= 1024;

    public async Task<bool> RunAsync(bool exporting, bool connections)
    {
        if (Busy) throw new BackupException("请先完成当前备份操作。");
        Busy = true;
        try
        {
            var input = dialogs.Choose(exporting, connections);
            if (input == null) return false;
            var process = worker();
            string? password = null, targetState = null;
            async Task<JsonElement> Send(string op, string? digest = null)
            {
                var result = await process.TransferAsync(new
                {
                    op, path = input.Path, password, connections, digest, targetState
                });
                if (result.TryGetProperty("error", out var message))
                    throw new BackupException(message.GetString() ?? "无法完成备份操作。");
                // Validate the receipt within the transaction guard. A reply with no
                // recovery file cannot tell the caller whether data was replaced.
                if (op == "restore" && (!result.TryGetProperty("recovery", out var file) ||
                    file.GetString() is not { } name || !System.Text.RegularExpressions.Regex.IsMatch(
                        name, @"\AKlync-before-import-[0-9]{8}-[0-9]{6}-[a-f0-9]{8}\.klyncbackup\z")))
                    throw new InvalidDataException();
                return result;
            }

            // Take one snapshot before both consent and password entry. The worker
            // checks this same token again before replacing a file.
            if (exporting)
            {
                var selected = await Send("export_target");
                targetState = selected.GetProperty("targetState").GetString();
                if (targetState?.Length != 64) throw new BackupException("无法核对目标文件，请重新选择。");
                if (selected.GetProperty("targetExists").GetBoolean() && input.ConfirmOverwrite?.Invoke() != true)
                    return false;
            }
            password = input.Prompt();
            if (password == null) return false;
            if (!ValidPassword(password)) throw new BackupException("备份密码至少 8 个字符，最多 1024 字节。");

            if (exporting)
            {
                await workspace.WithSnapshotAsync(() => Send("export"), false);
                return true;
            }

            var preview = await Send("preview");
            var digest = preview.GetProperty("digest").GetString();
            if (digest?.Length != 64) throw new BackupException("无法验证备份摘要。");
            if (!dialogs.Confirm(preview)) return false;

            Restoring = true;
            JsonElement restored;
            try { restored = await workspace.WithSnapshotAsync(() => Send("restore", digest), true); }
            catch when (workspace.ReloadRequired)
            {
                RestoreInterrupted?.Invoke();
                throw;
            }
            var name = restored.GetProperty("recovery").GetString() ?? throw new InvalidDataException();
            bool Flag(string key) => restored.TryGetProperty(key, out var flag) && flag.ValueKind == JsonValueKind.True;
            Restored?.Invoke(new RestoreNotice(name, Flag("checkSettings"), Flag("cleanupPending")));
            return true;
        }
        finally
        {
            Restoring = false;
            Busy = false;
        }
    }
}
