using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shapes;
using Forms = System.Windows.Forms;

namespace Klync.Windows;

internal enum SymbolKind { Key, Restore, Success, File, Caution, About, Update, Plug, Exit, Folder, Info }

internal partial class KlyncDialog : Window
{
    private readonly DesktopTheme theme = DesktopTheme.Current;
    private Control? initialFocus;
    private readonly double preferredWidth;

    internal KlyncDialog(Window? owner, string title, string subtitle, SymbolKind kind, double width = 504)
    {
        InitializeComponent();
        theme.Install(Resources);
        Title = title;
        AutomationProperties.SetName(this, title);
        Subtitle.Text = subtitle;
        if (subtitle.Length == 0) Subtitle.Visibility = Visibility.Collapsed;
        var color = kind switch
        {
            SymbolKind.Caution or SymbolKind.Restore or SymbolKind.Exit => theme.Warning,
            SymbolKind.Success => theme.Success,
            _ => theme.Accent
        };
        Icon = owner?.Icon ?? Application.Current?.MainWindow?.Icon;
        if (kind == SymbolKind.About && Icon != null)
        {
            Symbol.Child = new Image { Source = Icon, Stretch = Stretch.Uniform };
            RenderOptions.SetBitmapScalingMode(Symbol.Child, BitmapScalingMode.HighQuality);
        }
        else
        {
            Symbol.Background = DesktopTheme.Brush(color, .12);
            Symbol.Child = Glyph(kind, color);
        }
        preferredWidth = width;
        if (owner is { IsVisible: true } && owner.WindowState != WindowState.Minimized)
        {
            Owner = owner;
            WindowStartupLocation = WindowStartupLocation.CenterOwner;
        }
        else
        {
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ShowInTaskbar = true;
        }
        Fit();
        DpiChanged += (_, _) => Fit();
        ContentRendered += (_, _) => initialFocus?.Focus();
        PreviewKeyDown += (_, e) =>
        {
            if (e.Key != Key.Escape || Keyboard.Modifiers != ModifierKeys.None) return;
            e.Handled = true;
            Close();
        };
    }

    private void Fit()
    {
        var target = IsVisible ? this : Owner;
        var area = target == null ? Forms.Screen.FromPoint(Forms.Cursor.Position).WorkingArea :
            Forms.Screen.FromHandle(new WindowInteropHelper(target).Handle).WorkingArea;
        var dpi = VisualTreeHelper.GetDpi(target ?? this);
        MaxHeight = area.Height / dpi.DpiScaleY;
        Width = Math.Min(preferredWidth, area.Width / dpi.DpiScaleX);
    }

    private void DragHeader(object sender, MouseButtonEventArgs e)
    {
        if (!CloseButton.IsMouseOver && e.LeftButton == MouseButtonState.Pressed) DragMove();
    }

    private void CloseDialog(object sender, RoutedEventArgs e) => Close();

    private static Viewbox Glyph(SymbolKind kind, string color, int size = 22)
    {
        string data = kind switch
        {
            SymbolKind.Key => "M6,10 H18 Q20,10 20,12 V20 Q20,22 18,22 H6 Q4,22 4,20 V12 Q4,10 6,10 Z M7,10 V7 A5,5 0 0 1 17,7 V10 M12,15 V17",
            SymbolKind.Restore => "M3,10 A9,9 0 1 1 5,18 M3,4 V10 H9 M12,7 V12 L15,14",
            SymbolKind.Success => "M21,12 A9,9 0 1 1 3,12 A9,9 0 1 1 21,12 M8,12 L11,15 L16,9.5",
            SymbolKind.File => "M6,2 H14 L20,8 V20 Q20,22 18,22 H6 Q4,22 4,20 V4 Q4,2 6,2 Z M14,2 V8 H20 M8,13 H16 M8,17 H13",
            SymbolKind.Caution => "M10.4,4 Q12,1 13.6,4 L22,18.5 Q23.5,21 20.5,21 H3.5 Q0.5,21 2,18.5 Z M12,9 V13.5 M12,17 V17.2",
            SymbolKind.Update => "M3,10 A9,9 0 0 1 18.5,5.5 L21,8 M21,3 V8 H16 M21,14 A9,9 0 0 1 5.5,18.5 L3,16 M3,21 V16 H8",
            SymbolKind.Plug => "M8,3 V8 M16,3 V8 M5,8 H19 M6,8 V12 A6,6 0 0 0 18,12 V8 M12,18 V22",
            SymbolKind.Exit => "M10,3 H5 Q3,3 3,5 V19 Q3,21 5,21 H10 M9,12 H21 M16,7 L21,12 L16,17",
            SymbolKind.Folder => "M2,6 Q2,4 4,4 H9 L12,7 H20 Q22,7 22,9 V18 Q22,20 20,20 H4 Q2,20 2,18 Z M2,10 H22",
            _ => "M21,12 A9,9 0 1 1 3,12 A9,9 0 1 1 21,12 M12,11 V16 M12,7.5 V7.7"
        };
        var canvas = new Canvas { Width = 24, Height = 24 };
        canvas.Children.Add(new Path
        {
            Data = Geometry.Parse(data), Stroke = DesktopTheme.Brush(color), StrokeThickness = 1.9,
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round,
            StrokeLineJoin = PenLineJoin.Round
        });
        return new Viewbox { Width = size, Height = size, Child = canvas };
    }

    internal TextBlock Copy(string text, bool heading = false, double top = 0) => new()
    {
        Text = text, TextWrapping = TextWrapping.Wrap, LineHeight = 21, FontSize = 13.5,
        Foreground = DesktopTheme.Brush(heading ? theme.Ink : theme.Secondary),
        FontWeight = heading ? FontWeights.SemiBold : FontWeights.Normal,
        Margin = new Thickness(0, top, 0, 0)
    };

    internal void FileCard(string name, string? detail = null)
    {
        var grid = new DockPanel();
        var icon = Glyph(SymbolKind.File, theme.Secondary, 19);
        icon.Margin = new Thickness(0, 0, 10, 0);
        DockPanel.SetDock(icon, Dock.Left);
        grid.Children.Add(icon);
        var lines = new StackPanel();
        lines.Children.Add(Copy(name, true));
        if (!string.IsNullOrEmpty(detail)) lines.Children.Add(Copy(detail, top: 2));
        grid.Children.Add(lines);
        Body.Children.Add(new Border
        {
            CornerRadius = new CornerRadius(10), Padding = new Thickness(13, 10, 13, 10),
            Background = DesktopTheme.Brush(theme.Well), Child = grid
        });
    }

    internal void Caution(string text)
    {
        var note = Copy(text);
        note.Foreground = DesktopTheme.Brush(theme.Warning);
        var stack = new DockPanel();
        var icon = Glyph(SymbolKind.Caution, theme.Warning, 17);
        icon.VerticalAlignment = VerticalAlignment.Top;
        icon.Margin = new Thickness(0, 3, 9, 0);
        stack.Children.Add(icon);
        stack.Children.Add(note);
        Body.Children.Add(new Border
        {
            Child = stack, Margin = new Thickness(0, 13, 0, 0), CornerRadius = new CornerRadius(9),
            Background = DesktopTheme.Brush(theme.Warning, .09), Padding = new Thickness(12, 10, 12, 10)
        });
    }

    internal void FocusFirst(Control control) => initialFocus = control;

    internal Button AddAction(string label, Action invoke, string style = "normal", bool safeDefault = false)
    {
        var button = new Button
        {
            Content = label, Tag = style, MinWidth = 82, IsDefault = safeDefault,
            Margin = new Thickness(10, 5, 0, 2)
        };
        if (style is "primary" or "danger")
        {
            button.SetResourceReference(BackgroundProperty, style == "danger" ? "Danger" : "Accent");
            button.SetResourceReference(ForegroundProperty, style == "danger" ? "OnDanger" : "OnAccent");
            button.BorderThickness = new Thickness(0);
        }
        button.Click += (_, _) => invoke();
        Actions.Children.Add(button);
        if (safeDefault) FocusFirst(button);
        return button;
    }

    internal void AddConfirmation(string accept, string cancel = "取消")
    {
        AddAction(cancel, Close, safeDefault: true);
        AddAction(accept, () => DialogResult = true, "danger");
    }

    internal static bool ConfirmOverwrite(Window owner, string fileName)
    {
        var dialog = new KlyncDialog(owner, "替换已有文件？", "所选位置已有同名文件。", SymbolKind.Caution);
        dialog.FileCard(fileName);
        dialog.Body.Children.Add(dialog.Copy("替换后将无法通过 Klync 找回原文件。", top: 12));
        dialog.AddConfirmation("替换文件");
        return dialog.ShowDialog() == true;
    }

    internal static bool Confirm(Window owner, string title, string message, string accept,
        string cancel = "取消", SymbolKind kind = SymbolKind.Caution)
    {
        var dialog = new KlyncDialog(owner, title, "", kind);
        dialog.Body.Children.Add(dialog.Copy(message));
        dialog.AddConfirmation(accept, cancel);
        return dialog.ShowDialog() == true;
    }

    internal static void Notice(Window? owner, string title, string message, SymbolKind kind = SymbolKind.Info)
    {
        var dialog = new KlyncDialog(owner, title, "", kind);
        dialog.Body.Children.Add(dialog.Copy(message));
        dialog.AddAction("知道了", dialog.Close, "primary", safeDefault: true);
        dialog.ShowDialog();
    }
}
