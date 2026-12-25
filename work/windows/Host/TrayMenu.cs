using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Klync.Windows;

// Keep NotifyIcon's focus, dismissal and keyboard handling. Only presentation is custom.
internal sealed class TrayMenu : ContextMenuStrip
{
    private enum Row { Show, Ball, Settings, Updates, Exit }
    private readonly string profile;
    private readonly ToolStripMenuItem updates, ball;
    internal void BallVisible(bool enabled) => ball.Text = enabled ? "隐藏悬浮球" : "显示悬浮球";
    private readonly string version = WindowsInstaller.LocalPackage ?? WindowsInstaller.Current;
    private string? available;
    private Bitmap? logo;
    private int Px(int units) => (int)Math.Round(units * DeviceDpi / 96d);

    internal TrayMenu(string label, Action show, Action settings, Action check, Action toggleBall, Action quit)
    {
        AccessibleName = label;
        const string prefix = "Klync · ";
        profile = label.StartsWith(prefix, StringComparison.Ordinal) ? label[prefix.Length..] : "";
        ShowImageMargin = ShowCheckMargin = ShowItemToolTips = AutoSize = false;
        Renderer = new Painter(this);
        ToolStripMenuItem Add(Row row, string name, Action invoke)
        {
            var item = new ToolStripMenuItem(name, null, (_, _) => invoke())
            {
                Tag = row, AutoSize = false, Margin = Padding.Empty
            };
            Items.Add(item);
            return item;
        }
        // ToolStripDropDownMenu recalculates its own padding during layout.
        Items.Add(new ToolStripLabel { AutoSize = false, Margin = Padding.Empty, AccessibleName = label });
        Add(Row.Show, "显示工作台", show);
        ball = Add(Row.Ball, "显示悬浮球", toggleBall);
        Add(Row.Settings, "工作台设置…", settings);
        updates = Add(Row.Updates, "检查更新…", check);
        Items.Add(new ToolStripSeparator { AutoSize = false, Margin = Padding.Empty });
        Add(Row.Exit, "退出 Klync", quit);
        Fit();
    }

    internal void SetIcon(string path)
    {
        using var source = new Icon(path, 128, 128);
        var next = source.ToBitmap();
        logo?.Dispose();
        logo = next;
        Invalidate();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { logo?.Dispose(); logo = null; }
        base.Dispose(disposing);
    }

    internal void UpdateStatus(string? version, bool busy)
    {
        available = busy ? null : version;
        updates.Text = busy ? "正在检查更新…" : string.IsNullOrEmpty(version) ? "检查更新…" : "查看更新 · " + version;
        updates.Enabled = !busy;
        Invalidate();
    }

    private void Fit()
    {
        SuspendLayout();
        int width = Px(252), header = Px(profile.Length == 0 ? 62 : 72);
        int height = Px(9);
        foreach (ToolStripItem item in Items)
        {
            item.Size = new Size(width, item is ToolStripLabel ? header : Px(item is ToolStripSeparator ? 12 : 40));
            height += item.Height;
        }
        Size = new Size(width, height);
        using var mask = new GraphicsPath();
        mask.AddRoundedRectangle(ClientRectangle, new Size(Px(13), Px(13)));
        Region = new Region(mask);
        ResumeLayout(true);
    }

    protected override void OnOpening(CancelEventArgs e)
    {
        Fit();
        base.OnOpening(e);
    }

    protected override void OnDpiChangedAfterParent(EventArgs e)
    {
        base.OnDpiChangedAfterParent(e);
        Fit();
    }

    private sealed class Painter(TrayMenu menu) : ToolStripRenderer
    {
        private int Px(int units) => menu.Px(units);
        private static Color ColorOf(string hex) => ColorTranslator.FromHtml(hex);

        private void Caption(Graphics g, string? text, string color, Rectangle bounds,
            int size = 14, bool bold = false, bool center = false)
        {
            using var font = new Font(center || bold ? "Segoe UI" : "Microsoft YaHei UI",
                Px(size), bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
            using var brush = new SolidBrush(ColorOf(color));
            using var format = new StringFormat(StringFormat.GenericTypographic)
            {
                Alignment = center ? StringAlignment.Center : StringAlignment.Near,
                LineAlignment = StringAlignment.Center,
                Trimming = StringTrimming.EllipsisCharacter,
                FormatFlags = StringFormatFlags.NoWrap
            };
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            g.DrawString(text, font, brush, bounds, format);
        }

        private static void Fill(Graphics g, string hex, int opacity, Rectangle rect, int radius)
        {
            using var brush = new SolidBrush(Color.FromArgb(opacity, ColorOf(hex)));
            g.FillRoundedRectangle(brush, rect, new Size(radius, radius));
        }

        private void Badge(Graphics g, string text, int right, int center, int width, bool accent = false)
        {
            var t = DesktopTheme.Current;
            var rect = new Rectangle(right - Px(width), center - Px(10), Px(width), Px(20));
            bool high = SystemInformation.HighContrast;
            string ink = accent && !high ? t.Accent : t.Secondary;
            Fill(g, high ? t.Surface : ink, high ? 255 : accent ? 32 : 22, rect, Px(6));
            using var pen = new Pen(Color.FromArgb(high ? 255 : 42, ColorOf(ink)));
            g.DrawRoundedRectangle(pen, rect, new Size(Px(6), Px(6)));
            Caption(g, text, ink, rect, 12, center: true);
        }

        private void Rule(Graphics g, int y)
        {
            using var pen = new Pen(ColorOf(DesktopTheme.Current.Line));
            var state = g.Save();
            g.SmoothingMode = SmoothingMode.None;
            g.DrawLine(pen, Px(16), y, menu.Width - Px(16), y);
            g.Restore(state);
        }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            var t = DesktopTheme.Current;
            var g = e.Graphics;
            g.Clear(ColorOf(t.Surface));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int bottom = menu.Items[0].Bounds.Bottom - Px(6);
            int mid = bottom / 2;
            bool test = menu.profile.Length > 0;
            var header = new Rectangle(0, 0, menu.Width, bottom);
            using var wash = new LinearGradientBrush(header, ColorOf(t.Well), ColorOf(t.Surface), 10f);
            g.FillRectangle(wash, new Rectangle(0, 0, header.Width, header.Height - 1));
            if (menu.logo != null)
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(menu.logo, new Rectangle(Px(11), mid - Px(21), Px(42), Px(42)));
            }
            Caption(g, "Klync", t.Ink, new Rectangle(Px(60), mid - Px(test ? 23 : 13), Px(105), Px(25)), 17, true);
            if (test)
                Caption(g, menu.profile, t.Secondary, new Rectangle(Px(60), mid + Px(2), Px(178), Px(20)), 12);
            int width = menu.version.Length <= 8 ? 63 : 80;
            var version = new Rectangle(menu.Width - Px(width + 14), mid - Px(test ? 20 : 10), Px(width), Px(20));
            Caption(g, "v" + menu.version, t.Secondary, version, 12, center: true);
            Rule(g, bottom);
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            using var pen = new Pen(ColorOf(DesktopTheme.Current.Line));
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.DrawRoundedRectangle(pen, new Rectangle(0, 0, menu.Width - 1, menu.Height - 1), new Size(Px(13), Px(13)));
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e) => Rule(e.Graphics, e.Item.Height / 2);
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) { }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            var t = DesktopTheme.Current;
            var item = e.Item;
            if (item.Tag is not Row row) return;
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool selected = item.Enabled && item.Selected;
            bool contrast = selected && SystemInformation.HighContrast;
            bool exit = row == Row.Exit;
            int mid = item.Height / 2;
            if (selected)
            {
                var bounds = new Rectangle(Px(7), Px(1), item.Width - 2 * Px(7), item.Height - 2 * Px(1));
                var shade = contrast ? t.Accent : exit ? t.Danger : t.Hover;
                Fill(g, shade, exit && !contrast ? 32 : 255, bounds, Px(9));
            }

            string ink = contrast ? t.OnAccent : !item.Enabled ? t.Secondary : selected && exit ? t.Danger : t.Ink;
            string icon = contrast ? ink : exit ? t.Danger : selected ? t.Accent : t.Secondary;
            int right = item.Width - Px(18);
            if (row is Row.Settings or Row.Exit)
            {
                Badge(g, row == Row.Settings ? "," : "Q", right, mid, 20);
                Badge(g, "Ctrl", right - Px(24), mid, 33);
                right -= Px(65);
            }
            bool update = row == Row.Updates && !string.IsNullOrEmpty(menu.available);
            if (update)
            {
                Badge(g, "v" + menu.available, right, mid, 77, true);
                right -= Px(85);
            }
            Caption(g, update ? "查看更新" : item.Text, ink, new Rectangle(Px(50), 0, right - Px(50), item.Height));
            var state = g.Save();
            g.TranslateTransform(Px(19), (item.Height - Px(20)) / 2f);
            g.ScaleTransform(Px(20) / 20f, Px(20) / 20f);
            using var pen = new Pen(ColorOf(icon), 1.55f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
            switch (row)
            {
                case Row.Show:
                    g.DrawRoundedRectangle(pen, new Rectangle(2, 3, 16, 14), new Size(3, 3));
                    g.DrawLine(pen, 2, 7, 18, 7);
                    g.DrawLine(pen, 8, 7, 8, 17);
                    break;
                case Row.Ball:
                    g.DrawEllipse(pen, 2, 2, 16, 16);
                    g.DrawLines(pen, new Point[] { new(6, 12), new(9, 9), new(11, 11), new(14, 8) });
                    break;
                case Row.Settings:
                    g.DrawLine(pen, 2, 6, 5, 6);
                    g.DrawEllipse(pen, 5, 3.5f, 5, 5);
                    g.DrawLine(pen, 10, 6, 18, 6);
                    g.DrawLine(pen, 2, 14, 10, 14);
                    g.DrawEllipse(pen, 10, 11.5f, 5, 5);
                    g.DrawLine(pen, 15, 14, 18, 14);
                    break;
                case Row.Updates:
                    g.DrawArc(pen, 2, 3, 16, 14, 191, 147);
                    g.DrawArc(pen, 2, 3, 16, 14, 11, 147);
                    g.DrawLines(pen, new Point[] { new(18, 3), new(18, 8), new(13, 8) });
                    g.DrawLines(pen, new Point[] { new(2, 17), new(2, 12), new(7, 12) });
                    break;
                case Row.Exit:
                    g.DrawLines(pen, new Point[] { new(9, 3), new(4, 3), new(3, 4), new(3, 16), new(4, 17), new(9, 17) });
                    g.DrawLine(pen, 8, 10, 18, 10);
                    g.DrawLines(pen, new Point[] { new(14, 6), new(18, 10), new(14, 14) });
                    break;
            }
            g.Restore(state);
        }
    }
}
