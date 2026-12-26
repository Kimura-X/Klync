using Klync.Core;
using System.Text.Json;

internal static class ProfileChecks
{
    public static async Task Run(string scratch)
    {
        static void Check(bool ok, string message)
        {
            if (!ok) throw new InvalidOperationException(message);
        }

        var view = new WindowPresentation();
        Check(!view.MaximizedOnShow && !view.Fullscreen, "initial window should be movable");
        Check(view.ToggleFullscreen() && view.MaximizedOnShow, "minimized fullscreen must return maximized");
        view.ObserveSize(true);
        Check(!view.ToggleFullscreen() && !view.MaximizedOnShow, "restore normal bounds");
        view.ObserveSize(true);
        Check(view.MaximizedOnShow && view.ToggleFullscreen(), "keep maximized on reopen");
        view.ObserveSize(false);
        Check(view.Fullscreen && view.MaximizedOnShow && view.ToggleFullscreen() && !view.Fullscreen,
            "transient normal size in fullscreen changed the original maximized state");
        view.ObserveSize(false);
        Check(!view.MaximizedOnShow, "manual restore from maximized");
        Console.WriteLine("PASS fullscreen, minimize and restore from normal and maximized states");
        string basePath = Directory.CreateDirectory(Path.Combine(scratch, "独立 本机环境")).FullName;
        foreach (var invalid in new[] {
            new[] { "--test-profile" }, new[] { "--testprofile", "a" }, new[] { "--test-profile", "" },
            new[] { "--test-profile", "ok", "extra" }, new[] { "--test-profile", "../user" },
            new[] { "--test-profile", @"..\Klync" }, new[] { "--test-profile", @"C:\Klync" },
            new[] { "--test-profile", " name" }, new[] { "--test-profile", "bad " },
            new[] { "--test-profile", ".hidden" }, new[] { "--test-profile", "a\nb" },
            new[] { "--test-profile", "a:" }, new[] { "--test-profile", new string('a', 50) } })
        {
            try
            {
                DesktopProfile.Open(basePath, invalid);
                throw new InvalidOperationException("invalid profile accepted");
            }
            catch (ArgumentException) { }
        }
        Check(!Directory.EnumerateFileSystemEntries(basePath).Any(), "invalid arguments touched a data tree");
        var a = DesktopProfile.Open(basePath, ["--test-profile", "回归 Win11"]);
        var b = DesktopProfile.Open(basePath, ["--test-profile", "回归 Win12"]);
        var second = DesktopProfile.Open(basePath, ["--test-profile", "回归 win11"]);
        Check(a.Root == second.Root && a.SignalSuffix == second.SignalSuffix && a.IsTest, "unstable test profile");
        Check(a.Root != b.Root && a.SignalSuffix != b.SignalSuffix, "two test profiles collided");
        Check(!Directory.Exists(Path.Combine(basePath, "Klync")), "test touched default root");
        Check(Path.GetDirectoryName(a.WebData) == a.Root && a.Label.Contains("测试"), "test browser isolation");
        Check(a.BackendFailure().Contains("Python") && !a.BackendFailure().Contains("恢复中断"),
            "normal startup guidance");
        Check(a.BackendFailure(true).Contains("时区") && a.BackendFailure(true).Contains("tzdata"),
            "missing time zone database guidance");
        var pending = Directory.CreateDirectory(Path.Combine(a.Root, ".restore-pending"));
        foreach (bool missingZones in new[] {false, true})
        {
            var reason = a.BackendFailure(missingZones);
            Check(reason.Contains(".restore-pending") && reason.Contains("Backups") && !reason.Contains(basePath),
                "failed recovery must protect both journal and automatic backup");
        }
        pending.Delete();
        var store = new WorkspaceStore(a.Root);
        await store.LoadAsync();
        await store.SaveAsync(JsonSerializer.SerializeToElement(new { watch = Array.Empty<object>(), example = 314 }));
        Check((await new WorkspaceStore(second.Root).LoadAsync()).GetProperty("example").GetInt32() == 314,
            "reopen named test profile");
        Check(!(await new WorkspaceStore(b.Root).LoadAsync()).TryGetProperty("example", out _), "profile isolation");
        var longPath = basePath;
        while (longPath.Length < 270)
            longPath = Path.Combine(longPath, "中文目录 + %23 # " + new string('a', 50));
        var deep = DesktopProfile.Open(longPath, ["--test-profile", "长路径"]);
        var unicodeStore = new WorkspaceStore(deep.Root);
        await unicodeStore.LoadAsync();
        await unicodeStore.SaveAsync(JsonSerializer.SerializeToElement(new { watch = Array.Empty<object>(), title = "中文 📈 𠮷" }));
        Check((await new WorkspaceStore(deep.Root).LoadAsync()).GetProperty("title").GetString() == "中文 📈 𠮷",
            "long path UTF-16 and percent escape round trip");
        var normal = DesktopProfile.Open(basePath, []);
        Check(normal.Label == "Klync" && a.Label == "Klync · 测试 回归 win11",
            "normal window has only the product name, test window identifies its profile");
        Check(!normal.IsTest && normal.Root == Path.Combine(basePath, "Klync") && normal.SignalSuffix == "" &&
              normal.Root != a.Root, "normal root changed");
        Check(!File.Exists(Path.Combine(normal.Root, "workspace.json")), "test wrote default workspace");
        Check(DesktopProfile.AboutVersion("0.1.0-dev", null) == "应用版本 0.1.0-dev",
            "unpackaged development build must not claim an MSI version");
        Check(DesktopProfile.AboutVersion("0.1.0-dev", "0.1.102") == "应用版本 0.1.0-dev · 本地安装包 0.1.102",
            "about must distinguish the local package from the application version");
        if (!OperatingSystem.IsWindows())
        {
            Directory.CreateSymbolicLink(a.WebData, normal.Root);
            try
            {
                DesktopProfile.Open(basePath, ["--test-profile", "回归 Win11"]);
                throw new InvalidOperationException("redirected test profile accepted");
            }
            catch (UnauthorizedAccessException) { }
        }
        Console.WriteLine("PASS explicit test profiles, invalid names, isolated files, browser paths, signal and reopen");
    }
}
