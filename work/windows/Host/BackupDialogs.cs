using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Controls.Primitives;
using Klync.Core;
using Microsoft.Win32;

namespace Klync.Windows;

internal sealed class BackupDialogs(Window owner, DesktopProfile profile) : IBackupDialogs
{
    private string selected = "";

    public BackupInput? Choose(bool exporting, bool connections)
    {
        FileDialog file = exporting
            ? new SaveFileDialog
            {
                Title = "保存加密备份", FileName = $"Klync-{DateTime.Now:yyyyMMdd-HHmmss}.klyncbackup",
                OverwritePrompt = false, AddExtension = true
            }
            : new OpenFileDialog { Title = "选择 Klync 备份", CheckFileExists = true, Multiselect = false };
        file.DefaultExt = ".klyncbackup";
        file.Filter = "Klync 加密备份|*.klyncbackup";
        file.DereferenceLinks = false;
        file.AddToRecent = false;
        if (profile.IsTest)
        {
            file.InitialDirectory = profile.Root;
            file.Title = profile.Label + " · " + file.Title;
        }
        if (file.ShowDialog(owner) != true) return null;
        selected = Path.GetFileName(file.FileName);
        return new BackupInput(file.FileName, () => Prompt(exporting, connections))
        {
            ConfirmOverwrite = () => KlyncDialog.ConfirmOverwrite(owner, selected)
        };
    }

    private string? Prompt(bool exporting, bool connections)
    {
        var title = exporting ? "设置备份密码" : "输入备份密码";
        var hint = exporting ? "请记住密码，遗失后无法找回。" : "验证后可预览内容，确认前不会改动本机数据。";
        var dialog = new KlyncDialog(owner, title, hint, SymbolKind.Key);
        dialog.FileCard(selected, exporting
            ? (connections ? "含连接配置、API 密钥和钉钉凭据" : "不含连接配置和密钥")
            : null);

        var error = dialog.Copy("", top: 9);
        error.Foreground = DesktopTheme.Brush(DesktopTheme.Current.Danger);
        error.Visibility = Visibility.Collapsed;
        AutomationProperties.SetLiveSetting(error, AutomationLiveSetting.Assertive);
        PasswordBox Field(string name)
        {
            var menu = (ContextMenu)dialog.FindResource("PasswordMenu");
            DesktopTheme.Current.Install(menu.Resources);
            var input = new PasswordBox { MaxLength = 1025, ContextMenu = menu };
            foreach (MenuItem item in menu.Items) item.CommandTarget = input;
            AutomationProperties.SetName(input, name);
            input.PasswordChanged += (_, _) => error.Visibility = Visibility.Collapsed;
            var label = dialog.Copy(name, true);
            dialog.Body.Children.Add(new Label
            {
                Target = input, Content = label, Padding = new Thickness(0, 14, 0, 6),
                HorizontalContentAlignment = HorizontalAlignment.Left
            });
            dialog.Body.Children.Add(input);
            return input;
        }
        var password = Field("备份密码");
        var again = exporting ? Field("再次输入密码") : null;
        if (exporting) dialog.Body.Children.Add(dialog.Copy("至少 8 个字符，最多 1024 字节。", top: 8));
        dialog.Body.Children.Add(error);
        void Invalid(PasswordBox field, string message)
        {
            error.Text = message;
            error.Visibility = Visibility.Visible;
            field.Focus();
            field.SelectAll();
            AutomationProperties.SetHelpText(field, message);
            UIElementAutomationPeer.FromElement(error)?.RaiseAutomationEvent(AutomationEvents.LiveRegionChanged);
        }
        dialog.AddAction("取消", dialog.Close);
        dialog.AddAction(exporting ? "加密导出" : "验证并预览", () =>
        {
            if (!BackupService.ValidPassword(password.Password))
                Invalid(password, "密码至少 8 个字符，最多 1024 字节。");
            else if (again != null && password.Password != again.Password)
                Invalid(again, "两次输入的密码不一致，请重新输入。");
            else dialog.DialogResult = true;
        }, "primary", safeDefault: true);
        dialog.FocusFirst(password);
        try
        {
            return dialog.ShowDialog() == true ? password.Password : null;
        }
        finally { password.Clear(); again?.Clear(); }
    }

    public bool Confirm(JsonElement preview)
    {
        var dialog = new KlyncDialog(owner, "从备份恢复", "请核对备份内容，只恢复来自可信来源的文件。", SymbolKind.Restore, 536);
        dialog.FileCard(selected, $"备份时间  {preview.GetProperty("created")}");
        var counts = new UniformGrid { Columns = 3, Margin = new Thickness(-4, 8, -4, 0) };
        foreach (var (key, label) in new[] { ("watch", "自选"), ("positions", "持仓"), ("alerts", "提醒"),
            ("trades", "模拟成交"), ("scripts", "脚本"), ("reports", "研报") })
        {
            var cell = new StackPanel();
            var count = dialog.Copy(preview.GetProperty(key).ToString(), true, 2);
            count.FontSize = 19;
            count.LineHeight = 26;
            cell.Children.Add(dialog.Copy(label));
            cell.Children.Add(count);
            counts.Children.Add(new Border
            {
                Child = cell, CornerRadius = new CornerRadius(9), Margin = new Thickness(4),
                BorderBrush = DesktopTheme.Brush(DesktopTheme.Current.Line), BorderThickness = new Thickness(1),
                Padding = new Thickness(13, 7, 8, 7)
            });
        }
        dialog.Body.Children.Add(counts);
        string scope = preview.GetProperty("connections").GetBoolean()
            ? "数据源、AI 和钉钉连接配置及密钥也会被替换。" : "本机连接配置及密钥会保留。";
        dialog.Caution("将替换工作区、常规设置、脚本、模拟账本和研报。备份中没有的记录将被移除。" + scope);
        dialog.Body.Children.Add(dialog.Copy("恢复前会用本次密码自动备份本机数据。导入的策略需手动启用。", top: 13));
        dialog.AddConfirmation("替换本机数据");
        return dialog.ShowDialog() == true;
    }

    public void Restored(RestoreNotice notice)
    {
        var dialog = new KlyncDialog(owner, "恢复成功", "本机原有数据已自动备份。", SymbolKind.Success);
        dialog.FileCard(notice.RecoveryName);
        dialog.Body.Children.Add(dialog.Copy("如需撤销，请用本次导入密码恢复这个文件。\n关闭后工作台将重新加载。", top: 13));
        if (notice.CheckSettings) dialog.Caution("读取行情密钥失败，请检查数据源设置。");
        if (notice.CleanupPending) dialog.Caution("临时目录被占用，本机应用数据目录可能还留有未加密的临时文件，请妥善保管。");
        dialog.AddAction("打开备份文件夹", () => dialog.DialogResult = true);
        dialog.AddAction("完成", dialog.Close, "primary", safeDefault: true);
        if (dialog.ShowDialog() == true) ShowFolder();
    }

    public bool ShowFolder()
    {
        var folder = Path.Combine(profile.Root, "Backups");
        if (!Directory.Exists(folder)) return false;
        try
        {
            if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) return false;
            Process.Start(new ProcessStartInfo(folder) { UseShellExecute = true });
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or Win32Exception)
        {
            KlyncDialog.Notice(owner, "无法打开备份文件夹", "请检查文件夹是否存在，以及当前账户的访问权限。", SymbolKind.Caution);
            return false;
        }
    }
}
