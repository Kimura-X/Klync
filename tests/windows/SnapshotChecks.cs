using System.Buffers.Binary;
using System.Text.Json;
using Klync.Core;

internal static class SnapshotChecks
{
    public static void Run(string root, string resources)
    {
        var icon = File.ReadAllBytes(Path.Combine(resources, "icons", "dark.ico"));
        int count = BinaryPrimitives.ReadInt32LittleEndian(icon.AsSpan(14));
        int offset = BinaryPrimitives.ReadInt32LittleEndian(icon.AsSpan(18));
        var original = icon.AsSpan(offset, count).ToArray();
        static ChartSnapshot Read(byte[] data, string name = "SH600111_1d.png") =>
            ChartSnapshot.Read(JsonSerializer.SerializeToElement(new
            {
                action = "png", filename = name, data = "data:image/png;base64," + Convert.ToBase64String(data)
            }));

        foreach (var invalid in new[] { Array.Empty<byte>(), original[..8], original[..^1], original[1..] })
        {
            try { Read(invalid); throw new Exception("damaged PNG accepted"); }
            catch (InvalidDataException) { }
        }
        foreach (var name in new[] { @"..\escape.png", "CON.png", "COM9.xyz.png", "bad.png:extra", "1.bmp" })
            if (Read(original, name).SuggestedName != "Klync.png") throw new Exception("unsafe export name");

        var shot = Read(original);
        if (shot.SuggestedName != "SH600111_1d.png") throw new Exception("safe export name");
        var dir = Directory.CreateDirectory(Path.Combine(root, "中文 快照 #1")).FullName;
        var target = Path.Combine(dir, "价格 #1.PNG");
        File.WriteAllText(target, "existing");
        try { shot.Save(target); throw new Exception("silent overwrite"); }
        catch (IOException) { }
        if (File.ReadAllText(target) != "existing") throw new Exception("damaged file without consent");
        shot.Save(target, overwrite: true);
        if (!File.ReadAllBytes(target).SequenceEqual(original)) throw new Exception("PNG contents");
        foreach (var file in new[] { "bad.jpg", "bad:zone.png", "NUL.png", "subfolder.png" })
        {
            string dest = Path.Combine(dir, file);
            if (file == "subfolder.png") Directory.CreateDirectory(dest);
            try { shot.Save(dest); throw new Exception("bad destination"); }
            catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException) { }
        }
        if (Directory.GetFiles(dir).Length != 1 || !File.ReadAllBytes(target).SequenceEqual(original))
            throw new Exception("failed save left traces");
        Console.WriteLine("PASS chart snapshot reader, names, atomic replacement and failed move cleanup");
    }
}
