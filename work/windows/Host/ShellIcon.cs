using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using Klync.Core;

namespace Klync.Windows;

// The taskbar can use the application's Start shortcut instead of the HWND icon.
// Match the ID on the MSI shortcut. Never edit pins, the executable or another profile.
internal static class ShellIcon
{
    private const string AppId = "KimuraX.Klync.Desktop";
    private static string? installed;

    internal static void Initialize(DesktopProfile profile)
    {
        if (profile.IsTest || WindowsInstaller.LocalPackage is not { } version) return;
        string expected = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs", "Klync", version, "Klync.exe");
        if (!Same(expected, Environment.ProcessPath)) return;
        installed = expected;
        _ = SetCurrentProcessExplicitAppUserModelID(AppId);
    }

    internal static void Apply(string icon)
    {
        if (installed == null) return;
        string folder = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        if (folder.Length > 0) UpdateLink(Path.Combine(folder, "Klync.lnk"), installed, icon);
    }

    private static bool Same(string a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    internal static bool UpdateLink(string path, string executable, string icon)
    {
        const uint rawPath = 4;
        const int capacity = 32768;
        const int updateItem = 0x2000, pathUnicode = 0x0005, flushNoWait = 0x2000;
        IShellLink? link = null;
        try
        {
            if (!File.Exists(path) || !File.Exists(icon) ||
                (File.GetAttributes(path) & (FileAttributes.ReparsePoint | FileAttributes.ReadOnly)) != 0) return false;
            link = (IShellLink)new ShellLink();
            var file = (IPersistFile)link;
            file.Load(path, 0);
            var value = new StringBuilder(capacity);
            link.GetPath(value, capacity, IntPtr.Zero, rawPath);
            if (!Same(value.ToString(), executable)) return false;
            link.GetArguments(value.Clear(), capacity);
            if (value.Length != 0) return false;
            link.GetIconLocation(value.Clear(), capacity, out int index);
            string previous = value.ToString();
            if (Same(previous, icon) && index == 0) return true;
            // Respect third-party/custom artwork and modified shortcut targets.
            if (index != 0 || (previous.Length != 0 && !Same(previous, executable)
                && !Same(Path.GetFileName(previous), "Klync.ico")
                && !Same(Path.GetDirectoryName(previous) ?? "", Path.GetDirectoryName(icon)))) return false;
            link.SetIconLocation(icon, 0);
            file.Save(null, true);
            SHChangeNotify(updateItem, pathUnicode | flushNoWait, path, IntPtr.Zero);
            return true;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or COMException or ArgumentException)
        {
            // A missing or locked Start menu must not break the window and tray.
            return false;
        }
        finally { if (link != null) Marshal.ReleaseComObject(link); }
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string id);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern void SHChangeNotify(int change, int flags, string item, IntPtr extra);

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    private class ShellLink { }

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellLink
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder result, int length, IntPtr data, uint flags);
        void GetIDList();
        void SetIDList();
        void GetDescription();
        void SetDescription();
        void GetWorkingDirectory();
        void SetWorkingDirectory();
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder result, int length);
        void SetArguments();
        void GetHotkey();
        void SetHotkey();
        void GetShowCmd();
        void SetShowCmd();
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder result, int length, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
    }
}
