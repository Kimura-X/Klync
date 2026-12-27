using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Reflection.Metadata;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Klync.Core;
using Klync.Windows;
using Forms = System.Windows.Forms;

internal static partial class Program
{
    private static int failures;
    private static string? output;
    private static void Check(bool pass, string description)
    {
        Console.WriteLine((pass ? "PASS " : "FAIL ") + description);
        if (!pass) failures++;
    }

    private static IEnumerable<T> Descendants<T>(DependencyObject parent)
    {
        for (int i = 0; i < VisualTreeHelper.GetChildrenCount(parent); ++i)
        {
            var child = VisualTreeHelper.GetChild(parent, i);
            if (child is T item) yield return item;
            foreach (var inner in Descendants<T>(child)) yield return inner;
        }
    }

    private static void Capture(KlyncDialog dialog, string name)
    {
        if (output == null) return;
        var surface = dialog.Frame;
        dialog.UpdateLayout();
        var bitmap = new RenderTargetBitmap((int)Math.Ceiling(dialog.ActualWidth), (int)Math.Ceiling(dialog.ActualHeight), 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(surface);
        var png = new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(bitmap));
        using var stream = File.Create(Path.Combine(output, name + ".png"));
        png.Save(stream);
    }

    private static void Inspect(Window owner, Action<KlyncDialog> inspect, bool owned = true)
    {
        // Dispatch on the same STA as the real modal loop. Never touch other processes or user windows.
        owner.Dispatcher.BeginInvoke(DispatcherPriority.ApplicationIdle, (Action)(() =>
        {
            var modal = Application.Current.Windows.OfType<Window>().Single(w => w != owner && w.IsVisible);
            try
            {
                Check(modal.WindowStyle == WindowStyle.None && modal is KlyncDialog, "dialog uses Klync chrome");
                Check(owned ? modal.Owner == owner && !modal.ShowInTaskbar : modal.Owner == null && modal.ShowInTaskbar,
                    "dialog ownership and taskbar");
                var dialog = (KlyncDialog)modal;
                var buttons = dialog.Actions.Children.OfType<Button>().ToList();
                Check(buttons.All(b => b.ActualHeight >= 32 && b.ActualWidth <= dialog.ActualWidth - 44),
                    "action hit areas are not clipped");
                Check(dialog.Scroller.ViewportHeight > 0, "dialog content is visible");
                inspect(dialog);
            }
            catch (Exception ex) { Check(false, ex.ToString()); }
            finally { if (modal.IsVisible) modal.Close(); }
        }));
    }

    private static void Press(Button button) => button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    private static IEnumerable<Button> Buttons(KlyncDialog d) => d.Actions.Children.OfType<Button>();
    private static string Copy(KlyncDialog d) => string.Join("\n", Descendants<TextBlock>(d.Body).Select(t => t.Text));

    private static void Backups(Window owner, DesktopProfile profile)
    {
        var dialogs = new BackupDialogs(owner, profile);
        const string file = "Klync-20261224-093000.klyncbackup";
        const string password = "synthetic-only";
        const BindingFlags flags = BindingFlags.Instance | BindingFlags.NonPublic;
        typeof(BackupDialogs).GetField("selected", flags)!.SetValue(dialogs, file);
        object? Prompt(bool export, bool connections) => typeof(BackupDialogs).GetMethod("Prompt", flags)!
            .Invoke(dialogs, [export, connections]);
        PasswordBox[] fields = [];
        foreach (var mode in new[] { "black", "light", "nord", "dark" })
        {
            DesktopTheme.Select(mode);
            Inspect(owner, dialog =>
            {
                fields = Descendants<PasswordBox>(dialog.Body).ToArray();
                Check(fields.Length == 1 && Copy(dialog).Contains(file), "import shows one password and only the filename");
                Check(dialog.Resources["Surface"].ToString() == DesktopTheme.Brush(DesktopTheme.Current.Surface).ToString(), "theme " + mode);
                Check(fields[0].ContextMenu is { } edit && edit.Items.OfType<MenuItem>()
                    .Select(it => it.Command).SequenceEqual(new[] { System.Windows.Input.ApplicationCommands.Paste, System.Windows.Input.ApplicationCommands.SelectAll })
                    && edit.Items.OfType<MenuItem>().All(it => it.CommandTarget == fields[0]), "password offers only paste and select all");
                fields[0].Password = password;
                Check(!Copy(dialog).Contains(password), "password never rendered as plain text");
                Capture(dialog, "import-" + mode);
                if (mode == "black" && fields[0].ContextMenu is ContextMenu context)
                {
                    context.PlacementTarget = fields[0];
                    context.Opacity = 0;
                    context.IsOpen = true;
                    context.UpdateLayout();
                    Check(context.ActualWidth >= 155 && Descendants<Border>(context).Any(b => b.CornerRadius.TopLeft > 0),
                        "password popup uses the themed template");
                    context.IsOpen = false;
                }
                Press(Buttons(dialog).First());
            });
            Check(Prompt(false, false) == null && fields.All(f => f.Password.Length == 0), "cancel discards input");
        }
        DesktopTheme.Select("dark");
        Inspect(owner, dialog =>
        {
            fields = Descendants<PasswordBox>(dialog.Body).ToArray();
            var submit = Buttons(dialog).Single(b => b.IsDefault);
            Check(fields.Length == 2 && Copy(dialog).Contains("钉钉"), "export explains credentials and requires confirmation");
            Check(fields[0].ContextMenu != fields[1].ContextMenu, "each password field has an independent menu");
            fields[0].Password = "short";
            Press(submit);
            Check(dialog.IsVisible && Copy(dialog).Contains("1024"), "short password stays in modal");
            fields[0].Password = password;
            fields[1].Password = password + "x";
            Press(submit);
            Check(dialog.IsVisible && Copy(dialog).Contains("不一致"), "mismatch stays in modal");
            Capture(dialog, "export-invalid");
            fields[1].Password = password;
            Press(submit);
        });
        Check((string?)Prompt(true, true) == password && fields.All(f => f.Password.Length == 0), "valid input returned and fields cleared");

        foreach (bool connections in new[] { false, true })
        {
            DesktopTheme.Select(connections ? "light" : "black");
            var preview = JsonSerializer.SerializeToElement(new { connections, created = "2026-12-24 09:30",
                watch = 36, positions = 2, alerts = 1, trades = 0, scripts = 3, reports = 17 });
            Inspect(owner, dialog =>
            {
                var copy = Copy(dialog);
                Check(new[] { "自选\n36", "持仓\n2", "提醒\n1", "模拟成交\n0", "脚本\n3", "研报\n17" }.All(copy.Contains),
                    "all six preview counts paired with labels");
                Check(copy.Contains(connections ? "密钥也会被替换" : "密钥会保留") && copy.Contains("移除")
                    && copy.Contains("手动启用") && copy.Contains("自动备份"), "scope and risk disclosures");
                Check((string)Buttons(dialog).Single(b => b.IsDefault).Content == "取消", "restore defaults to cancel");
                Capture(dialog, connections ? "confirm-light" : "confirm-black");
                if (connections) Press(Buttons(dialog).Last());
                else Press(Buttons(dialog).Single(b => b.IsDefault));
            });
            Check(dialogs.Confirm(preview) == connections, "only explicit destructive action approves restore");
        }

        DesktopTheme.Select("black");
        const string undo = "Klync-before-import-20261224-093000-a1b2c3d4.klyncbackup";
        foreach (bool issues in new[] { false, true })
        {
            Inspect(owner, dialog =>
            {
                var body = Copy(dialog);
                Check(body.Contains(undo) && body.Contains("撤销") && body.Contains("重新加载"), "recovery instructions");
                Check(body.Contains("未加密") == issues && body.Contains("读取行情密钥失败") == issues, "both post-restore warnings");
                Capture(dialog, issues ? "restored-warning" : "restored");
                Press(Buttons(dialog).Single(b => b.IsDefault));
            });
            dialogs.Restored(new RestoreNotice(undo, issues, issues));
        }
    }

    private static void Tray(DesktopProfile profile)
    {
        var calls = new List<string>();
        using var tray = new TrayController(null!, "", profile.Root, profile.Label, () => calls.Add("show"), () => calls.Add("quit"),
            message => calls.Add(message.GetProperty("action").GetString()!), () => calls.Add("check"));
        var menu = (Forms.ContextMenuStrip)typeof(TrayController)
            .GetField("menu", BindingFlags.Instance | BindingFlags.NonPublic)!.GetValue(tray)!;
        menu.CreateControl();
        menu.PerformLayout();
        var rows = menu.Items.OfType<Forms.ToolStripMenuItem>().ToList();
        Check(rows.Count == 5 && rows.All(x => x.Height >= 32 * menu.DeviceDpi / 96),
            "tray actions have at least 32 logical pixels of hit area");
        Check(rows[0].Bounds.Top >= 60 * menu.DeviceDpi / 96 && rows[^1].Bounds.Bottom <= menu.Height
            && menu.Height - rows[^1].Bounds.Bottom <= 12 * menu.DeviceDpi / 96, "menu header and footer clear the controls");
        Check(menu.Renderer.GetType().Assembly == typeof(TrayController).Assembly, "menu uses application renderer");
        Check(menu.AccessibleName == profile.Label && rows.All(x => !x.Text!.Contains("测试")), "profile appears once");
        Check(rows[1].Text == "显示悬浮球" && rows[2].Text == "工作台设置…" && rows[3].Text == "检查更新…",
            "tray labels match the left-click panel");
        var current = rows[3];
        tray.UpdateStatus(JsonSerializer.SerializeToElement(new { available = "", busy = true }));
        Check(!current.Enabled, "updates disabled while busy");
        tray.UpdateStatus(JsonSerializer.SerializeToElement(new { available = "1.2.3", busy = false }));
        Check(current.Enabled && current.Text!.Contains("1.2.3"), "available version displayed");
        if (output != null)
        {
            foreach (var theme in new[] { "light", "dark", "nord", "black" })
            {
                DesktopTheme.Select(theme);
                using var plain = new TrayMenu("Klync", () => {}, () => {}, () => {}, () => {}, () => {});
                var surface = theme == "light" ? (Forms.ContextMenuStrip)menu : plain;
                ((TrayMenu)surface).SetIcon(Path.Combine(AppContext.BaseDirectory, "Resources", "icons", (theme switch
                {
                    "light" => "light-red", "black" => "dark-green", "nord" => "light-green", _ => "dark"
                }) + ".ico"));
                surface.CreateControl();
                surface.Opacity = 0;
                var area = Forms.Screen.PrimaryScreen!.WorkingArea;
                surface.Show(new System.Drawing.Point(area.Right - 2, area.Bottom - 2), Forms.ToolStripDropDownDirection.AboveLeft);
                surface.PerformLayout();
                Check(surface.Visible && area.Contains(surface.Bounds)
                    && surface.Items[1].Bounds.Top >= 50 * surface.DeviceDpi / 96
                    && surface.Items[surface.Items.Count - 1].Bounds.Bottom <= surface.Height,
                    "open popup fits work area with separate header " + theme);
                surface.Items.OfType<Forms.ToolStripMenuItem>().ElementAt(1).Select();
                using var bitmap = new System.Drawing.Bitmap(surface.Width, surface.Height);
                surface.DrawToBitmap(bitmap, surface.ClientRectangle);
                bitmap.Save(Path.Combine(output, "tray-" + theme + ".png"), System.Drawing.Imaging.ImageFormat.Png);
                surface.Close();
                Console.WriteLine($"Tray {surface.Size} " + string.Join(" ", surface.Items.Cast<Forms.ToolStripItem>().Select(x => x.Bounds)));
            }
        }
        foreach (var item in rows) item.PerformClick();
        Check(calls.SequenceEqual(new[] { "show", "toggle_floating", "show", "open_settings", "check", "quit" }),
            "tray actions preserve routing");
    }

    private static void CheckDialogTypes()
    {
        using var stream = File.OpenRead(typeof(TrayController).Assembly.Location);
        using var pe = new System.Reflection.PortableExecutable.PEReader(stream);
        var metadata = pe.GetMetadataReader();
        var native = metadata.TypeReferences.Select(metadata.GetTypeReference)
            .Any(type => metadata.GetString(type.Name) is "MessageBox" or "TaskDialog");
        Check(!native, "no stock message box reference in the Windows host");
    }

    private static void DesktopNotices(Window owner, DesktopProfile profile)
    {
        DesktopTheme.Select("nord");
        Inspect(owner, dialog =>
        {
            Check(Copy(dialog).Contains("仅支持模拟交易") && Copy(dialog).Contains("本机数据保存在 %LOCALAPPDATA%")
                && Copy(dialog).Contains("Kimura-X") && Copy(dialog).Contains("应用版本"), "about retains license and profile information");
            Capture(dialog, "about");
            Press(Buttons(dialog).Single());
        });
        owner.Icon = new IconBitmapDecoder(new Uri(Path.Combine(AppContext.BaseDirectory, "Resources", "icons", "light-green.ico")),
            BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad).Frames[^1];
        MarketWindow.ShowAbout(owner, profile, "测试版本");
        Inspect(owner, dialog =>
        {
            Check((string)Buttons(dialog).Single(b => b.IsDefault).Content == "返回工作台", "exit defaults to safety");
            Capture(dialog, "exit");
            Press(Buttons(dialog).First());
        });
        Check(!KlyncDialog.Confirm(owner, "仍要退出吗？", "无法确认工作区已保存，最近的修改可能会丢失。",
            "仍然退出", "返回工作台", SymbolKind.Exit), "cancel an unsaved exit");
        Inspect(owner, dialog =>
        {
            Check((string)Buttons(dialog).Single(b => b.IsDefault).Content == "取消", "overwrite defaults to cancel");
            Check(Copy(dialog).Contains("中文测试.klyncbackup"), "overwrite names the file");
            Capture(dialog, "overwrite");
            Press(Buttons(dialog).First());
        });
        Check(!KlyncDialog.ConfirmOverwrite(owner, "中文测试.klyncbackup"), "cancel overwrite");
        Inspect(owner, dialog => dialog.Close(), false);
        KlyncDialog.Notice(null, "Klync 已在运行", "请先切换到原来的 Windows 会话。");
        DesktopTheme.Select("dark");
    }

    private static void Updates(Window owner, DesktopProfile profile)
    {
        using var updates = new WindowsUpdates(profile, () => false, () => throw new Exception("unexpected exit"));
        var release = new WindowsRelease("test", "1.2.3", 10485760, "", string.Concat(Enumerable.Repeat("较长的更新说明\n", 80)));
        var method = typeof(WindowsUpdates).GetMethod("Prompt", BindingFlags.Instance | BindingFlags.NonPublic)!;
        Inspect(owner, dialog =>
        {
            Check(Buttons(dialog).Count() == 2 && !Buttons(dialog).Any(b => (string)b.Content == "立即更新"),
                "test profile cannot install updates");
            Check(Descendants<ScrollViewer>(dialog.Body).Any(view => view.ScrollableHeight > 0)
                && dialog.ActualHeight <= dialog.MaxHeight + 1,
                "long notes scroll within work area");
            Check((string)Buttons(dialog).Single(b => b.IsDefault).Content == "稍后提醒", "update defaults to later");
            dialog.Close();
        });
        Check(method.Invoke(updates, [release])?.ToString() == "Later", "closing defers update");
        Inspect(owner, dialog =>
        {
            Capture(dialog, "update");
            Press(Buttons(dialog).First());
        });
        Check(method.Invoke(updates, [release with { Notes = "调整托盘菜单，并改进备份预览和键盘操作。" }])?.ToString() == "Skip",
            "skip action retained");
    }

    [STAThread]
    private static int Main(string[] args)
    {
        output = args.SingleOrDefault();
        if (output != null) Directory.CreateDirectory(output);
        Forms.Application.SetHighDpiMode(Forms.HighDpiMode.PerMonitorV2);
        Check(MarketWindow.PaperRequest(DesktopBridge.Index, "about:blank", "KlyncPaper", true) &&
            MarketWindow.PaperRequest(DesktopBridge.Index, "", "KlyncPaper", true), "open a blank paper trading window");
        Check(!MarketWindow.PaperRequest("about:blank", "", "KlyncPaper", true) &&
            !MarketWindow.PaperRequest(DesktopBridge.Index, DesktopBridge.Index, "KlyncPaper", true) &&
            !MarketWindow.PaperRequest(DesktopBridge.Index, "about:blank", "_blank", true) &&
            !MarketWindow.PaperRequest(DesktopBridge.Index, "about:blank", "KlyncPaper", false),
            "reject untrusted, navigable, unrelated and unsolicited trading windows");
        // The command-line update worker and early startup failures have no Application yet.
        var startup = new KlyncDialog(null, "更新已安装", "启动测试", SymbolKind.Success) { Opacity = 0 };
        startup.AddAction("知道了", startup.Close, "primary", safeDefault: true);
        startup.ContentRendered += (_, _) =>
        {
            Check(startup.Owner == null && startup.Frame.ActualWidth > 240, "standalone worker dialog loads before Application");
            startup.Close();
        };
        startup.ShowDialog();
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        var owner = new Window { Width = 480, Height = 450, ShowInTaskbar = false, Opacity = 0, ShowActivated = false };
        EventManager.RegisterClassHandler(typeof(KlyncDialog), FrameworkElement.LoadedEvent,
            new RoutedEventHandler((sender, _) => ((KlyncDialog)sender).Opacity = 0));
        owner.Show();
        var scratch = Directory.CreateTempSubdirectory("Klync-desktop-tests-");
        try
        {
            var profile = DesktopProfile.Open(scratch.FullName, ["--test-profile", "中文界面"]);
            Backups(owner, profile);
            Tray(profile);
            CheckDialogTypes();
            Icons(profile);
            DesktopNotices(owner, profile);
            Updates(owner, profile);
        }
        finally
        {
            owner.Close();
            app.Shutdown();
            scratch.Delete(true);
        }
        return failures == 0 ? 0 : 1;
    }
}
