using System.Text.RegularExpressions;

namespace Klync.Core;

/// Native startup only. A test name is a single directory component, never an arbitrary path.
/// Misspelling a test switch must not silently open the normal user's data.
public sealed class DesktopProfile
{
    private DesktopProfile(string root, string? testName)
    {
        Root = root;
        IsTest = testName != null;
        Label = IsTest ? "Klync · 测试 " + testName : "Klync";
        SignalSuffix = IsTest ? ".test." + testName : "";
    }

    public string Root { get; }
    public string WebData => Path.Combine(Root, "WebView2");
    public bool IsTest { get; }
    public string Label { get; }
    public string SignalSuffix { get; }

    public static string AboutVersion(string version, string? localPackage) =>
        $"应用版本 {version}" + (string.IsNullOrEmpty(localPackage) ? "" : $" · 本地安装包 {localPackage}");

    public string BackendFailure(bool missingTimeZones = false)
    {
        string detail = missingTimeZones
            ? "当前 Python 的时区数据不可用，请确认 KLYNC_PYTHON 指向带 tzdata 的环境。"
            : "无法启动行情后台，请检查 Python、tzdata 及本机文件。";
        string pending = Path.Combine(Root, ".restore-pending");
        if (Directory.Exists(pending) || File.Exists(pending))
            detail += "\n\n上次恢复中断，请保留整个数据目录，勿移动或删除 .restore-pending 和 Backups。" +
                "请检查磁盘空间、读写权限和文件占用后重启 Klync。";
        return detail;
    }

    public static DesktopProfile Open(string localAppData, string[] args)
    {
        if (!Path.IsPathFullyQualified(localAppData)) throw new DirectoryNotFoundException();
        string? test = null;
        if (args.Length > 0)
        {
            if (args is not ["--test-profile", var name] ||
                !Regex.IsMatch(name, @"\A[A-Za-z0-9\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff _-]{0,31}\z") ||
                name.EndsWith(' ')) throw new ArgumentException("Invalid test profile", nameof(args));
            test = name.ToLowerInvariant();
        }

        static string Child(string parent, string leaf)
        {
            string path = Path.Combine(parent, leaf);
            WorkspaceStore.RejectLink(path);
            Directory.CreateDirectory(path);
            WorkspaceStore.RejectLink(path);
            return path;
        }

        string root = test == null ? Child(localAppData, "Klync") :
            Child(Child(localAppData, "Klync-Tests"), "profile-" + test);
        var profile = new DesktopProfile(root, test);
        WorkspaceStore.RejectLink(Path.Combine(root, "instance.lock"));
        WorkspaceStore.RejectLink(profile.WebData);
        return profile;
    }
}
