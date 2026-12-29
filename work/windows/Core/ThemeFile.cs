using System.Text;
using System.Text.Json;

namespace Klync.Core;

// The shared page validates both schema versions. Native access is limited to a
// bounded UTF-8 document at a path obtained from the host's own file picker.
public static class ThemeFile
{
    public const string Suffix = ".klync-theme.json";
    private const int Limit = 16 * 1024;
    private static readonly UTF8Encoding Utf8 = new(false, true);

    public static byte[] Encode(string text)
    {
        if (text.Length is 0 or > Limit || Utf8.GetByteCount(text) > Limit) throw new InvalidDataException();
        using var doc = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 2 });
        var root = doc.RootElement;
        if (root.ValueKind != JsonValueKind.Object ||
            root.EnumerateObject().Any(p => p.Name is not ("schemaVersion" or "name" or "base" or "style" or
                "colors" or "appearance" or "components" or "animation")) ||
            root.GetProperty("schemaVersion").GetInt32() is not (1 or 2) ||
            root.GetProperty("name").ValueKind != JsonValueKind.String ||
            root.GetProperty("base").GetString() is not ("light" or "dark" or "black" or "nord") ||
            root.GetProperty("colors").ValueKind != JsonValueKind.Object) throw new InvalidDataException();
        return Utf8.GetBytes(text);
    }

    private static void Check(string path)
    {
        if (!path.EndsWith(Suffix, StringComparison.OrdinalIgnoreCase) ||
            (File.Exists(path) && File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)))
            throw new InvalidDataException();
    }

    public static string Read(string path)
    {
        Check(path);
        return ReadBounded(path, Limit);
    }

    public static string Catalog(string resources) =>
        ReadBounded(Path.Combine(resources, "theme-catalog.json"), 512 * 1024);

    private static string ReadBounded(string path, int limit)
    {
        using var stream = File.OpenRead(path);
        if (stream.Length == 0 || stream.Length > limit) throw new InvalidDataException();
        var bytes = new byte[stream.Length];
        stream.ReadExactly(bytes);
        if (stream.ReadByte() != -1) throw new InvalidDataException();
        return Utf8.GetString(bytes);
    }

    public static void Save(string path, string text)
    {
        Check(path);
        var bytes = Encode(text);
        string temp = Path.Combine(Path.GetDirectoryName(path)!, Path.GetRandomFileName());
        using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        {
            try { file.Write(bytes); file.Flush(true); }
            catch { file.Dispose(); File.Delete(temp); throw; }
        }
        try { File.Move(temp, path, true); }
        finally { File.Delete(temp); }
    }
}
