using Microsoft.Web.WebView2.Core;

namespace Klync.Windows;

internal static class LocalView
{
    public static void Configure(CoreWebView2 web, string host, string folder)
    {
        web.Settings.AreHostObjectsAllowed = false;
        web.Settings.AreDevToolsEnabled = false;
        web.Settings.IsWebMessageEnabled = true;
        web.Settings.AreDefaultContextMenusEnabled = false;
        web.Settings.AreDefaultScriptDialogsEnabled = false;
        web.Settings.AreBrowserAcceleratorKeysEnabled = false;
        web.Settings.IsStatusBarEnabled = false;
        web.Settings.IsZoomControlEnabled = false;
        web.Settings.IsGeneralAutofillEnabled = false;
        web.Settings.IsPasswordAutosaveEnabled = false;
        web.SetVirtualHostNameToFolderMapping(host, folder,
            CoreWebView2HostResourceAccessKind.Deny);
        web.DownloadStarting += (_, e) => e.Cancel = true;
        web.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
    }
}
