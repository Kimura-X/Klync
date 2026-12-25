using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using Klync.Core;
using Forms = System.Windows.Forms;
using Point = System.Drawing.Point;

namespace Klync.Windows;

internal readonly record struct WorkArea(string Device, PopupBounds Bounds, double Scale)
{
    internal static WorkArea At(Point cursor) => From(Forms.Screen.FromPoint(cursor));
    internal static WorkArea From(Forms.Screen screen)
    {
        var a = screen.WorkingArea;
        var center = new Point(a.Left + a.Width / 2, a.Top + a.Height / 2);
        double scale = GetDpiForMonitor(MonitorFromPoint(center, 2), 0, out var dpi, out _) == 0
            ? dpi / 96.0 : 1;
        return new(screen.DeviceName, new(a.Left, a.Top, Math.Max(1, a.Width), Math.Max(1, a.Height)), scale);
    }

    internal static void Place(IntPtr handle, PopupBounds b) =>
        SetWindowPos(handle, IntPtr.Zero, b.Left, b.Top, b.Width, b.Height, 0x0014); // no z-order or focus change

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(Point point, uint flags);
    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr handle, IntPtr after, int x, int y, int w, int h, uint flags);
}

// A launcher, not a second market renderer. The tray owns the only WebView2 panel.
internal sealed class FloatingBall : Window
{
    private readonly string root;
    private readonly Border face;
    private readonly Action toggle;
    private readonly Action<Point> menu;
    private FloatingPosition? saved;
    private WorkArea display;
    private PopupBounds bounds, start;
    private Point? press;
    private bool dragging, closed, relocating;
    private IntPtr hwnd;
    internal event Action? Moved;
    internal PopupBounds PanelBounds => bounds.Beside(display.Bounds, display.Scale);

    internal FloatingBall(string root, string label, ImageSource image, Action toggle, Action<Point> menu)
    {
        this.root = root;
        this.toggle = toggle;
        this.menu = menu;
        Title = label + " · 悬浮球";
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        Topmost = true;
        ShowActivated = ShowInTaskbar = Focusable = false;
        Width = Height = FloatingPosition.Diameter;
        UseLayoutRounding = true;
        Opacity = .88;
        face = new Border
        {
            Margin = new Thickness(4), CornerRadius = new CornerRadius(40),
            BorderThickness = new Thickness(1), BorderBrush = DesktopTheme.Brush("#94A3B8", .55),
            Cursor = Cursors.Hand, ToolTip = label + " · 单击查看行情，拖动调整位置，右键显示菜单",
            Effect = new DropShadowEffect { BlurRadius = 7, ShadowDepth = 1, Opacity = .32 }
        };
        AutomationProperties.SetName(face, Title);
        Content = face;
        SetImage(image);
        MouseEnter += (_, _) => Opacity = 1;
        MouseLeave += (_, _) => { if (!dragging) Opacity = .88; };
        MouseLeftButtonDown += Begin;
        MouseMove += Move;
        MouseLeftButtonUp += End;
        MouseRightButtonUp += (_, _) => { if (press == null) this.menu(Forms.Cursor.Position); };
        LostMouseCapture += (_, _) => CancelPress();
        SourceInitialized += (_, _) =>
        {
            hwnd = new WindowInteropHelper(this).Handle;
            HwndSource.FromHwnd(hwnd)?.AddHook(HandleMessage);
            try { saved = FloatingPosition.Load(root); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
            Restore();
        };
        Loaded += (_, _) => Restore();
        Closed += (_, _) => { closed = true; CancelPress(); };
    }

    internal void SetImage(ImageSource image) => face.Background = new ImageBrush(image)
    {
        Viewbox = new Rect(.04, .04, .92, .92), Stretch = Stretch.UniformToFill
    };

    private IntPtr HandleMessage(IntPtr handle, int msg, IntPtr w, IntPtr l, ref bool handled)
    {
        // Do not deactivate an open panel just before the user clicks the ball to close it.
        if (msg == 0x0021) { handled = true; return 3; } // WM_MOUSEACTIVATE, MA_NOACTIVATE
        if (msg is 0x007E or 0x001A or 0x02E0 && !relocating && press == null) // topology, work area, DPI
        {
            relocating = true;
            Dispatcher.InvokeAsync(() => { relocating = false; Restore(); });
        }
        return IntPtr.Zero;
    }

    private void Restore()
    {
        if (closed || press != null) return;
        var screen = Forms.Screen.AllScreens.FirstOrDefault(s => s.DeviceName == saved?.Monitor)
            ?? Forms.Screen.FromPoint(Forms.Cursor.Position);
        display = WorkArea.From(screen);
        Position((saved ?? new FloatingPosition(display.Device, .98, .55)).Restore(display.Bounds, display.Scale));
    }

    private void Position(PopupBounds next)
    {
        bounds = next;
        WorkArea.Place(hwnd, next);
        Moved?.Invoke();
    }

    private void Begin(object sender, MouseButtonEventArgs e)
    {
        if (!CaptureMouse()) return;
        press = Forms.Cursor.Position;
        start = bounds;
        e.Handled = true;
    }

    private void Move(object sender, MouseEventArgs e)
    {
        if (press is not { } down || !IsMouseCaptured || e.LeftButton != MouseButtonState.Pressed) return;
        var cursor = Forms.Cursor.Position;
        if (!dragging && !FloatingPosition.Dragged(cursor.X - down.X, cursor.Y - down.Y, display.Scale)) return;
        dragging = true;
        face.Cursor = Cursors.SizeAll;
        ToolTipService.SetIsEnabled(face, false);
        display = WorkArea.At(cursor);
        var a = display.Bounds;
        int side = Math.Min(Math.Min(a.Width, a.Height), (int)Math.Round(FloatingPosition.Diameter * display.Scale));
        int x = cursor.X - (int)Math.Round((down.X - start.Left) * (double)side / start.Width);
        int y = cursor.Y - (int)Math.Round((down.Y - start.Top) * (double)side / start.Height);
        Position(new(Math.Clamp(x, a.Left, a.Left + a.Width - side),
                     Math.Clamp(y, a.Top, a.Top + a.Height - side), side, side));
    }

    private void End(object sender, MouseButtonEventArgs e)
    {
        if (press is not { } down) return;
        var up = Forms.Cursor.Position;
        bool moved = dragging || FloatingPosition.Dragged(up.X - down.X, up.Y - down.Y, display.Scale);
        CancelPress();
        e.Handled = true;
        if (!moved) { toggle(); return; }
        saved = FloatingPosition.Capture(display.Device, bounds, display.Bounds);
        try { saved.Save(root); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            face.ToolTip = Title + " · 位置仅在本次运行期间生效，无法保存到本机";
        }
    }

    private void CancelPress()
    {
        press = null;
        dragging = false;
        face.Cursor = Cursors.Hand;
        ToolTipService.SetIsEnabled(face, true);
        if (IsMouseCaptured) ReleaseMouseCapture();
        if (!IsMouseOver) Opacity = .88;
    }
}
