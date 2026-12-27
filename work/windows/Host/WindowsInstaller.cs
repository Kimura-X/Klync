using System.Diagnostics;
using System.IO;
using System.Reflection;
using Klync.Core;

namespace Klync.Windows;

// Only a signed, per-user MSI can be handed to Windows Installer. A short-lived
// copy of the current host waits outside the install tree so no DLL stays locked.
internal static class WindowsInstaller
{
    private static readonly string[] HostFiles =
        ["Klync.exe", "Klync.dll", "Klync.deps.json", "Klync.runtimeconfig.json", "Klync.Core.dll"];
    internal static string Key => typeof(WindowsInstaller).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
        .FirstOrDefault(x => x.Key == "KlyncUpdatePublicKey")?.Value ?? "";
    internal static string Current => typeof(WindowsInstaller).Assembly
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+')[0];
    internal static string? LocalPackage => typeof(WindowsInstaller).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
        .FirstOrDefault(x => x.Key == "KlyncLocalPackage")?.Value;

    // These released MSI ProductCodes predate reliable announcement preferences.
    // Never interpret registry text as a version, path, command or update source.
    internal static string LegacyRelease()
    {
        try
        {
            var value = Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Kimura-X\Klync\Components", "UpgradeFrom." + Current, null) as string;
            if (Guid.TryParse(value, out var product))
                return product.ToString("D") switch
                {
                    "f2d293bd-ca2f-5684-abcf-b7f0c1f186df" => "1.0.0",
                    "edd73f7d-8433-5727-93af-66f565fddffb" => "1.0.1",
                    "c596743c-393c-5d88-afd6-663379d0e786" => "1.1.0",
                    _ => ""
                };
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        return "";
    }

    private static string Cache => Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData), "Klync", "Updates");

    internal static async Task<string> Stage(WindowsRelease release, byte[] signed, CancellationToken token)
    {
        WorkspaceStore.RejectLink(Cache);
        var folder = Path.Combine(Cache, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        WorkspaceStore.RejectLink(folder);
        try
        {
            await using (var package = new FileStream(Path.Combine(folder, UpdateChannel.Package),
                FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 65536, true))
                await UpdateChannel.DownloadAsync(release, package, token);
            await File.WriteAllBytesAsync(Path.Combine(folder, UpdateChannel.Manifest), signed, token);
            foreach (string name in HostFiles) File.Copy(Path.Combine(AppContext.BaseDirectory, name), Path.Combine(folder, name));
            await Task.Run(() => UpdateLayout.CopyRuntime(AppContext.BaseDirectory, folder), token);
            token.ThrowIfCancellationRequested();
            return folder;
        }
        catch { Discard(folder); throw; }
    }

    internal static void Discard(string folder)
    {
        try
        {
            WorkspaceStore.RejectLink(Cache);
            WorkspaceStore.RejectLink(folder);
            if (!Guid.TryParseExact(Path.GetFileName(folder), "N", out _) ||
                !string.Equals(Path.GetDirectoryName(folder), Cache, StringComparison.OrdinalIgnoreCase)) return;
            foreach (string file in HostFiles.Append(UpdateChannel.Package).Append(UpdateChannel.Manifest))
                File.Delete(Path.Combine(folder, file));
            var runtime = Path.Combine(folder, "dotnet");
            WorkspaceStore.RejectLink(runtime);
            if (Directory.Exists(runtime)) Directory.Delete(runtime, recursive: true);
            Directory.Delete(folder);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or IOException) { }
    }

    internal static void Cleanup()
    {
        try
        {
            WorkspaceStore.RejectLink(Cache);
            foreach (var folder in Directory.EnumerateDirectories(Cache))
                if (Guid.TryParseExact(Path.GetFileName(folder), "N", out _) &&
                    Directory.GetLastWriteTimeUtc(folder) < DateTime.UtcNow.AddDays(-1))
                    Discard(folder);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or IOException) { }
    }

    internal static async Task StartAsync(string folder)
    {
        var start = new ProcessStartInfo(Path.Combine(folder, "Klync.exe"))
        {
            UseShellExecute = false, WorkingDirectory = folder, RedirectStandardInput = true,
            RedirectStandardOutput = true, CreateNoWindow = true
        };
        start.ArgumentList.Add("--update-worker");
        using var worker = Process.Start(start) ?? throw new IOException();
        using var input = worker.StandardInput;
        await input.WriteLineAsync(Environment.ProcessId.ToString());
        await input.FlushAsync();
        if (await worker.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(30)) != "ready")
            throw new IOException();
        await input.WriteLineAsync("apply");
    }

    // No install path, URL, arguments or commands are supplied by the page or by command line.
    internal static int Run()
    {
        string folder = Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory);
        if (Key.Length == 0 || !Console.IsInputRedirected || !Console.IsOutputRedirected ||
            !Guid.TryParseExact(Path.GetFileName(folder), "N", out _) ||
            !string.Equals(Path.GetDirectoryName(folder), Cache, StringComparison.OrdinalIgnoreCase)) return 2;
        string? restart = null;
        try
        {
            WorkspaceStore.RejectLink(Cache);
            WorkspaceStore.RejectLink(folder);
            using var input = new StreamReader(Console.OpenStandardInput());
            using var output = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true };
            using var parent = Process.GetProcessById(int.Parse(input.ReadLine()!));
            var executable = parent.MainModule?.FileName;
            if (Path.GetFileName(executable) != "Klync.exe" || parent.Id == Environment.ProcessId ||
                parent.SessionId != Process.GetCurrentProcess().SessionId) return 2;
            var channel = new UpdateChannel(Key, Version.Parse(Current));
            var release = channel.Read(File.ReadAllBytes(Path.Combine(folder, UpdateChannel.Manifest)));
            if (release == null) return 2;
            string nextExe = UpdateLayout.RestartExecutable(executable!, Current, release.Version);
            string file = Path.Combine(folder, UpdateChannel.Package);
            WorkspaceStore.RejectLink(file);
            using var package = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read);
            UpdateChannel.VerifyAsync(release, package, CancellationToken.None).GetAwaiter().GetResult();
            if (!UpdateHandoff.WaitForApply(parent, input, output)) return 2;
            restart = executable;
            var install = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "msiexec.exe"))
            {
                UseShellExecute = false, WorkingDirectory = Environment.SystemDirectory,
                ArgumentList = { "/package", file, "/passive", "/norestart" }
            };
            using var process = Process.Start(install) ?? throw new IOException();
            process.WaitForExit();
            if (process.ExitCode == 1641) return 0; // Windows has already initiated a restart.
            if (process.ExitCode == 3010)
            {
                KlyncDialog.Notice(null, "更新已安装", "请在方便时重新启动电脑。", SymbolKind.Success);
                return 0;
            }
            if (process.ExitCode == 0) restart = nextExe;
            else
                KlyncDialog.Notice(null, "更新未完成", UpdateHandoff.InstallerFailure(process.ExitCode), SymbolKind.Caution);
        }
        catch (Exception)
        {
            if (restart == null) return 2;
            KlyncDialog.Notice(null, "更新未完成", "无法启动或等待 Windows Installer。请检查系统安装服务后再试。", SymbolKind.Caution);
        }
        try
        {
            Process.Start(new ProcessStartInfo(restart!) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(restart!)! });
            return 0;
        }
        catch (Exception) { KlyncDialog.Notice(null, "无法重启 Klync", "请从开始菜单重新打开 Klync。", SymbolKind.Caution); return 1; }
    }
}
