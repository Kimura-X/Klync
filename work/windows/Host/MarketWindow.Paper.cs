using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using Klync.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Forms = System.Windows.Forms;

namespace Klync.Windows;

internal sealed partial class MarketWindow
{
    private Window? paperWindow;
    private bool paperReturning;
    private int paperDark;

    // Never give a popup a worker, message handler, profile of its own or authority to navigate.
    // The original page adopts the live form into the blank window returned by window.open.
    internal static bool PaperRequest(string origin, string uri, string name, bool initiated) =>
        initiated && DesktopBridge.Trusted(origin) && name == "KlyncPaper" && uri is "" or "about:blank";

    private async void OpenPaper(CoreWebView2 opener, CoreWebView2NewWindowRequestedEventArgs request)
    {
        if (paperWindow != null || !pageReady || reloading || closing || preparingExit || backup.Busy) return;
        long currentPage = page;
        using var deferral = request.GetDeferral();
        Window? panel = null;
        try
        {
            // Leave the WebView2 callback before creating the owned WPF window.
            await System.Windows.Threading.Dispatcher.Yield();
            if (!Ready() || paperWindow != null) return;
            var view = new WebView2();
            panel = new Window
            {
                Owner = this, Content = view, Title = "模拟交易 · Klync", Icon = Icon,
                Width = 412, Height = 786, MinWidth = 324, MinHeight = 414,
                Background = DesktopTheme.Brush(DesktopTheme.Current.Surface),
                ShowInTaskbar = false, UseLayoutRounding = true,
                WindowStartupLocation = WindowStartupLocation.Manual
            };
            paperWindow = panel;
            panel.SourceInitialized += (_, _) =>
            {
                var area = WorkArea.From(Forms.Screen.FromHandle(new WindowInteropHelper(this).Handle));
                var a = area.Bounds;
                int Px(double n) => (int)Math.Round(n * area.Scale);
                int w = Math.Min(a.Width, Px(panel.Width)), h = Math.Min(a.Height, Px(panel.Height));
                var near = PointToScreen(new Point(0, 0));
                var far = PointToScreen(new Point(ActualWidth, 0));
                int x = (int)far.X + Px(8);
                if (x + w > a.Left + a.Width && near.X - w - Px(8) >= a.Left)
                    x = (int)near.X - w - Px(8);
                var handle = new WindowInteropHelper(panel).Handle;
                WorkArea.Place(handle, new(Math.Clamp(x, a.Left, a.Left + a.Width - w),
                    Math.Clamp((int)near.Y, a.Top, a.Top + a.Height - h), w, h));
                DwmSetWindowAttribute(handle, 20, ref paperDark, sizeof(int));
            };
            panel.StateChanged += (_, _) =>
            {
                // A user minimizing the companion expects the next open to restore it.
                // Leave owned windows alone when Windows minimizes the workbench.
                if (paperWindow == panel && panel.WindowState == WindowState.Minimized &&
                    IsVisible && WindowState != WindowState.Minimized && !closing && !reloading)
                    ReturnPaper(collapse: true);
            };
            panel.Closing += (_, args) =>
            {
                if (paperWindow != panel || closing || reloading) return;
                args.Cancel = true;
                ReturnPaper();
            };
            panel.Closed += (_, _) =>
            {
                if (panel == paperWindow) paperWindow = null;
                view.Dispose();
            };
            panel.Show();
            await view.EnsureCoreWebView2Async(opener.Environment);
            if (panel != paperWindow) return;
            if (!Ready()) { DiscardPaper(); return; }
            var web = view.CoreWebView2;
            LocalView.Configure(web, DesktopBridge.Host, Path.Combine(resources, "web"));
            web.Settings.IsWebMessageEnabled = false;
            web.NavigationStarting += (_, e) => e.Cancel = e.Uri != "about:blank";
            web.NewWindowRequested += (_, e) => e.Handled = true;
            web.WindowCloseRequested += (_, _) => Dispatcher.InvokeAsync(() =>
            {
                if (panel == paperWindow) DiscardPaper();
            });
            web.ProcessFailed += (_, e) =>
            {
                if (panel == paperWindow &&
                    e.ProcessFailedKind is CoreWebView2ProcessFailedKind.BrowserProcessExited or
                        CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Dispatcher.InvokeAsync(() => { if (panel == paperWindow) ReturnPaper(); });
            };
            request.NewWindow = web;
            // Let the deferral complete before the opener adopts its form. A closed
            // or cancelled opener must never leave a second, empty window behind.
            _ = Dispatcher.InvokeAsync(async () =>
            {
                if (panel != paperWindow) return;
                try
                {
                    if (Ready() && await opener.ExecuteScriptAsync("window.paperDesk?.windowReady()")
                        .WaitAsync(TimeSpan.FromSeconds(5)) == "true") return;
                }
                catch (Exception ex) when (ex is InvalidOperationException or COMException or
                    TimeoutException or OperationCanceledException) { }
                if (panel == paperWindow) ReturnPaper();
            });
        }
        catch (Exception)
        {
            if (panel != null && panel == paperWindow) DiscardPaper();
        }

        bool Ready() => !closing && !reloading && !preparingExit && IsVisible && pageReady &&
                        currentPage == page && browser.CoreWebView2 == opener && DesktopBridge.Trusted(opener.Source);
    }

    private async void ReturnPaper(bool collapse = false)
    {
        var panel = paperWindow;
        if (panel == null || paperReturning) return;
        paperReturning = true;
        try
        {
            var web = browser.CoreWebView2;
            if (pageReady && !reloading && !closing && DesktopBridge.Trusted(web.Source))
                await web.ExecuteScriptAsync(collapse ? "window.paperDesk?.close()" : "window.paperDesk?.rejoin()")
                    .WaitAsync(TimeSpan.FromSeconds(2));
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException or TimeoutException or OperationCanceledException) { }
        finally
        {
            if (panel == paperWindow) DiscardPaper();
            paperReturning = false;
        }
    }

    private void DiscardPaper()
    {
        var panel = paperWindow;
        paperWindow = null;
        panel?.Close();
    }
}
