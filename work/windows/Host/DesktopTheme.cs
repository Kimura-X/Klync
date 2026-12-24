using System.Windows;
using System.Windows.Media;
using Microsoft.Win32;

namespace Klync.Windows;

// Keep the native surfaces independent of the renderer. Only the validated theme name crosses the bridge.
internal sealed record DesktopTheme(
    string Surface, string Well, string Hover, string Line, string Ink, string Secondary,
    string Accent, string OnAccent, string AccentHover, string Danger, string Warning, string Success)
{
    private static readonly DesktopTheme Light = new(
        "#FFFFFF", "#F4F7FB", "#E7EEF6", "#DCE4EF", "#0F172A", "#53647C",
        "#2563EB", "#FFFFFF", "#1D4ED8", "#C52240", "#A7520B", "#047857");
    private static readonly DesktopTheme Dark = new(
        "#101724", "#182131", "#222F43", "#2A384D", "#EDF2F7", "#A5B3C9",
        "#38BDF8", "#05080F", "#70D5FF", "#FF7188", "#FBBF24", "#34D399");
    private static readonly DesktopTheme Black = new(
        "#0D1016", "#181C24", "#252A34", "#2A303C", "#EBEFF5", "#ADB5C4",
        "#F1F5F9", "#080A0F", "#FFFFFF", "#FF7188", "#FBBF24", "#34D399");
    private static readonly DesktopTheme Nord = new(
        "#1B2230", "#242E40", "#314058", "#374760", "#ECEFF4", "#B3BFD3",
        "#7DD3FC", "#05080F", "#BAE6FD", "#FF8296", "#FCD34D", "#5EE1BD");

    // Startup and the update worker may not have a web page or even a WPF Application.
    private static DesktopTheme Initial()
    {
        try
        {
            if (Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                "AppsUseLightTheme", 1) is 0) return Dark;
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or System.Security.SecurityException
            or System.IO.IOException) { }
        return Light;
    }

    private static DesktopTheme active = Initial();
    public static void Select(string name) => active = name switch
    {
        "black" => Black, "dark" => Dark, "nord" => Nord, _ => Light
    };

    public static DesktopTheme Current
    {
        get
        {
            if (!SystemParameters.HighContrast) return active;
            static string Hex(Color c) => $"#{c.R:X2}{c.G:X2}{c.B:X2}";
            string surface = Hex(SystemColors.WindowColor), text = Hex(SystemColors.WindowTextColor);
            string highlight = Hex(SystemColors.HighlightColor);
            return new(surface, surface, surface, text, text, text, highlight,
                Hex(SystemColors.HighlightTextColor), highlight, text, text, text);
        }
    }

    internal static SolidColorBrush Brush(string hex, double opacity = 1)
    {
        var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex)) { Opacity = opacity };
        brush.Freeze();
        return brush;
    }

    internal void Install(ResourceDictionary resources)
    {
        resources["Surface"] = Brush(Surface);
        resources["Well"] = Brush(Well);
        resources["Hover"] = Brush(Hover);
        resources["Line"] = Brush(Line);
        resources["Ink"] = Brush(Ink);
        resources["Secondary"] = Brush(Secondary);
        resources["Accent"] = Brush(Accent);
        resources["OnAccent"] = Brush(OnAccent);
        resources["AccentHover"] = Brush(AccentHover);
        resources["Danger"] = Brush(Danger);
        resources["OnDanger"] = Brush(Surface);
    }
}
