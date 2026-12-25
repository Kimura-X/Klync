using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using Klync.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Forms = System.Windows.Forms;
using Icon = System.Drawing.Icon;
using Point = System.Drawing.Point;

namespace Klync.Windows;

internal sealed class TrayController : IDisposable
{
    private readonly CoreWebView2Environment environment;
    private readonly string resources, label, root;
    private FloatingBall? ball;
    private bool byBall;
    private readonly Action<JsonElement> forward;
    private readonly Action show, quit, checkUpdate;
    private JsonElement? updateState;
    private readonly TrayBridge bridge = new();
    private readonly Forms.NotifyIcon icon = new();
    private readonly TrayMenu menu;
    private Icon? image;
    private Window? panel;
    private WebView2? view;
    private bool pinned, ready, disposed;
    private long dismissedAt = -1000;
    public bool Visible => !disposed && bridge.Enabled && icon.Visible;

    public TrayController(CoreWebView2Environment environment, string resources, string root, string label,
        Action show, Action quit, Action<JsonElement> forward, Action checkUpdate)
    {
        this.environment = environment;
        this.resources = resources;
        this.label = label;
        this.root = root;
        this.show = show;
        this.quit = quit;
        this.checkUpdate = checkUpdate;
        this.forward = forward;
        menu = new TrayMenu(label, show, () =>
        {
            show();
            forward(JsonSerializer.SerializeToElement(new { action = "open_settings" }));
        }, checkUpdate, () => forward(JsonSerializer.SerializeToElement(new { action = "toggle_floating" })), quit);
        icon.ContextMenuStrip = menu;
        icon.MouseClick += (_, e) =>
        {
            if (e.Button != Forms.MouseButtons.Left || !Visible) return;
            TogglePanel(false);
        };
        icon.BalloonTipClicked += (_, _) => show();
        icon.DoubleClick += (_, _) => { Dismiss(); show(); };
    }

    public bool NotifyPrice(string text)
    {
        if (!Visible || bridge.Snapshot is not { } snapshot) return false;
        if (!snapshot.TryGetProperty("privacyMode", out var privacy) || privacy.ValueKind != JsonValueKind.False)
            text = "有一条价格警报触发，请打开 Klync 查看。";
        icon.ShowBalloonTip(5000, label + " · 价格警报", text, Forms.ToolTipIcon.Info);
        return true;
    }

    public void SetIcon(string path, System.Windows.Media.ImageSource? windowIcon = null)
    {
        var next = new Icon(path, 32, 32);
        menu.SetIcon(path);
        icon.Icon = next;
        if (panel != null && windowIcon != null) panel.Icon = windowIcon;
        if (windowIcon != null) ball?.SetImage(windowIcon);
        image?.Dispose();
        image = next;
    }

    public bool Update(string action, JsonElement body)
    {
        if (disposed) return false;
        if (action is "menubar_chart_data" or "menubar_copy_result")
        {
            if (Visible) Push(action, body.GetProperty("payload"));
            return true;
        }
        bool wasVisible = Visible;
        bridge.Update(action, body);
        if (!bridge.Enabled)
        {
            Reset();
            if (wasVisible) show();
            return true;
        }
        if (image == null) SetIcon(Path.Combine(resources, "icons", "dark.ico"));
        var title = label + " · " + (bridge.Status.Length > 0 ? bridge.Status : "实时自选行情");
        // Shell_NotifyIconW allows 127 UTF-16 code units plus the terminating NUL.
        if (title.Length > 127) title = title[..(char.IsHighSurrogate(title[126]) ? 126 : 127)];
        if (icon.Text != title) icon.Text = title;
        if (!icon.Visible) icon.Visible = true;
        if (action == "menubar_sync")
        {
            SetBall(bridge.Snapshot is { } s && s.TryGetProperty("floatingBall", out var enabled)
                && enabled.ValueKind == JsonValueKind.True);
            Sync();
        }
        return true;
    }

    public void UpdateStatus(JsonElement status)
    {
        updateState = status;
        string? version = status.GetProperty("available").GetString();
        menu.UpdateStatus(version, status.GetProperty("busy").GetBoolean());
        Push("update_status", status);
    }

    private void Sync()
    {
        if (bridge.Snapshot is { } snapshot) Push("menubar_sync", snapshot);
    }

    private void Push(string action, JsonElement payload)
    {
        if (!ready || view == null) return;
        try
        {
            var web = view.CoreWebView2;
            if (web?.Source == TrayBridge.Page)
                web.PostWebMessageAsJson(JsonSerializer.Serialize(new { action, payload }));
        }
        catch (Exception e) when (e is InvalidOperationException or COMException) { Dismiss(); }
    }

    private void SetBall(bool enabled)
    {
        if (enabled == (ball != null)) return;
        if (!enabled)
        {
            if (byBall) Dismiss();
            ball?.Close();
            ball = null;
        }
        else
        {
            var source = Application.Current?.MainWindow?.Icon ?? Imaging.CreateBitmapSourceFromHIcon(
                image!.Handle, Int32Rect.Empty, System.Windows.Media.Imaging.BitmapSizeOptions.FromEmptyOptions());
            ball = new FloatingBall(root, label, source, () => TogglePanel(true), point => menu.Show(point));
            ball.Moved += () =>
            {
                if (byBall && panel != null && ball != null)
                    WorkArea.Place(new WindowInteropHelper(panel).Handle, ball.PanelBounds);
            };
            ball.Show();
        }
        menu.BallVisible(enabled);
    }

    private void TogglePanel(bool fromBall)
    {
        if (!Visible) return;
        if (panel != null)
        {
            bool close = byBall == fromBall;
            Dismiss();
            if (close) return;
        }
        else if (!fromBall && Environment.TickCount64 - dismissedAt <= 220) return;
        byBall = fromBall;
        ShowPanel();
    }

    private async void ShowPanel()
    {
        var cursor = Forms.Cursor.Position;
        var browser = new WebView2();
        var window = new Window
        {
            Title = label + " · 自选行情", WindowStyle = WindowStyle.None, ShowInTaskbar = false,
            ResizeMode = ResizeMode.NoResize, Topmost = true, Width = 360, Height = 520,
            UseLayoutRounding = true, Background = DesktopTheme.Brush(DesktopTheme.Current.Surface),
            Icon = Application.Current?.MainWindow?.Icon, Content = browser
        };
        view = browser;
        panel = window;
        window.Deactivated += (_, _) =>
        {
            if (panel == window && !pinned)
            {
                dismissedAt = Environment.TickCount64;
                Dismiss();
            }
        };
        window.Closed += (_, _) =>
        {
            if (panel == window) { panel = null; view = null; pinned = ready = false; }
            browser.Dispose();
        };
        try
        {
            var hwnd = new WindowInteropHelper(window).EnsureHandle();
            Place(hwnd, cursor);
            window.Show();
            Place(hwnd, cursor);
            window.Activate();
            await browser.EnsureCoreWebView2Async(environment);
            if (panel != window) return;
            var web = browser.CoreWebView2;
            LocalView.Configure(web, TrayBridge.Host, Path.Combine(resources, "tray"));
            web.NavigationStarting += (_, e) => e.Cancel = e.Uri != TrayBridge.Page;
            web.NewWindowRequested += (_, e) => e.Handled = true;
            web.NavigationCompleted += (_, e) =>
            {
                if (panel != window) return;
                if (!e.IsSuccess) window.Dispatcher.InvokeAsync(() => FailPanel(window));
                else browser.Focus();
            };
            web.ProcessFailed += (_, _) => window.Dispatcher.InvokeAsync(() => FailPanel(window));
            web.WebMessageReceived += (_, e) =>
            {
                if (panel != window || web.Source != TrayBridge.Page ||
                    bridge.Command(e.Source, e.WebMessageAsJson) is not { } command) return;
                // WebView2 callbacks must return before the view can be destroyed.
                window.Dispatcher.InvokeAsync(() =>
                {
                    if (panel == window && Visible) Dispatch(command);
                });
            };
            web.Navigate(TrayBridge.Page);
        }
        catch (Exception) { FailPanel(window); }
    }

    private void Dispatch(JsonElement command)
    {
        string? action = command.GetProperty("action").GetString();
        switch (action)
        {
            case "ready": ready = true; Sync(); if (updateState is { } state) Push("update_status", state); return;
            case "check_update": checkUpdate(); return;
            case "pin": pinned = command.GetProperty("pinned").GetBoolean(); return;
            case "quit": quit(); return;
            case "open_main" or "open_asset" or "open_settings":
                if (!pinned) Dismiss();
                show();
                if (action == "open_main") return;
                break;
        }
        forward(command);
    }

    private void FailPanel(Window window)
    {
        if (panel != window) return;
        Dismiss();
        show();
        KlyncDialog.Notice(Application.Current?.MainWindow, "无法载入托盘面板", "请检查 WebView2 和本地资源。", SymbolKind.Caution);
    }

    private void Place(IntPtr hwnd, Point cursor)
    {
        if (byBall && ball != null)
        {
            WorkArea.Place(hwnd, ball.PanelBounds);
            return;
        }
        var screen = WorkArea.At(cursor);
        var a = screen.Bounds;
        WorkArea.Place(hwnd, PopupBounds.Fit(cursor.X, cursor.Y, a.Left, a.Top, a.Width, a.Height, screen.Scale));
    }

    private void Dismiss()
    {
        byBall = false;
        var previous = panel;
        panel = null;
        view = null;
        pinned = ready = false;
        previous?.Close();
    }

    public void Reset()
    {
        Dismiss();
        SetBall(false);
        bridge.Reset();
        icon.Visible = false;
        icon.Text = label;
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        Reset();
        icon.Dispose();
        menu.Dispose();
        image?.Dispose();
    }
}
