using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using Klync.Core;

internal static class UpdateChecks
{
    private static void Check(bool value)
    {
        if (!value) throw new InvalidOperationException("update contract");
    }

    private static void CheckHandoff(string python)
    {
        foreach (var (reply, code, expected) in new[] { ("apply", 0, true), ("apply", 7, false), ("cancel", 0, false) })
        {
            var start = new ProcessStartInfo(python)
            {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true,
                ArgumentList = { "-I", "-B", "-c",
                    "import sys; assert input() == 'ready'; print(sys.argv[1], flush=True); sys.exit(int(sys.argv[2]))",
                    reply, code.ToString() }
            };
            using var fixture = Process.Start(start)!;
            // The worker attaches by PID. Reusing the object from Start would mask lost exit codes.
            using var parent = Process.GetProcessById(fixture.Id);
            Check(UpdateHandoff.WaitForApply(parent, fixture.StandardOutput, fixture.StandardInput) == expected);
            Check(fixture.WaitForExit(5000) && fixture.ExitCode == code);
        }
        Console.WriteLine("PASS update worker attached by PID, clean exit required, cancellation and failed exit");
    }

    public static async Task Run(string root, string python)
    {
        if (OperatingSystem.IsWindows()) CheckHandoff(python);
        foreach (var (code, reason) in new[] { (1601, "服务"), (1602, "取消"), (1603, "MsiInstaller"),
            (1618, "其他安装"), (1619, "安装包"), (1620, "安装包"), (1625, "策略"), (1632, "临时目录"),
            (1633, "平台"), (1638, "其他版本"), (9999, "MsiInstaller") })
        {
            string message = UpdateHandoff.InstallerFailure(code);
            Check(message.Contains(reason) && message.Contains(code.ToString()));
        }
        Console.WriteLine("PASS Windows Installer exit codes and actionable failure messages");
        var install = Path.Combine(root, "Programs", "Klync");
        var exe = Path.Combine(install, "1.0.0", "Klync.exe");
        Check(UpdateLayout.RestartExecutable(exe, "1.0.0", "1.0.1") == Path.Combine(install, "1.0.1", "Klync.exe"));
        foreach (var version in new[] { "1.0.0", "0.1.9", "../next", "01.0.1", "1.0.1-beta" })
        {
            try { UpdateLayout.RestartExecutable(exe, "1.0.0", version); throw new InvalidOperationException(); }
            catch (InvalidDataException) { }
        }
        var host = Path.GetDirectoryName(exe)!;
        var worker = Path.Combine(root, "isolated-update-worker");
        Directory.CreateDirectory(worker);
        var runtimeFile = Path.Combine("dotnet", "host", "fxr", "10.0.16", "hostfxr.dll");
        Directory.CreateDirectory(Path.GetDirectoryName(Path.Combine(host, runtimeFile))!);
        File.WriteAllText(Path.Combine(host, runtimeFile), "runtime");
        File.WriteAllText(Path.Combine(host, "not-a-runtime"), "private");
        UpdateLayout.CopyRuntime(host, worker);
        Check(File.ReadAllText(Path.Combine(worker, runtimeFile)) == "runtime");
        Check(!File.Exists(Path.Combine(worker, "not-a-runtime")));
        Console.WriteLine("PASS versioned MSI restart target and independent update runtime");
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var client = new UpdateChannel(Convert.ToBase64String(key.ExportSubjectPublicKeyInfo()), new Version(1, 3, 9));
        byte[] sample = "synthetic fixture, never execute"u8.ToArray();
        var next = new WindowsRelease(UpdateChannel.Target, "1.3.10", sample.Length,
            Convert.ToHexString(SHA256.HashData(sample)), "测试说明");
        byte[] Sign(WindowsRelease item, bool corrupt = false)
        {
            byte[] data = JsonSerializer.SerializeToUtf8Bytes(item);
            byte[] signature = key.SignData(data, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence);
            if (corrupt) data[6] ^= 1;
            return JsonSerializer.SerializeToUtf8Bytes(new UpdateEnvelope(Convert.ToBase64String(data),
                Convert.ToBase64String(signature)));
        }
        Check(client.Read(Sign(next)) == next);
        Check(client.Read(Sign(next with { Version = "1.3.9" })) == null);
        Check(client.Read(Sign(next with { Version = "1.3.8" })) == null);
        var feed = next.WithLegacyNotice();
        Check(feed == feed.WithLegacyNotice());
        var subsequent = (feed with { Version = "1.3.11" }).WithLegacyNotice();
        Check(subsequent.Notes.Contains(UpdateChannel.PackageUrl(subsequent).AbsoluteUri) &&
            !subsequent.Notes.Contains(UpdateChannel.PackageUrl(next).AbsoluteUri));
        Check(feed.Notes.Contains("1.0.0、1.0.1 或 1.1.0") && feed.Notes.Contains("手动安装一次") &&
            feed.Notes.Contains("请勿点击「立即更新」") && feed.Notes.Contains(UpdateChannel.PackageUrl(next).AbsoluteUri));
        var signed = Sign(feed);
        foreach (var version in new[] { "1.0.0", "1.0.1", "1.1.0", "1.1.1", "1.3.9" })
        {
            var installed = Version.Parse(version);
            var reader = new UpdateChannel(Convert.ToBase64String(key.ExportSubjectPublicKeyInfo()), installed);
            var (release, original) = await reader.RefreshAsync(_ => Task.FromResult(signed), default);
            Check(release == feed && original == signed);
            Check(release!.NotesFor(installed) == (installed < new Version(1, 1, 1) ? feed.Notes : next.Notes));
        }
        Check(next.NotesFor(new Version(1, 1, 1)) == next.Notes);
        Check(subsequent.NotesFor(new Version(1, 1, 1)) == next.Notes);
        var previous = next with { Notes = "⚠️ Windows 旧版用户请注意\n\n旧链接\n\n本次更新\n" + next.Notes };
        Check(previous.WithLegacyNotice() == feed);
        Check((next with { Version = "0.1.1" }).WithLegacyNotice().Notes == next.Notes);
        Console.WriteLine("PASS signed legacy installation notice only before the updater fix, original feed preserved");
        foreach (var bad in new[] { Sign(next, true), Sign(next with { Version = "1.03.10" }),
                Sign(feed, true), Sign(next with { Notes = new string('x', 6001) }),
                Sign(next with { Version = "1.3.10-rc1" }), Sign(next with { Target = "win-arm64" }),
                Sign(next with { Bytes = 0 }), Sign(next with { Bytes = UpdateChannel.Maximum + 1 }),
                Sign(next with { Sha256 = "abc" }), new byte[65537], "{}"u8.ToArray(),
                """{"Payload":null,"Signature":"YQ=="}"""u8.ToArray(),
                """{"Payload":"YQ=="}"""u8.ToArray() })
        {
            try { client.Read(bad); throw new InvalidOperationException("bad release accepted"); }
            catch (Exception ex) when (ex is CryptographicException or InvalidDataException) { }
        }
        var good = Sign(next);
        Task<byte[]> Local(CancellationToken _) => Task.FromResult(good);
        foreach (var missing in new[] { false, true })
        {
            var (candidate, data) = await client.RefreshAsync(Local, default);
            Check(candidate == next && data == good && client.Available == next.Version);
            try
            {
                await client.RefreshAsync(_ => missing ? throw new IOException() :
                    Task.FromResult(Sign(next, true)), default);
                throw new InvalidOperationException("invalid update accepted");
            }
            catch (Exception ex) when (missing ? ex is IOException : ex is CryptographicException) { }
            Check(client.Available == "");
        }
        await client.RefreshAsync(Local, default);
        Check(client.Available == next.Version);
        client.Dismiss();
        Check(client.Available == "");
        await client.RefreshAsync(Local, default);
        await client.RefreshAsync(_ => Task.FromResult(Sign(next with { Version = "1.3.9" })), default);
        Check(client.Available == "");
        Console.WriteLine("PASS current update cleared on invalid signature, failed read, later and no update");

        await UpdateChannel.VerifyAsync(next, new MemoryStream(sample), default);
        foreach (byte[] bad in new[] { sample[1..], new byte[sample.Length], new byte[sample.Length + 1] })
        {
            try { await UpdateChannel.VerifyAsync(next, new MemoryStream(bad), default); throw new InvalidOperationException(); }
            catch (Exception ex) when (ex is CryptographicException or InvalidDataException) { }
        }
        foreach (string url in new[] { "https://evil.test/", "https://github.com.attacker.test/Kimura-X/Klync/releases/",
                 "https://github.com/other/Klync/releases/", "file:///tmp/test", "http://release-assets.githubusercontent.com/test",
                 "https://release-assets.githubusercontent.com:9999/", "https://name@github.com/Kimura-X/Klync/releases/" })
            Check(!UpdateChannel.SafeAsset(new Uri(url)));
        const string rootUrl = "https://github.com/Kimura-X/Klync/releases/download/";
        Check(UpdateChannel.ManifestUrl.AbsoluteUri == rootUrl + "windows-stable/windows-update.json");
        Check(UpdateChannel.PackageUrl(next).AbsoluteUri == rootUrl + "windows-v1.3.10/Klync-Windows-x64.msi");
        Check(UpdateChannel.SafeAsset(UpdateChannel.ManifestUrl));
        Check(UpdateChannel.SafeAsset(UpdateChannel.PackageUrl(next)));
        foreach (var suffix in new[] { "macos-stable/appcast.xml", "windows-stable/appcast.xml",
                     "v1.3.10/Klync-Windows-x64.msi", "windows-v1.3.10/Klync-macOS-arm64.zip",
                     "windows-v1.3.10/Klync-Windows-x64.msi?override", "windows-v01.3.10/Klync-Windows-x64.msi" })
            Check(!UpdateChannel.SafeAsset(new Uri(rootUrl + suffix)));
        Check(!UpdateChannel.SafeAsset(new Uri(UpdateChannel.Releases + "latest/download/" + UpdateChannel.Manifest)));
        try
        {
            UpdateChannel.PackageUrl(next with { Target = "Klync-macOS-arm64" });
            throw new InvalidOperationException();
        }
        catch (InvalidDataException) { }
        Check(UpdateChannel.SafeAsset(new Uri("https://release-assets.githubusercontent.com/a?b=c")));
        var prefs = UpdatePreferences.Load(root);
        Check(prefs.Due(1) && prefs.LastRelease == "" && prefs.LastPreview == "");
        Check(!prefs.GuideShown && !prefs.PreviewGuideShown);
        // The first welcome establishes a baseline. An upgrade still owes a separate notice.
        var fresh = prefs.MarkSeen("1.1.0", preview: false, guide: true, installation: 101);
        Check(fresh.GuideShown && fresh.LastRelease == "1.1.0" && !fresh.InstallationChanged(false, 101));
        Check(fresh.InstallationChanged(false, 102) && !fresh.InstallationChanged(true, 102));
        var reinstall = fresh.MarkSeen("1.1.0", preview: false, guide: false, installation: 102);
        reinstall.Save(root);
        Check(!UpdatePreferences.Load(root).InstallationChanged(false, 102));
        var returning = prefs.MarkSeen("1.1.0", false, true, 201, priorUse: true);
        Check(returning.GuideShown && returning.LastRelease == "" && returning.InstallationChanged(false, 201, priorUse: true));
        Check(!returning.MarkSeen("1.1.0", false, false, 201).InstallationChanged(false, 201, priorUse: true));
        // A previous build may have shown a release card without ever starting a tour.
        File.WriteAllText(Path.Combine(root, "desktop-updates.json"),
            JsonSerializer.Serialize(new { LastRelease = "1.0.1", LastPreview = "0.1.0-dev", Automatic = false }));
        prefs = UpdatePreferences.Load(root);
        Check(!prefs.GuideShown && !prefs.PreviewGuideShown && !prefs.Automatic);
        prefs = prefs.MarkSeen("0.1.0-dev", preview: true, guide: true);
        prefs.Save(root);
        prefs = UpdatePreferences.Load(root);
        Check(prefs.PreviewGuideShown && !prefs.GuideShown && prefs.LastRelease == "1.0.1");
        prefs = prefs.MarkSeen("1.0.2", preview: false, guide: true);
        Check(prefs.LastRelease == "1.0.1" && prefs.InstallationChanged(false, 202));
        prefs = prefs.MarkSeen("1.0.3", preview: false, guide: false, installation: 202);
        Check(!prefs.InstallationChanged(false, 202));
        Check(prefs.ReleaseFrom == "1.0.1" && prefs.PreviewFrom == null && fresh.ReleaseFrom == null);
        Check(prefs.MarkSeen("1.0.3", false, false, 203).ReleaseFrom == "1.0.1");
        Check(prefs.MarkSeen("1.1.1", false, false, 204).ReleaseFrom == "1.0.3");
        Check(returning.MarkSeen("1.1.1", false, false, 205).ReleaseFrom == "");
        var testPreview = prefs.MarkSeen("0.1.123", true, false, 301);
        Check(testPreview.ReleaseFrom == "1.0.1" && testPreview.PreviewFrom == "0.1.0-dev");
        Check(prefs.GuideShown && prefs.PreviewGuideShown && prefs.LastRelease == "1.0.3" &&
            prefs.LastPreview == "0.1.0-dev" && !prefs.Automatic);
        prefs = prefs with { Automatic = true };
        prefs = prefs with { Checked = 5000, Skip = "1.3.10" };
        prefs.Save(root);
        Check(UpdatePreferences.Load(root) == prefs);
        Check(prefs.Due(1) && !prefs.Due(43204999) && prefs.Due(43205000));
        Check(!prefs.ShouldShow(next, false) && prefs.ShouldShow(next, true));
        Check(prefs.ShouldShow(next with { Version = "1.4.0" }, false));
        Check(!(prefs with { Automatic = false }).Due(100000000));
        Console.WriteLine("PASS signed update channel, version, bounds, redirect policy, damaged package rejection, schedule and skip");
    }
}
