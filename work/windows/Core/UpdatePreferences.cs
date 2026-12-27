using System.Text.Json;

namespace Klync.Core;

public sealed record UpdatePreferences(bool Automatic = true, long Checked = 0, string? Skip = null,
    string LastRelease = "", string LastPreview = "", bool GuideShown = false, bool PreviewGuideShown = false,
    long ReleaseInstall = 0, long PreviewInstall = 0, string? ReleaseFrom = null, string? PreviewFrom = null)
{
    public bool InstallationChanged(bool preview, long installation, bool priorUse = false)
    {
        if (string.IsNullOrEmpty(preview ? LastPreview : LastRelease)) return priorUse;
        return installation != 0 && installation != (preview ? PreviewInstall : ReleaseInstall);
    }

    public UpdatePreferences MarkSeen(string version, bool preview, bool guide, long installation = 0, bool priorUse = false)
    {
        var next = this;
        if (guide)
        {
            next = preview ? this with { PreviewGuideShown = true } : this with { GuideShown = true };
            // The welcome establishes a baseline only for new installs, never for upgrades.
            if (priorUse || !string.IsNullOrEmpty(preview ? LastPreview : LastRelease)) return next;
        }
        // Null: fresh install. Empty: upgrade from a legacy version with no recorded number.
        string? last = preview ? LastPreview : LastRelease;
        string? origin = guide ? null : last != version ? last ?? "" : preview ? PreviewFrom : ReleaseFrom;
        return preview
            ? next with { LastPreview = version, PreviewInstall = installation, PreviewFrom = origin }
            : next with { LastRelease = version, ReleaseInstall = installation, ReleaseFrom = origin };
    }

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
