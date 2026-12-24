using System.IO;
using System.Security.Principal;
using Klync.Core;
using System.Windows;

namespace Klync.Windows;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        if (args is ["--update-worker"])
        {
            Environment.ExitCode = WindowsInstaller.Run();
            return;
        }
        // Run before taking the instance lock or creating any window.
        if (args is ["--backup-crypto", var operation])
        {
            Environment.ExitCode = BackupCrypto.Run(operation);
            return;
        }
        try
        {
            var profile = DesktopProfile.Open(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), args);
            if (profile.IsTest)
                Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", profile.WebData);
            // The file lock also covers two Windows sessions belonging to the same user.
            using var identity = WindowsIdentity.GetCurrent();
            string signal = @"Local\Klync.Reopen." + identity.User?.Value + profile.SignalSuffix;
            using var instance = OpenLock(profile.Root);
            if (instance is null)
            {
                if (EventWaitHandle.TryOpenExisting(signal, out var other))
                {
                    using (other) other.Set();
                }
                else KlyncDialog.Notice(null, "Klync 已在运行", "请先切换到原来的 Windows 会话。");
                return;
            }
            using var reopen = new EventWaitHandle(false, EventResetMode.AutoReset, signal);
            ShellIcon.Initialize(profile);
            // Set process DPI before WPF or the notification-area menu creates any HWND.
            System.Windows.Forms.Application.SetHighDpiMode(System.Windows.Forms.HighDpiMode.PerMonitorV2);
            var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
            var window = new MarketWindow(profile, FindPython());
            app.SessionEnding += (_, e) => e.Cancel = !window.PrepareForLogoff();
            var subscription = ThreadPool.RegisterWaitForSingleObject(reopen,
                (_, _) => app.Dispatcher.InvokeAsync(window.ShowMain), null, Timeout.Infinite, false);
            try { app.Run(window); }
            finally { subscription.Unregister(null); }
        }
        catch (ArgumentException ex) when (ex.ParamName == nameof(args) && args.Length > 0)
        {
            Environment.ExitCode = 2;
            KlyncDialog.Notice(null, "测试参数无效", "请使用 --test-profile 加 1 至 32 个字符的测试名称。", SymbolKind.Caution);
        }
        catch (Exception ex)
        {
            Environment.ExitCode = 1;
            KlyncDialog.Notice(null, "无法启动 Klync", ex is FileNotFoundException ? "未找到 Python。请把 KLYNC_PYTHON 设为本机 python.exe 的完整路径。"
                : "请检查本机应用数据目录的权限和运行环境。", SymbolKind.Caution);
        }
    }

    private static FileStream? OpenLock(string root)
    {
        try { return File.Open(Path.Combine(root, "instance.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
        catch (IOException ex) when ((ex.HResult & 0xffff) is 32 or 33)
        {
            return null;
        }
    }

    private static string FindPython()
    {
        var configured = Environment.GetEnvironmentVariable("KLYNC_PYTHON");
        if (!string.IsNullOrWhiteSpace(configured))
        {
            if (!Path.IsPathFullyQualified(configured) || !File.Exists(configured)) throw new FileNotFoundException();
            return configured;
        }
        var bundled = Path.Combine(AppContext.BaseDirectory, "runtime", "python.exe");
        if (File.Exists(bundled)) return bundled;
        // Never search the process working directory implicitly.
        foreach (var path in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            var dir = path.Trim().Trim('"');
            if (!Path.IsPathFullyQualified(dir)) continue;
            string candidate = Path.Combine(dir, "python.exe");
            if (File.Exists(candidate)) return candidate;
        }
        throw new FileNotFoundException();
    }
}
