using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using Klync.Core;

namespace Klync.Windows;

internal sealed class WindowsUpdates : IDisposable
{
    private readonly DesktopProfile profile;
    private readonly Func<bool> blocked;
    private readonly Action requestExit;
    private readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMinutes(5) };
    private readonly CancellationTokenSource lifetime = new();
    private readonly UpdateChannel? channel;
    private static Version InstalledVersion => Version.Parse(WindowsInstaller.Current.Split('-')[0]);
    private readonly string preview = Path.Combine(AppContext.BaseDirectory, "TestUpdates");
    private UpdatePreferences settings = new();
    private bool preferencesLoaded;
    private readonly long installation;
    private readonly bool priorUse;
    private string message = "";
    private bool busy;
    private bool manualRequested;
    private long retryAt;
    internal string? Pending { get; private set; }
    internal event Action? Changed;
    internal bool Installing { get; private set; }

    internal WindowsUpdates(DesktopProfile profile, Func<bool> blocked, Action requestExit)
    {
        this.profile = profile;
        this.blocked = blocked;
        this.requestExit = requestExit;
        // Versioned MSI folders are replaced on reinstall. Fall back to version-only checks.
        try { installation = Directory.GetCreationTimeUtc(AppContext.BaseDirectory).Ticks; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { installation = 0; }
        try
        {
            settings = UpdatePreferences.Load(profile.Root);
            if (!Preview && string.IsNullOrEmpty(settings.LastRelease))
                settings = settings with { LastRelease = WindowsInstaller.LegacyRelease() };
            preferencesLoaded = true;
            priorUse = settings.Checked > 0 || !settings.Automatic || settings.Skip != null;
            // The test profile is a hard offline boundary. It never invokes Windows Installer.
            string key = profile.IsTest ? File.ReadAllText(Path.Combine(preview, "public.txt")).Trim() : WindowsInstaller.Key;
            if (key.Length == 0 || (!profile.IsTest && !UpdateChannel.ValidVersion(WindowsInstaller.Current)))
                throw new InvalidDataException();
            channel = new UpdateChannel(key, InstalledVersion);
        }
        catch (Exception)
        {
            message = profile.IsTest ? "测试账户仅检查本机签名样本，尚未配置样本。" : "未配置正式更新通道，或本机更新偏好不可读。";
        }
        timer.Tick += (_, _) => Check(false);
    }

    private bool Preview => profile.IsTest || WindowsInstaller.Key.Length == 0;
    internal void MarkReleaseSeen(bool guide)
    {
        if (!preferencesLoaded) return;
        var next = settings.MarkSeen(WindowsInstaller.LocalPackage ?? WindowsInstaller.Current, Preview, guide, installation, priorUse);
        if (next == settings) return;
        next.Save(profile.Root);
        settings = next;
    }

    internal object Status => new
    {
        version = WindowsInstaller.Current, packageVersion = WindowsInstaller.LocalPackage,
        preview = profile.IsTest || channel == null,
        lastVersion = !preferencesLoaded ? null : Preview ? settings.LastPreview : settings.LastRelease,
        releasePending = settings.InstallationChanged(Preview, installation, priorUse),
        upgradedFrom = Preview ? settings.PreviewFrom : settings.ReleaseFrom,
        guideShown = Preview ? settings.PreviewGuideShown : settings.GuideShown,
        enabled = channel != null, busy, message, available = busy ? "" : channel?.Available ?? "",
        automatic = settings.Automatic, @checked = settings.Checked
    };
    internal void Start()
    {
        if (channel == null || timer.IsEnabled) return;
        if (!profile.IsTest) WindowsInstaller.Cleanup();
        timer.Start();
        Check(false);
    }
    internal void SetAutomatic(bool enabled)
    {
        if (channel == null) throw new InvalidOperationException();
        var changed = settings with { Automatic = enabled };
        changed.Save(profile.Root);
        settings = changed;
        Changed?.Invoke();
    }

    internal void SkipAvailable(string version)
    {
        // A delayed click must never silence a different release or interrupt an install.
        if (busy || blocked() || lifetime.IsCancellationRequested || string.IsNullOrEmpty(version) ||
            channel?.Available != version) throw new InvalidOperationException();
        SaveSkip(version);
        Changed?.Invoke();
    }

    private void SaveSkip(string version)
    {
        var next = settings with { Skip = version };
        next.Save(profile.Root);
        settings = next;
        channel!.Dismiss();
        message = $"已跳过版本 {version}，仍可手动检查更新。";
    }

    internal async void Check(bool manual)
    {
        if (lifetime.IsCancellationRequested) return;
        if (channel == null)
        {
            if (manual) Notify(message);
            return;
        }
        if (busy) { if (manual && !Installing) manualRequested = true; return; }
        if (blocked())
        {
            if (manual) Notify("请先完成当前操作再检查更新。");
            return;
        }
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (!manual && (!settings.Due(now) || now < retryAt)) return;
        busy = true;
        manualRequested = manual;
        message = "正在检查更新…";
        Changed?.Invoke();
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(30));
            var (release, data) = await channel.RefreshAsync(token => profile.IsTest
                ? File.ReadAllBytesAsync(Path.Combine(preview, UpdateChannel.Manifest), token)
                : UpdateChannel.CheckAsync(token), timeout.Token);
            retryAt = 0;
            settings = settings with { Checked = now };
            settings.Save(profile.Root);
            message = "";
            if (release == null)
            {
                message = "已是最新版本";
                if (manualRequested && !blocked()) Notify(message);
                return;
            }
            if (!settings.ShouldShow(release, manualRequested)) { channel.Dismiss(); return; }
            if (!manualRequested || blocked()) return;
            timeout.CancelAfter(Timeout.InfiniteTimeSpan);
            var choice = Prompt(release);
            if (lifetime.IsCancellationRequested) return;
            if (choice == Choice.Skip) SaveSkip(release.Version);
            else if (choice == Choice.Later) { channel.Dismiss(); message = settings.Automatic ? "将在下次自动检查时提醒。" : "已暂缓更新。"; }
            else if (choice == Choice.Install && !profile.IsTest && !blocked() && !lifetime.IsCancellationRequested)
            {
                Installing = true;
                message = "正在下载并校验更新…";
                Changed?.Invoke();
                timeout.CancelAfter(TimeSpan.FromMinutes(5));
                Pending = await WindowsInstaller.Stage(release, data, timeout.Token);
                if (blocked() || lifetime.IsCancellationRequested) { CancelInstall(); return; }
                message = "正在保存工作区…";
                requestExit();
            }
        }
        catch (Exception e)
        {
            channel.Dismiss();
            retryAt = now + 30 * 60 * 1000;
            if (lifetime.IsCancellationRequested) return;
            message = e switch
            {
                CryptographicException or InvalidDataException or JsonException or FormatException =>
                    "更新校验失败，已停止更新。",
                FileNotFoundException or DirectoryNotFoundException when profile.IsTest =>
                    "未找到本机测试清单 windows-update.json，请还原清单后重试。",
                _ when profile.IsTest => "无法完成本机更新检查，请检查测试文件和目录权限后重试。",
                _ => "无法完成更新，请检查网络和磁盘空间后重试。"
            };
            if (manualRequested && !blocked()) Notify(message, SymbolKind.Caution);
        }
        finally
        {
            if (Pending == null) busy = Installing = false;
            if (!lifetime.IsCancellationRequested) Changed?.Invoke();
        }
    }

    internal void CancelInstall()
    {
        if (Pending != null) WindowsInstaller.Discard(Pending);
        Pending = null;
        Installing = busy = false;
        message = "更新已取消。";
        Changed?.Invoke();
    }

    private static void Notify(string text, SymbolKind kind = SymbolKind.Update) =>
        KlyncDialog.Notice(Application.Current?.MainWindow, "软件更新", text, kind);

    private enum Choice { Later, Skip, Install }
    private Choice Prompt(WindowsRelease item)
    {
        Choice choice = Choice.Later;
        var dialog = new KlyncDialog(Application.Current?.MainWindow, "发现新版本 " + item.Version,
            $"当前版本 {WindowsInstaller.Current}    ·    下载大小 {item.Bytes / 1048576.0:0.0} MB", SymbolKind.Update, 536);
        var notes = new ScrollViewer
        {
            MaxHeight = 252, VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Content = dialog.Copy(item.NotesFor(InstalledVersion))
        };
        dialog.Body.Children.Add(notes);
        dialog.Body.Children.Add(dialog.Copy(profile.IsTest ? "本机签名测试，不会安装或重启。" :
            "将保存工作区，安装更新并重新启动 Klync。", true, 14));
        void Choose(Choice result) { choice = result; dialog.Close(); }
        dialog.AddAction("跳过此版本", () => Choose(Choice.Skip));
        dialog.AddAction("稍后提醒", () => Choose(Choice.Later), safeDefault: true);
        if (!profile.IsTest) dialog.AddAction("确认安装", () => Choose(Choice.Install), "primary");
        dialog.ShowDialog();
        return choice;
    }

    public void Dispose()
    {
        timer.Stop();
        lifetime.Cancel();
        lifetime.Dispose();
    }
}
