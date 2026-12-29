using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Klync.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Microsoft.Win32;

namespace Klync.Windows;

internal sealed partial class MarketWindow : Window
{
    private readonly DesktopProfile profile;
    private readonly string python;
    private readonly string resources = Path.Combine(AppContext.BaseDirectory, "Resources");
    private WebView2 browser = new();
    private readonly DispatcherTimer backgroundPoll = new() { Interval = TimeSpan.FromSeconds(3) };
    private bool resetScheduled;
    private long lastFailure;
    private int consecutiveFailures;
    private readonly WorkspaceStore store;
    private readonly DesktopBridge bridge;
    private readonly BackupService backup;
    private readonly WindowsUpdates updates;
    private readonly BackupDialogs dialogs;
    private long page;
    private bool reloading;
    private MarketWorker? worker;
    private bool closing, closed, quitting, pageReady, preparingExit;
    private TrayController? tray;
    private readonly WindowPresentation presentation = new();
    private string? iconMode;

    public MarketWindow(DesktopProfile profile, string python)
    {
        this.profile = profile;
        this.python = python;
        store = new WorkspaceStore(profile.Root);
        dialogs = new BackupDialogs(this, profile);
        backup = new BackupService(store, CurrentWorker, dialogs);
        backup.RestoreInterrupted += () =>
        {
            RequestBrowserReset();
            tray?.Reset();
            KlyncDialog.Notice(this, "暂时无法确认恢复结果",
                "导入时后台通信中断。工作台将重新加载，请核对工作区、模拟账本和导入前自动备份。", SymbolKind.Caution);
        };
        backup.Restored += notice =>
        {
            reloading = true;
            page++;
            tray?.Reset();
            dialogs.Restored(notice);
            try { browser.CoreWebView2.Reload(); }
            catch (Exception ex) when (ex is InvalidOperationException or COMException) { RequestBrowserReset(); }
        };
        updates = new WindowsUpdates(profile, () => closing || preparingExit || !pageReady || reloading ||
            backup.Busy || File.Exists(Path.Combine(profile.Root, ".restore-pending")) ||
            Directory.Exists(Path.Combine(profile.Root, ".restore-pending")), Quit);
        updates.Changed += PublishUpdates;
        bridge = new DesktopBridge(store, QueryAsync, Native, backup, () => updates.Installing);
        Title = profile.Label;
        Width = Math.Min(SystemParameters.WorkArea.Width * .94, 1400);
        Height = Math.Min(SystemParameters.WorkArea.Height * .93, 900);
        MinWidth = 620;
        MinHeight = 440;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = new SolidColorBrush(Color.FromRgb(248, 250, 253));
        UseLayoutRounding = true;
        Content = browser;
        SourceInitialized += (_, _) => HwndSource.FromHwnd(new WindowInteropHelper(this).Handle)?.AddHook(WindowMessage);
        DpiChanged += (_, _) => Dispatcher.InvokeAsync(() => PostLifecycle("resize"));
        backgroundPoll.Tick += (_, _) => PostLifecycle("pulse");
        IsVisibleChanged += (_, _) => CheckBackgroundPolling();
        StateChanged += (_, _) =>
        {
            if (WindowState != WindowState.Minimized)
                presentation.ObserveSize(WindowState == WindowState.Maximized);
            CheckBackgroundPolling();
        };
        Loaded += StartAsync;
        Closing += StopAsync;
        PreviewKeyDown += (_, args) =>
        {
            // The workbench owns Escape while loaded so it can dismiss its active layer first.
            if (Keyboard.Modifiers != ModifierKeys.None) return;
            if (args.Key == Key.F11 || (args.Key == Key.Escape && !pageReady && presentation.Fullscreen))
            {
                args.Handled = true;
                if (!args.IsRepeat) ToggleFullscreen();
            }
        };
    }

    private async void StartAsync(object sender, RoutedEventArgs args)
    {
        Loaded -= StartAsync;
        await InitializeAsync();
    }

    private async Task InitializeAsync()
    {
        string? error = null;
        try
        {
            var status = await QueryAsync(JsonSerializer.SerializeToElement(new { op = "desktop_ready" }));
            if (closing) return;
            if (!status.TryGetProperty("ready", out var ready) || !ready.GetBoolean())
            {
                Fail(profile.BackendFailure(status.TryGetProperty("reason", out var reason) && reason.GetString() == "timeZones"));
                return;
            }
            error = "无法初始化 WebView2，请检查 Microsoft Edge WebView2 Runtime。";
            var env = await CoreWebView2Environment.CreateAsync(null, profile.WebData);
            if (profile.IsTest && !string.Equals(Path.TrimEndingDirectorySeparator(env.UserDataFolder),
                    profile.WebData, StringComparison.OrdinalIgnoreCase))
            {
                Fail("WebView2 的用户数据目录被外部设置更改，已中止隔离测试。");
                return;
            }
            if (closing) return;
            await browser.EnsureCoreWebView2Async(env);
            if (closing) return;
            var current = browser;
            var web = current.CoreWebView2;
            tray = new TrayController(env, resources, profile.Root, profile.Label, ShowMain, Quit, ForwardTrayCommand, () => Dispatcher.InvokeAsync(() => updates.Check(true)));
            LocalView.Configure(web, DesktopBridge.Host, Path.Combine(resources, "web"));
            web.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                if (current == browser && PaperRequest(web.Source, e.Uri, e.Name, e.IsUserInitiated))
                    OpenPaper(web, e);
                else OpenExternal(e.Uri, e.IsUserInitiated);
            };
            web.NavigationStarting += Navigate;
            web.WebMessageReceived += (_, e) => { if (current == browser) Message(e); };
            web.ContentLoading += (_, _) =>
            {
                if (current != browser || resetScheduled) return;
                DiscardPaper();
                page++;
                pageReady = false;
                bridge.ResetPage();
                reloading = false;
            };
            web.ProcessFailed += (_, e) =>
            {
                if (current == browser && e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited
                    or CoreWebView2ProcessFailedKind.BrowserProcessExited) RequestBrowserReset();
            };
            web.NavigationCompleted += (_, e) =>
            {
                if (current != browser || closing || resetScheduled) return;
                if (e.IsSuccess) { pageReady = true; browser.Focus(); PublishUpdates(); updates.Start(); }
                else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Dispatcher.InvokeAsync(() => Fail("无法加载本地工作台，请检查 Resources 文件夹。"));
            };
            web.Navigate(DesktopBridge.Index);
        }
        catch (Exception) { if (!closing) Fail(error ?? profile.BackendFailure()); }
    }

    // Called on the UI thread. Never replay a request automatically after a worker exit.
    private Task<JsonElement> QueryAsync(JsonElement request) => CurrentWorker().QueryAsync(request);

    private MarketWorker CurrentWorker()
    {
        if (closing) throw new OperationCanceledException();
        if (worker is not { IsRunning: true })
        {
            if (worker != null) _ = worker.DisposeAsync();
            worker = new MarketWorker(python, Path.Combine(resources, "backend", "market_request.py"), profile.Root);
        }
        return worker;
    }

    private void Message(CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (closing || reloading || !DesktopBridge.Trusted(e.Source)) return;
        long current = page;
        string source = e.Source, json = e.WebMessageAsJson;
        // Native modal windows run a nested message loop. Always leave the WebView2 callback first.
        Dispatcher.InvokeAsync(() => HandleMessage(current, source, json));
    }

    private async void HandleMessage(long current, string source, string json)
    {
        if (closing || reloading || current != page) return;
        try
        {
            var reply = await bridge.HandleAsync(source, json);
            if (!closing && !reloading && page == current && reply != null && DesktopBridge.Trusted(browser.CoreWebView2.Source))
                browser.CoreWebView2.PostWebMessageAsJson(reply);
        }
        catch (Exception ex) when (closing || ex is InvalidOperationException or COMException) { }
        finally { if (resetScheduled && !backup.Busy) _ = Dispatcher.InvokeAsync(RecoverBrowser); }
    }

    private void Navigate(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (DesktopBridge.Trusted(e.Uri)) return;
        e.Cancel = true;
        if (sender == browser.CoreWebView2) OpenExternal(e.Uri, e.IsUserInitiated, allowDraft: true);
    }

    private void OpenExternal(string uri, bool initiated, bool allowDraft = false)
    {
        if (closing) return;
        string source = browser.CoreWebView2.Source;
        if (!DesktopBridge.CanOpenCalendar(source, uri, initiated) &&
            !(allowDraft && DesktopBridge.CanOpenThemeDraft(source, uri, initiated))) return;
        try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); }
        catch (Win32Exception)
        {
            Dispatcher.InvokeAsync(() =>
            {
                if (!closing) KlyncDialog.Notice(this, "无法打开链接", "请检查 Windows 默认浏览器设置。", SymbolKind.Caution);
            });
        }
    }

    private void PublishUpdates()
    {
        if (!pageReady || reloading || closing) return;
        try
        {
            var update = JsonSerializer.SerializeToElement(updates.Status);
            tray?.UpdateStatus(update);
            if (DesktopBridge.Trusted(browser.CoreWebView2.Source))
                browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { update }));
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException) { }
    }

    private object Native(string action, JsonElement body)
    {
        switch (action)
        {
            case "ai_plugin_update" or "ai_plugin_rollback":
                string prompt = action == "ai_plugin_update"
                    ? "将从 GitHub 上的 xbtlin/ai-berkshire 下载技能和 Python 工具。工具会在本机运行，请仅在信任此来源时继续。"
                    : "将移除已下载的投研插件，恢复随应用提供的版本。研报和连接配置会保留。";
                return KlyncDialog.Confirm(this, "投研插件", prompt,
                    action == "ai_plugin_update" ? "下载并更新" : "恢复内置版本", kind: SymbolKind.Plug);
            case "paper_focus_main":
                if (paperWindow == null || paperReturning || preparingExit || backup.Busy) return false;
                paperWindow.Hide();
                ShowMain();
                return true;
            case "paper_resume":
                if (paperWindow is { IsVisible: false } panel && !paperReturning && !preparingExit && IsVisible)
                {
                    // Keep playback shortcuts on the chart after the user picks a bar.
                    panel.ShowActivated = false;
                    panel.Show();
                }
                return true;
            case "update_status": return updates.Status;
            case "guide_seen" or "release_seen":
                updates.MarkReleaseSeen(guide: action == "guide_seen");
                return true;
            case "update_auto":
                updates.SetAutomatic(body.GetProperty("enabled").GetBoolean());
                return updates.Status;
            case "skip_update":
                updates.SkipAvailable(body.GetProperty("version").GetString()!);
                return updates.Status;
            case "check_update":
                Dispatcher.InvokeAsync(() => updates.Check(true));
                return true;
            case "about":
                ShowAbout(this, profile, browser.CoreWebView2.Environment.BrowserVersionString);
                return true;
            case "minimize":
                WindowState = WindowState.Minimized;
                return true;
            case "quit":
                Dispatcher.InvokeAsync(Quit);
                return true;
            case "show_backups": return dialogs.ShowFolder();
            case "price_alert":
                return tray?.NotifyPrice(body.GetProperty("text").GetString()!) == true;
            case "menubar_sync" or "menubar_status" or "menubar_chart_data" or "menubar_copy_result":
                return tray?.Update(action, body) == true;
            case "icon":
                string mode = body.GetProperty("mode").GetString()!;
                if (mode == iconMode) return true;
                string path = Path.Combine(resources, "icons", mode + ".ico");
                // Keep the ICO decoder so WPF can choose a native frame for each window DPI.
                var frames = new IconBitmapDecoder(new Uri(path), BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad).Frames;
                Icon = frames[^1];
                tray?.SetIcon(path, Icon);
                iconMode = mode;
                ShellIcon.Apply(path);
                return true;
            case "theme_catalog": return ThemeFile.Catalog(resources);
            case "import_theme":
                var openTheme = new OpenFileDialog { Filter = "Klync 风格、配色与主题|*" + ThemeFile.StyleSuffix +
                    ";*" + ThemeFile.PaletteSuffix + ";*" + ThemeFile.Suffix, Multiselect = false,
                    CheckFileExists = true, DereferenceLinks = false };
                if (openTheme.ShowDialog(this) != true) return false;
                return ThemeFile.Read(openTheme.FileName);
            case "export_theme":
                string document = body.GetProperty("text").GetString()!;
                string suffix = ThemeFile.FileSuffix(document);
                var saveTheme = new SaveFileDialog { Filter = "Klync 作品|*" + suffix,
                    DefaultExt = suffix, FileName = "Klync" + suffix,
                    OverwritePrompt = true, DereferenceLinks = false };
                if (saveTheme.ShowDialog(this) != true) return false;
                ThemeFile.Save(saveTheme.FileName, document);
                return true;
            case "theme":
                string theme = body.GetProperty("theme").GetString()!;
                DesktopTheme.Select(theme);
                int dark = theme == "light" ? 0 : 1;
                paperDark = dark;
                if (paperWindow != null)
                    DwmSetWindowAttribute(new WindowInteropHelper(paperWindow).Handle, 20, ref paperDark, sizeof(int));
                DwmSetWindowAttribute(new WindowInteropHelper(this).Handle, 20, ref dark, sizeof(int));
                return true;
            case "fullscreen":
                if (body.TryGetProperty("exit", out var exit) && exit.GetBoolean() && !presentation.Fullscreen) return false;
                ToggleFullscreen();
                return true;
            case "copy_text":
                var text = body.GetProperty("text").GetString();
                if (text is null || text.Length > 1_000_000) return false;
                Clipboard.SetText(text);
                return true;
            case "png": return SavePng(body);
            default: throw new InvalidDataException();
        }
    }

    internal static void ShowAbout(Window owner, DesktopProfile profile, string browserVersion)
    {
        string location = profile.IsTest ? @"Klync-Tests\" + Path.GetFileName(profile.Root) : "Klync";
        var dialog = new KlyncDialog(owner, "关于 Klync", $"{profile.Label} · Windows 11 x64", SymbolKind.About, 540);
        dialog.Body.Children.Add(dialog.Copy(DesktopProfile.AboutVersion(WindowsInstaller.Current, WindowsInstaller.LocalPackage), true));
        dialog.Body.Children.Add(dialog.Copy($"基于 macOS v1.3.2，适配 WPF、WebView2 与系统托盘。\n.NET {Environment.Version} · WebView2 {browserVersion}", top: 6));
        dialog.Body.Children.Add(dialog.Copy($"本机数据保存在 %LOCALAPPDATA%\\{location}\n仅支持模拟交易。", top: 14));
        dialog.Body.Children.Add(dialog.Copy("Copyright © 2026 Kimura-X\nBased on Klync by Kimura-X (https://github.com/Kimura-X/Klync)\n" +
            "仅限非商业使用。许可文件见 Resources\\licenses。", top: 14));
        dialog.AddAction("关闭", dialog.Close, "primary", safeDefault: true);
        dialog.ShowDialog();
    }

    private bool SavePng(JsonElement body)
    {
        var snapshot = ChartSnapshot.Read(body);
        var dialog = new SaveFileDialog
        {
            FileName = snapshot.SuggestedName,
            Filter = "PNG 图像|*.png", AddExtension = true, DefaultExt = ".png", OverwritePrompt = false
        };
        if (profile.IsTest)
        {
            dialog.InitialDirectory = profile.Root;
            dialog.AddToRecent = false;
        }
        if (dialog.ShowDialog(this) != true) return false;
        bool exists = File.Exists(dialog.FileName);
        if (exists && !KlyncDialog.ConfirmOverwrite(this, Path.GetFileName(dialog.FileName))) return false;
        snapshot.Save(dialog.FileName, overwrite: exists);
        return true;
    }

    private void ToggleFullscreen()
    {
        bool maximize = presentation.ToggleFullscreen();
        WindowState = WindowState.Normal;
        WindowStyle = presentation.Fullscreen ? WindowStyle.None : WindowStyle.SingleBorderWindow;
        ResizeMode = presentation.Fullscreen ? ResizeMode.NoResize : ResizeMode.CanResize;
        WindowState = maximize ? WindowState.Maximized : WindowState.Normal;
    }

    private void RequestBrowserReset()
    {
        if (closing || resetScheduled) return;
        reloading = resetScheduled = true;
        pageReady = false;
        bridge.ResetPage();
        page++;
        Dispatcher.InvokeAsync(RecoverBrowser);
    }

    private async void RecoverBrowser()
    {
        // A restore must commit or roll back before a replacement page can observe files.
        if (closing || !resetScheduled || backup.Busy) return;
        resetScheduled = false;
        try
        {
            long now = Environment.TickCount64;
            if (now - lastFailure > 60000) consecutiveFailures = 0;
            lastFailure = now;
            if (++consecutiveFailures > 2)
            {
                Fail("WebView2 连续退出，请检查运行环境后重新打开 Klync。已保存的工作区仍保留在本机。");
                return;
            }
            await store.DrainAsync();
            if (closing) return;
            tray?.Dispose();
            tray = null;
            iconMode = null;
            DiscardPaper();
            var old = browser;
            browser = new WebView2();
            Content = browser;
            old.Dispose();
            if (!IsVisible) ShowMain();
            await InitializeAsync();
        }
        catch (Exception) { if (!closing) Fail("无法重新打开工作台，请重新启动 Klync。"); }
    }

    private void PostLifecycle(string lifecycle)
    {
        if (closing || reloading || backup.Restoring) return;
        try
        {
            var web = browser.CoreWebView2;
            if (web != null && DesktopBridge.Trusted(web.Source))
                web.PostWebMessageAsJson(JsonSerializer.Serialize(new { lifecycle }));
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException) { }
    }

    private void CheckBackgroundPolling()
    {
        if (closing) return;
        if (!IsVisible || WindowState == WindowState.Minimized) backgroundPoll.Start();
        else if (backgroundPoll.IsEnabled)
        {
            backgroundPoll.Stop();
            PostLifecycle("resume");
        }
    }

    private IntPtr WindowMessage(IntPtr hwnd, int message, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        const int powerBroadcast = 0x0218, displayChanged = 0x007e;
        if (message == powerBroadcast && wParam.ToInt32() is 7 or 18)
            Dispatcher.InvokeAsync(() => PostLifecycle("resume"));
        if (message == displayChanged) Dispatcher.InvokeAsync(() => PostLifecycle("resize"));
        return IntPtr.Zero;
    }

    internal void ShowMain()
    {
        if (closing || closed) return;
        if (!IsVisible) Show();
        if (WindowState == WindowState.Minimized)
            WindowState = presentation.MaximizedOnShow ? WindowState.Maximized : WindowState.Normal;
        Activate();
        browser.Focus();
    }

    private void ForwardTrayCommand(JsonElement command)
    {
        if (closing || preparingExit || reloading || backup.Busy) return;
        try
        {
            var web = browser.CoreWebView2;
            if (DesktopBridge.Trusted(web?.Source))
                web!.PostWebMessageAsJson(JsonSerializer.Serialize(new { tray = command }));
        }
        catch (Exception ex) when (ex is COMException or InvalidOperationException) { }
    }

    internal bool PrepareForLogoff()
    {
        // Never turn a Windows sign-out into "hide to tray". Protect an in-flight restore.
        if (backup.Restoring || preparingExit || updates.Pending != null) return false;
        quitting = true;
        return true;
    }

    internal void Quit()
    {
        if (closing || preparingExit || backup.Busy) return;
        quitting = true;
        Close();
    }

    private void Fail(string message)
    {
        Environment.ExitCode = 1;
        KlyncDialog.Notice(this, profile.Label, message, SymbolKind.Caution);
        reloading = false;
        Quit();
    }

    private async void StopAsync(object? sender, CancelEventArgs args)
    {
        if (closed) return;
        args.Cancel = true;
        if (closing || preparingExit || backup.Busy || (reloading && !quitting)) return;
        if (!quitting && tray?.Visible == true)
        {
            ReturnPaper();
            Hide();
            return;
        }
        preparingExit = true;
        IsEnabled = false;
        if (pageReady && !reloading)
        {
            bool saved = false;
            try
            {
                saved = await bridge.FlushAsync(ticket =>
                    browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { lifecycle = "flush", ticket })),
                    TimeSpan.FromSeconds(20));
            }
            catch (Exception ex) when (ex is COMException or InvalidOperationException) { }
            if (!saved)
            {
                IsEnabled = true;
                ShowMain();
                if (updates.Pending != null)
                {
                    updates.CancelInstall();
                    preparingExit = quitting = false;
                    KlyncDialog.Notice(this, "已取消更新", "工作区保存失败，请检查后再试。", SymbolKind.Caution);
                    return;
                }
                if (!KlyncDialog.Confirm(this, "仍要退出吗？", "无法确认工作区已保存，最近的修改可能会丢失。",
                    "仍然退出", "返回工作台", SymbolKind.Exit))
                {
                    preparingExit = quitting = false;
                    return;
                }
                IsEnabled = false;
            }
        }
        if (updates.Pending is { } folder)
        {
            try
            {
                if (!pageReady || reloading || backup.Busy || resetScheduled) throw new IOException();
                await store.DrainAsync();
                await WindowsInstaller.StartAsync(folder);
            }
            catch (Exception)
            {
                updates.CancelInstall();
                preparingExit = quitting = false;
                IsEnabled = true;
                KlyncDialog.Notice(this, "已取消更新", "未能启动安装程序，请稍后重试。", SymbolKind.Caution);
                return;
            }
        }
        closing = true;
        DiscardPaper();
        updates.Dispose();
        backgroundPoll.Stop();
        tray?.Dispose();
        await Task.Yield();
        try
        {
            await store.DrainAsync();
            if (worker != null) await worker.DisposeAsync();
        }
        finally
        {
            browser.Dispose();
            closed = true;
            Close();
        }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
