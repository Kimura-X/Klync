using Klync.Core;
using System.Text;
using System.Text.Json;

internal static class SaveChecks
{
    public static async Task RunAsync(string scratch)
    {
        if (!OperatingSystem.IsWindows()) return;
        var root = Path.Combine(scratch, "短暂占用");
        var path = Path.Combine(root, "workspace.json");
        var store = new WorkspaceStore(root);
        static JsonElement State(int id) => JsonSerializer.SerializeToElement(new { watch = Array.Empty<object>(), id });
        await store.LoadAsync();
        await store.SaveAsync(State(1));

        // A reader can allow the digest but prevent Windows from replacing the file.
        Task save;
        using (var reader = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            save = store.SaveAsync(State(2));
            await Task.Delay(140);
        }
        await save.WaitAsync(TimeSpan.FromSeconds(5));
        if ((await store.LoadAsync()).GetProperty("id").GetInt32() != 2)
            throw new InvalidOperationException("Lost update after a transient sharing violation");

        // Retry the original-file comparison too. The owner may be an editor.
        var edit = Encoding.UTF8.GetBytes(State(3).GetRawText());
        using (var writer = File.Open(path, FileMode.Open, FileAccess.Write, FileShare.None))
        {
            save = store.SaveAsync(State(4));
            await Task.Delay(100);
            writer.Write(edit);
            writer.SetLength(edit.Length);
        }
        try
        {
            await save.WaitAsync(TimeSpan.FromSeconds(5));
            throw new InvalidOperationException("Replaced an external edit during retry");
        }
        catch (Exception ex) when (ex.Message.Contains("已更改")) { }
        if (!File.ReadAllBytes(path).SequenceEqual(edit)) throw new InvalidOperationException("External edit lost");

        await store.LoadAsync();
        using (var locked = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            try
            {
                await store.SaveAsync(State(5)).WaitAsync(TimeSpan.FromSeconds(5));
                throw new InvalidOperationException("Reported success for a persistent lock");
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        if (!File.ReadAllBytes(path).SequenceEqual(edit) || Directory.EnumerateFiles(root, "*.tmp").Any())
            throw new InvalidOperationException("Incomplete save left state behind");
        await store.SaveAsync(State(6));
        Console.WriteLine("PASS Windows transient lock, intervening edit, bounded persistent lock and safe retry");
    }
}
