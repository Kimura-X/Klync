using System.Diagnostics;

namespace Klync.Core;

public static class UpdateHandoff
{
    // /passive skips the MSI's authored dialogs. Keep the actual msiexec exit
    // code even when it doesn't identify a single cause (notably 1603).
    public static string InstallerFailure(int code)
    {
        string reason = code switch
        {
            1601 => "无法访问 Windows Installer 服务。请检查该服务是否可用。",
            1602 => "安装已取消。需要更新时请重新检查更新。",
            1618 => "其他安装任务正在进行。请等它完成后再试，无需重复打开安装包。",
            1619 or 1620 => "无法打开或识别安装包。请重新下载后再试。",
            1625 => "系统策略阻止了安装。请联系设备管理员。",
            1632 => "临时目录已满或无法写入。请检查可用磁盘空间和目录权限。",
            1633 => "此安装包不支持当前平台。请确认系统为 Windows 11 x64。",
            1638 => "已安装其他版本的 Klync。请先核对已安装的版本。",
            _ => "请在事件查看器的「Windows 日志 → 应用程序」中查看本次 Klync 的 MsiInstaller 记录。"
        };
        return $"{reason}\n\nWindows Installer 返回码 {code}";
    }

    public static bool WaitForApply(Process parent, TextReader input, TextWriter output)
    {
        // GetProcessById doesn't retain a Windows handle. Acquire it before the host
        // can exit so ExitCode stays available after WaitForExit. The caller owns parent.
        _ = parent.SafeHandle;
        output.WriteLine("ready");
        output.Flush();
        return input.ReadLine() == "apply" && parent.WaitForExit(90_000) && parent.ExitCode == 0;
    }
}
