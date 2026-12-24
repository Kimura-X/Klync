namespace Klync.Core;

// The MSI removes the old version directory while the updater is still running.
// Keep the worker's app-relative runtime outside that directory.
public static class UpdateLayout
{
    public static string RestartExecutable(string currentExe, string current, string next)
    {
        if (!UpdateChannel.ValidVersion(current) || !UpdateChannel.ValidVersion(next) ||
            Version.Parse(next) <= Version.Parse(current) || !Path.IsPathFullyQualified(currentExe) ||
            !string.Equals(Path.GetFileName(currentExe), "Klync.exe", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException();
        var directory = new DirectoryInfo(Path.GetDirectoryName(currentExe)!);
        if (directory.Name != current || directory.Parent == null) throw new InvalidDataException();
        return Path.Combine(directory.Parent.FullName, next, "Klync.exe");
    }

    public static void CopyRuntime(string host, string worker)
    {
        static void Copy(string source, string destination)
        {
            WorkspaceStore.RejectLink(source);
            WorkspaceStore.RejectLink(destination);
            Directory.CreateDirectory(destination);
            foreach (var path in Directory.EnumerateFileSystemEntries(source))
            {
                WorkspaceStore.RejectLink(path);
                var target = Path.Combine(destination, Path.GetFileName(path));
                if (Directory.Exists(path)) Copy(path, target);
                else File.Copy(path, target);
            }
        }
        Copy(Path.Combine(host, "dotnet"), Path.Combine(worker, "dotnet"));
    }
}
