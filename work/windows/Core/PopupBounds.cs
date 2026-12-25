namespace Klync.Core;

public readonly record struct PopupBounds(int Left, int Top, int Width, int Height)
{
    // Use screen pixels throughout. WPF logical units depend on which display owns the HWND.
    public static PopupBounds Fit(int x, int y, int left, int top, int workWidth, int workHeight, double scale)
    {
        int gap = (int)Math.Round(6 * scale);
        int w = Math.Clamp((int)Math.Round(360 * scale), 1, workWidth);
        int h = Math.Clamp((int)Math.Round(520 * scale), 1, workHeight);
        int px = Math.Clamp(x - w / 2, left, left + workWidth - w);
        int py = Math.Clamp(y - top >= workHeight / 2 ? y - h - gap : y + gap, top, top + workHeight - h);
        return new(px, py, w, h);
    }

    // Prefer the side with more room. On portrait displays also try above/below.
    public PopupBounds Beside(PopupBounds area, double scale)
    {
        var size = Fit(Left, Top, area.Left, area.Top, area.Width, area.Height, scale);
        int gap = (int)Math.Round(6 * scale);
        int left = Left - area.Left, top = Top - area.Top;
        int right = area.Width - left - Width, bottom = area.Height - top - Height;
        int x = Left + (Width - size.Width) / 2, y = Top + (Height - size.Height) / 2;
        if (Math.Max(left, right) >= size.Width + gap)
            x = right >= left ? Left + Width + gap : Left - gap - size.Width;
        else if (Math.Max(top, bottom) >= size.Height + gap)
            y = bottom >= top ? Top + Height + gap : Top - gap - size.Height;
        else if (area.Width > size.Width)
            x = right >= left ? Left + Width + gap : Left - gap - size.Width;
        return size with
        {
            Left = Math.Clamp(x, area.Left, area.Left + area.Width - size.Width),
            Top = Math.Clamp(y, area.Top, area.Top + area.Height - size.Height)
        };
    }
}
