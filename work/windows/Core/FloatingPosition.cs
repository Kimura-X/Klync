using System.Text.Json;

namespace Klync.Core;

// A display is local to one computer, not part of an exported workspace.
public sealed record FloatingPosition(string Monitor, double X, double Y)
{
    public const int Diameter = 48;
    public static bool Dragged(int dx, int dy, double scale) =>
        Math.Max(Math.Abs(dx), Math.Abs(dy)) >= 4 * scale;

    public PopupBounds Restore(PopupBounds area, double scale)
    {
        int side = Math.Clamp((int)Math.Round(Diameter * scale), 1, Math.Min(area.Width, area.Height));
        return new(area.Left + (int)Math.Round(Math.Clamp(X, 0, 1) * (area.Width - side)),
                   area.Top + (int)Math.Round(Math.Clamp(Y, 0, 1) * (area.Height - side)), side, side);
    }

    public static FloatingPosition Capture(string monitor, PopupBounds ball, PopupBounds area) =>
        new(monitor, (double)(ball.Left - area.Left) / Math.Max(1, area.Width - ball.Width),
                     (double)(ball.Top - area.Top) / Math.Max(1, area.Height - ball.Height));

    private static string FileName(string root) => Path.Combine(root, "floating-position.json");
    public static FloatingPosition? Load(string root)
    {
        string path = FileName(root);
        WorkspaceStore.RejectLink(root);
        WorkspaceStore.RejectLink(path);
        if (!File.Exists(path) || new FileInfo(path).Length > 1024) return null;
        try
        {
            var pos = JsonSerializer.Deserialize<FloatingPosition>(File.ReadAllBytes(path));
            return pos is { Monitor.Length: > 0 and <= 128, X: >= 0 and <= 1, Y: >= 0 and <= 1 } ? pos : null;
        }
        catch (JsonException) { return null; }
    }

    public void Save(string root)
    {
        string path = FileName(root), tmp = path + "." + Guid.NewGuid().ToString("N");
        WorkspaceStore.RejectLink(root);
        WorkspaceStore.RejectLink(path);
        using (var file = File.Open(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            JsonSerializer.Serialize(file, this);
        try { File.Move(tmp, path, true); }
        finally { File.Delete(tmp); }
    }
}
