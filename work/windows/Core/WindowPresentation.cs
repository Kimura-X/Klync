namespace Klync.Core;

/// Remember the last windowed size separately from borderless fullscreen.
/// A minimize or hide never changes the size to restore on activation.
public sealed class WindowPresentation
{
    private bool windowedMaximized;
    public bool Fullscreen { get; private set; }
    public bool MaximizedOnShow => Fullscreen || windowedMaximized;

    public void ObserveSize(bool maximized)
    {
        if (!Fullscreen) windowedMaximized = maximized;
    }

    public bool ToggleFullscreen()
    {
        Fullscreen = !Fullscreen;
        return MaximizedOnShow;
    }
}
