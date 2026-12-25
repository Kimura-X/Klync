using System.Text.Json;

namespace Klync.Core;

public sealed record UpdatePreferences(bool Automatic = true, long Checked = 0, string? Skip = null,
    string LastRelease = "", string LastPreview = "", bool GuideShown = false, bool PreviewGuideShown = false)
{
    public UpdatePreferences MarkSeen(string version, bool preview, bool guide) => preview
        ? this with { LastPreview = version, PreviewGuideShown = PreviewGuideShown || guide }
        : this with { LastRelease = version, GuideShown = GuideShown || guide };
    public bool Due(long now) => Automatic && (Checked <= 0 || now < Checked || now - Checked >= 43_200_000);
    public bool ShouldShow(WindowsRelease release, bool manual) => manual || Skip != release.Version;
    private static string FileName(string root) => Path.Combine(root, "desktop-updates.json");
    public static UpdatePreferences Load(string root)
    {
        string file = FileName(root);
        WorkspaceStore.RejectLink(file);
        if (!File.Exists(file)) return new();
        if (new FileInfo(file).Length > 1024) throw new InvalidDataException();
        return JsonSerializer.Deserialize<UpdatePreferences>(File.ReadAllBytes(file)) ?? throw new InvalidDataException();
    }
    public void Save(string root)
    {
        string file = FileName(root);
        WorkspaceStore.RejectLink(file);
        string tmp = file + "." + Guid.NewGuid().ToString("N");
        using (var stream = File.Open(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            JsonSerializer.Serialize(stream, this);
        File.Move(tmp, file, true);
    }
}
