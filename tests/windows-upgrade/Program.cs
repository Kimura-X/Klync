using System;
using System.IO;
using System.Threading;
using Klync.Core;
using Klync.Windows;

if (Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted")
    throw new InvalidOperationException("Use a disposable hosted runner.");
var installed = WindowsInstaller.Current;
if (installed != args[0] || WindowsInstaller.Key.Length == 0)
    throw new InvalidDataException("Unexpected installed version or missing channel key.");
using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(5));
var channel = new UpdateChannel(WindowsInstaller.Key, Version.Parse(installed));
var (release, data) = await channel.RefreshAsync(UpdateChannel.CheckAsync, timeout.Token);
if (installed == args[1])
{
    if (release != null || channel.Available != "") throw new InvalidDataException("Duplicate update.");
    Console.WriteLine($"PASS {installed} verifies the public feed without offering another update");
    return;
}
if (release == null || channel.Available != args[1] || release.Version != args[1] ||
    !release.Sha256.Equals(args[2], StringComparison.OrdinalIgnoreCase))
    throw new InvalidDataException("Unexpected version or MSI digest.");
var folder = await WindowsInstaller.Stage(release, data, timeout.Token);
if (!File.Exists(Path.Combine(folder, "Klync.exe")) || !Directory.Exists(Path.Combine(folder, "dotnet")))
    throw new InvalidDataException("Update worker incomplete.");
var restart = UpdateLayout.RestartExecutable(args[3], installed, release.Version);
File.WriteAllLines("stage.txt", [Path.Combine(folder, UpdateChannel.Package), restart]);
Console.WriteLine($"PASS {installed} signed feed, download, verification and staging for {release.Version}");
