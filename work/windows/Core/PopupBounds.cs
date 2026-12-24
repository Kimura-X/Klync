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
}
