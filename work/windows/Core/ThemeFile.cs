using System.Text;
using System.Text.Json;

namespace Klync.Core;

// The shared page validates theme, palette and style values. Native access is limited to a
// bounded UTF-8 document at a path obtained from the host's own file picker.
public static class ThemeFile
{
    public const string Suffix = ".klync-theme.json";
    public const string StyleSuffix = ".klync-style.json";
    public const string PaletteSuffix = ".klync-palette.json";
    private const int Limit = 16 * 1024;
    private static readonly UTF8Encoding Utf8 = new(false, true);

    // The host chooses the suffix from the validated envelope, never from a name or a path in JSON.
    public static string FileSuffix(string text)
    {
        if (text.Length is 0 or > Limit || Utf8.GetByteCount(text) > Limit) throw new InvalidDataException();
        using var doc = JsonDocument.Parse(text[0] == '\ufeff' ? text[1..] : text, new JsonDocumentOptions { MaxDepth = 2 });
        var root = doc.RootElement;
        if (root.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty("schemaVersion", out var schema) || schema.ValueKind != JsonValueKind.Number ||
            !schema.TryGetInt32(out int version) || version is not (1 or 2) ||
            !root.TryGetProperty("name", out var name) || name.ValueKind != JsonValueKind.String)
            throw new InvalidDataException();

        string suffix = Suffix;
        if (root.TryGetProperty("kind", out var kind))
        {
            if (version != 1 || kind.ValueKind != JsonValueKind.String) throw new InvalidDataException();
            suffix = kind.GetString() switch
            {
                "style" => StyleSuffix,
                "palette" => PaletteSuffix,
                _ => throw new InvalidDataException()
            };
        }
        bool palette = suffix != StyleSuffix, style = suffix == StyleSuffix || version == 2;
        if (root.EnumerateObject().Any(p => !(p.Name is "schemaVersion" or "name" or "kind" ||
            palette && p.Name is ("base" or "colors") ||
            style && p.Name is ("style" or "appearance" or "components" or "animation"))))
            throw new InvalidDataException();
        if (palette && (!root.TryGetProperty("base", out var b) || b.ValueKind != JsonValueKind.String ||
            b.GetString() is not ("light" or "dark" or "black" or "nord") ||
            !root.TryGetProperty("colors", out var c) || c.ValueKind != JsonValueKind.Object))
            throw new InvalidDataException();
        if (style && (!root.TryGetProperty("style", out var s) || s.ValueKind != JsonValueKind.String ||
            s.GetString() is not ("classic" or "minimal" or "terminal" or "glass" or "card")))
            throw new InvalidDataException();
        return suffix;
    }

    private static void Check(string path, string suffix)
    {
        if (!path.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) ||
            (File.Exists(path) && File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)))
            throw new InvalidDataException();
    }

    public static string Read(string path)
    {
        string suffix = new[] { Suffix, StyleSuffix, PaletteSuffix }.FirstOrDefault(
            s => path.EndsWith(s, StringComparison.OrdinalIgnoreCase)) ?? throw new InvalidDataException();
        Check(path, suffix);
        string text = ReadBounded(path, Limit);
        if (FileSuffix(text) != suffix) throw new InvalidDataException();
        return text;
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
        Check(path, FileSuffix(text));
        var bytes = Utf8.GetBytes(text);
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
