using System.Security.Cryptography;
using System.Text.Json;
using Klync.Core;

// Offline fixture mode produces signed metadata only. Its private key is never exported.
// Stable mode accepts an explicitly supplied ECDSA P-256 PEM outside the repository.
bool preview = args is ["--preview", _];
if (!preview && args is not [_, _, _, _] && args is not [_])
    throw new ArgumentException("private-key.pem [1.2.3 Klync-Windows-x64.msi notes.txt] or --preview TestUpdates");
using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
if (!preview) key.ImportFromPem(File.ReadAllText(args[0]));
if (key.ExportParameters(false).Curve.Oid.Value != ECCurve.NamedCurves.nistP256.Oid.Value)
    throw new CryptographicException();
var publicKey = Convert.ToBase64String(key.ExportSubjectPublicKeyInfo());
if (args.Length == 1)
{
    Console.WriteLine(publicKey);
    return;
}
if (!preview && (!UpdateChannel.ValidVersion(args[1]) || Path.GetFileName(args[2]) != UpdateChannel.Package))
    throw new InvalidDataException();
using Stream file = preview ? new MemoryStream("Klync local test only"u8.ToArray()) : File.OpenRead(args[2]);
string directory = preview ? args[1] : Path.GetDirectoryName(Path.GetFullPath(args[2]))!;
string version = preview ? "0.1.1" : args[1];
string notes = preview ? "本机测试。此样本用于验证检查、跳过和稍后提醒。" : File.ReadAllText(args[3]).Trim().ReplaceLineEndings("\n");
var release = new WindowsRelease(UpdateChannel.Target, version, file.Length, Convert.ToHexString(SHA256.HashData(file)), notes);
if (!preview) release = release.WithLegacyNotice();
var data = JsonSerializer.SerializeToUtf8Bytes(release);
var signature = key.SignData(data, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence);
byte[] manifest = JsonSerializer.SerializeToUtf8Bytes(new UpdateEnvelope(Convert.ToBase64String(data),
    Convert.ToBase64String(signature)));
var channel = new UpdateChannel(publicKey, new Version(0, 0, 0));
var item = channel.Read(manifest) ?? throw new InvalidDataException();
await UpdateChannel.VerifyAsync(item, file, CancellationToken.None);
if (preview)
{
    if (Path.GetFileName(Path.TrimEndingDirectorySeparator(directory)) != "TestUpdates")
        throw new InvalidDataException();
    Directory.CreateDirectory(directory);
    File.WriteAllText(Path.Combine(directory, "public.txt"), publicKey);
}
File.WriteAllBytes(Path.Combine(directory, UpdateChannel.Manifest), manifest);
