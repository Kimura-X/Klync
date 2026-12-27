using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;
using Klync.Core;
using Klync.Windows;
using Drawing = System.Drawing;
using Forms = System.Windows.Forms;

internal static partial class Program
{
    // Read only the icon handles of the window created by this test, before Explorer caching.
    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    private static extern nint WindowIcon(nint window, int message, nint size, nint parameter);

    private static string Fingerprint(Drawing.Bitmap pixels)
    {
        using var encoded = new MemoryStream();
        pixels.Save(encoded, Drawing.Imaging.ImageFormat.Png);
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(encoded.ToArray()));
    }

    private static string Fingerprint(nint handle)
    {
        if (handle == 0) return "";
        using var borrowed = Drawing.Icon.FromHandle(handle);
        using var pixels = borrowed.ToBitmap();
        return Fingerprint(pixels);
    }

    private static void Shortcuts(string temporary, string icons)
    {
        // Only synthetic, non-launched links in the temporary profile.
        var path = Path.Combine(temporary, "Klync.lnk");
        var exe = Path.Combine(temporary, "Klync.exe");
        File.WriteAllText(exe, "fixture");
        var green = Path.Combine(icons, "light-green.ico");
        var red = Path.Combine(icons, "dark-red.ico");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
        void Make(string arguments, string image)
        {
            dynamic link = shell.CreateShortcut(path);
            link.TargetPath = exe;
            link.WorkingDirectory = temporary;
            link.Arguments = arguments;
            link.IconLocation = image + ",0";
            link.Save();
            Marshal.ReleaseComObject(link);
        }
        try
        {
            Make("", exe);
            Check(ShellIcon.UpdateLink(path, exe, green), "sync Start shortcut");
            var first = File.ReadAllBytes(path);
            Check(ShellIcon.UpdateLink(path, exe, green) && File.ReadAllBytes(path).SequenceEqual(first), "reapplying unchanged icon is a no-op");
            Check(ShellIcon.UpdateLink(path, exe, red), "change Start icon again");
            dynamic link = shell.CreateShortcut(path);
            Check(link.TargetPath == exe && link.WorkingDirectory == temporary && link.Arguments == ""
                && ((string)link.IconLocation).Split(',')[0] == red, "only Start artwork changed");
            Marshal.ReleaseComObject(link);
            Check(!ShellIcon.UpdateLink(path, exe + ".other", green), "another target left alone");
            Make("--test-profile test", red);
            Check(!ShellIcon.UpdateLink(path, exe, green), "test shortcut left alone");
            var custom = Path.Combine(temporary, "custom.ico");
            File.Copy(green, custom);
            Make("", custom);
            Check(!ShellIcon.UpdateLink(path, exe, red), "preserve custom shortcut artwork");
            Check(!ShellIcon.UpdateLink(path + ".absent", exe, red), "do not create absent link");
        }
        finally { Marshal.ReleaseComObject(shell); }
    }

    private static void Icons(DesktopProfile profile)
    {
        const BindingFlags flags = BindingFlags.Instance | BindingFlags.NonPublic;
        const int getIcon = 0x007f;
        string root = Path.Combine(AppContext.BaseDirectory, "Resources");
        Shortcuts(profile.Root, Path.Combine(root, "icons"));
        var window = new MarketWindow(profile, "") { ShowInTaskbar = false, Opacity = 0 };
        var hwnd = new WindowInteropHelper(window).EnsureHandle();
        using var tray = new TrayController(null!, root, profile.Root, profile.Label, () => {}, () => {}, _ => {}, () => {});
        typeof(MarketWindow).GetField("tray", flags)!.SetValue(window, tray);
        var native = typeof(MarketWindow).GetMethod("Native", flags)!;
        var notify = (Forms.NotifyIcon)typeof(TrayController).GetField("icon", flags)!.GetValue(tray)!;
        var menu = notify.ContextMenuStrip!;
        menu.CreateControl();
        menu.PerformLayout();
        var signatures = new Dictionary<string, HashSet<string>>();
        void Record(string target, string value)
        {
            if (!signatures.TryGetValue(target, out var set)) signatures[target] = set = new();
            if (value.Length > 0) set.Add(value);
        }
        try
        {
            foreach (var mode in new[] { "dark", "dark-red", "light-green", "light", "light-red", "dark-green" })
            {
                native.Invoke(window, ["icon", JsonSerializer.SerializeToElement(new { action = "icon", mode })]);
                Record("title", Fingerprint(WindowIcon(hwnd, getIcon, 0, 0)));
                Record("large", Fingerprint(WindowIcon(hwnd, getIcon, 1, 0)));
                Record("tray", Fingerprint(notify.Icon!.Handle));
                using var surface = new Drawing.Bitmap(menu.Width, menu.Height);
                menu.DrawToBitmap(surface, menu.ClientRectangle);
                Record("menu", Fingerprint(surface));
                if (output != null) surface.Save(Path.Combine(output, "choice-" + mode + ".png"), Drawing.Imaging.ImageFormat.Png);
                var about = new KlyncDialog(window, "关于 Klync", "", SymbolKind.About);
                Check(about.Icon == window.Icon && about.Symbol.Child is System.Windows.Controls.Image, "about uses active icon " + mode);
                about.Close();
            }
            foreach (var pair in signatures)
                Check(pair.Value.Count == 6, $"{pair.Key} has {pair.Value.Count}/6 distinct images");
        }
        finally
        {
            typeof(MarketWindow).GetField("closed", flags)!.SetValue(window, true);
            window.Close();
        }
    }
}
