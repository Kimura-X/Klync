using System.Diagnostics;

namespace Klync.Core;

public static class UpdateHandoff
{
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
