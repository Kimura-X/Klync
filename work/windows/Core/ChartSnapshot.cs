using System.Buffers.Binary;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Klync.Core;

/// The renderer supplies chart pixels and a suggested leaf name. Only the native
/// save dialog supplies the destination. Never truncate a previous export in place.
public sealed class ChartSnapshot
{
    private readonly byte[] bytes;
    private const string Prefix = "data:image/png;base64,";
    public string SuggestedName { get; }

    private ChartSnapshot(byte[] contents, string name)
    {
        bytes = contents;
        SuggestedName = IsPngName(name) && Regex.IsMatch(name, @"\A[A-Za-z0-9_-][A-Za-z0-9_.-]{0,96}\.png\z")
            ? name : "Klync.png";
    }

    private static bool IsPngName(string name) =>
        name.EndsWith(".png", StringComparison.OrdinalIgnoreCase) &&
        name.Length > 4 && name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) < 0 &&
        !name.Any(char.IsControl) &&
        !Regex.IsMatch(name.Split('.')[0].TrimEnd(' '), @"\A(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])\z",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static ChartSnapshot Read(JsonElement body)
    {
        string url = body.GetProperty("data").GetString() ?? "";
        if (!url.StartsWith(Prefix, StringComparison.Ordinal) || url.Length > 24 * 1024 * 1024)
            throw new InvalidDataException();
        byte[] data;
        try { data = Convert.FromBase64String(url[Prefix.Length..]); }
        catch (FormatException ex) { throw new InvalidDataException("PNG 数据无效", ex); }
        if (!CompletePng(data)) throw new InvalidDataException();
        return new ChartSnapshot(data, body.GetProperty("filename").GetString() ?? "");
    }

    private static bool CompletePng(ReadOnlySpan<byte> data)
    {
        if (data.Length < 57 || !data.StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ||
            BinaryPrimitives.ReadInt32BigEndian(data[8..]) != 13 || !data[12..16].SequenceEqual("IHDR"u8) ||
            BinaryPrimitives.ReadInt32BigEndian(data[16..]) <= 0 || BinaryPrimitives.ReadInt32BigEndian(data[20..]) <= 0)
            return false;
        var rest = data[33..];
        bool pixels = false;
        while (rest.Length >= 12)
        {
            int length = BinaryPrimitives.ReadInt32BigEndian(rest);
            if (length < 0 || length > rest.Length - 12) return false;
            if (rest[4..8].SequenceEqual("IDAT"u8) && length > 0) pixels = true;
            if (rest[4..8].SequenceEqual("IEND"u8)) return pixels && length == 0 && rest.Length == 12;
            rest = rest[(length + 12)..];
        }
        return false;
    }

    private static void CheckDestination(string path)
    {
        // Check outer directories first. A child of a junction can itself
        // look like an ordinary directory, including on the final move.
        var parents = new Stack<string>();
        for (var dir = Path.GetDirectoryName(path); dir != null; dir = Path.GetDirectoryName(dir))
        {
            parents.Push(dir);
            if (!OperatingSystem.IsWindows()) break;
        }
        foreach (var dir in parents) WorkspaceStore.RejectLink(dir);
        WorkspaceStore.RejectLink(path);
    }

    public void Save(string path, bool overwrite = false)
    {
        if (!Path.IsPathFullyQualified(path) || !IsPngName(Path.GetFileName(path))) throw new InvalidDataException();
        string folder = Path.GetDirectoryName(path)!;
        CheckDestination(path);
        string temp = Path.Combine(folder, ".klync-" + Guid.NewGuid().ToString("N") + ".tmp");
        bool created = false;
        try
        {
            using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                created = true;
                output.Write(bytes);
                output.Flush(flushToDisk: true);
            }
            CheckDestination(path);
            File.Move(temp, path, overwrite);
            created = false;
        }
        finally { if (created) File.Delete(temp); }
    }
}
