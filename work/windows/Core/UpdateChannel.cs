using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Klync.Core;

public sealed record UpdateEnvelope(string Payload, string Signature);
public sealed record WindowsRelease(string Target, string Version, long Bytes, string Sha256, string Notes)
{
    // Older builds reject unknown JSON fields. Keep the migration instructions inside signed
    // plain text, with a stable heading and boundary that newer clients can omit for display.
    private const string LegacyHeading = "仅 Windows 1.0.0、1.0.1 或 1.1.0 用户需要手动安装一次\n";
    private const string Changes = "\n\n本次更新\n";
    private static readonly System.Version FixedUpdater = new(1, 1, 1);

    public WindowsRelease WithLegacyNotice()
    {
        if (System.Version.Parse(Version) < FixedUpdater) return this;
        string notice = LegacyHeading +
            "使用上述旧版时，请勿点击「立即更新」。可先导出加密备份，再保存工作区并完全退出 Klync。\n" +
            $"下载 {Version} 安装包，用原 Windows 账户直接安装，无需卸载旧版。\n{UpdateChannel.PackageUrl(this)}\n" +
            "已升级到 1.1.1 或更高版本的用户可直接在应用内更新。";
        // Reusing an earlier feed must not carry over its version-specific download link.
        return this with { Notes = notice + Changes + NotesFor(FixedUpdater) };
    }

    public string NotesFor(System.Version installed)
    {
        if (installed < FixedUpdater || !(Notes.StartsWith(LegacyHeading, StringComparison.Ordinal) ||
            Notes.StartsWith("⚠️ Windows 旧版用户请注意\n", StringComparison.Ordinal))) return Notes;
        int boundary = Notes.IndexOf(Changes, StringComparison.Ordinal);
        return boundary < 0 ? Notes : Notes[(boundary + Changes.Length)..];
    }
}

// The renderer can request a check. It never chooses a repository, trust key, version, path or executable.
public sealed class UpdateChannel(string publicKey, Version installed)
{
    public const string Target = "Klync-win-x64-stable";
    public const string Package = "Klync-Windows-x64.msi";
    public const string Manifest = "windows-update.json";
    public const string Releases = "https://github.com/Kimura-X/Klync/releases/";
    public static readonly Uri ManifestUrl = new(Releases + "download/windows-stable/" + Manifest);
    private const string PackagePrefix = Releases + "download/windows-v";
    public const long Maximum = 512L * 1024 * 1024;
    private static readonly JsonSerializerOptions Strict = new()
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow, AllowDuplicateProperties = false
    };
    private static readonly HttpClient Client = new(new HttpClientHandler { UseCookies = false, AllowAutoRedirect = false });
    public static bool ValidVersion(string version) =>
        version != null && Regex.IsMatch(version, @"\A[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,5}\z") &&
        Version.TryParse(version, out var parsed) && parsed.ToString() == version &&
        parsed.Major <= 255 && parsed.Minor <= 255 && parsed.Build <= 65535;

    public string Available { get; private set; } = "";
    public void Dismiss() => Available = "";

    // One channel per host. No previous check may supply a badge if this read,
    // cancellation or signature validation fails. Keep the verified bytes for staging.
    public async Task<(WindowsRelease? Release, byte[] Data)> RefreshAsync(
        Func<CancellationToken, Task<byte[]>> load, CancellationToken token)
    {
        Dismiss();
        var data = await load(token);
        token.ThrowIfCancellationRequested();
        var release = Read(data);
        Available = release?.Version ?? "";
        return (release, data);
    }

    public WindowsRelease? Read(byte[] bytes)
    {
        if (bytes.Length is 0 or > 65536) throw new InvalidDataException();
        var envelope = JsonSerializer.Deserialize<UpdateEnvelope>(bytes, Strict) ?? throw new InvalidDataException();
        if (string.IsNullOrWhiteSpace(envelope.Payload) || string.IsNullOrWhiteSpace(envelope.Signature))
            throw new InvalidDataException();
        using var verifier = ECDsa.Create();
        var key = Convert.FromBase64String(publicKey);
        verifier.ImportSubjectPublicKeyInfo(key, out int count);
        var data = Convert.FromBase64String(envelope.Payload);
        if (count != key.Length || verifier.KeySize != 256 ||
            !verifier.VerifyData(data, Convert.FromBase64String(envelope.Signature), HashAlgorithmName.SHA256,
                DSASignatureFormat.Rfc3279DerSequence)) throw new CryptographicException();
        var release = JsonSerializer.Deserialize<WindowsRelease>(data, Strict) ?? throw new InvalidDataException();
        if (release.Target != Target || !ValidVersion(release.Version) ||
            release.Bytes is <= 0 or > Maximum || release.Notes is null or { Length: > 6000 } ||
            release.Sha256 == null || !Regex.IsMatch(release.Sha256, @"\A[0-9A-F]{64}\z"))
            throw new InvalidDataException();
        return Version.Parse(release.Version) > installed ? release : null;
    }

    public static Uri PackageUrl(WindowsRelease release)
    {
        if (release.Target != Target || !ValidVersion(release.Version) || release.Bytes is <= 0 or > Maximum)
            throw new InvalidDataException();
        return new Uri(PackagePrefix + release.Version + "/" + Package);
    }

    public static bool SafeAsset(Uri url)
    {
        if (!url.IsAbsoluteUri || url.Scheme != Uri.UriSchemeHttps || !url.IsDefaultPort ||
            url.UserInfo != "" || url.Fragment != "") return false;
        // The GitHub asset CDN needs its temporary signed query string.
        if (url.Host is "release-assets.githubusercontent.com" or "objects.githubusercontent.com") return true;
        if (url == ManifestUrl) return true;
        string path = url.AbsoluteUri;
        string suffix = "/" + Package;
        return path.StartsWith(PackagePrefix, StringComparison.Ordinal) &&
            path.EndsWith(suffix, StringComparison.Ordinal) && path.Length > PackagePrefix.Length + suffix.Length &&
            ValidVersion(path[PackagePrefix.Length..^suffix.Length]);
    }

    private static async Task FetchAsync(Uri source, Stream output, long limit, CancellationToken token)
    {
        var url = source;
        for (int redirects = 0; redirects <= 4 && SafeAsset(url); redirects++)
        {
            // Never switch channels, release versions or file types on a GitHub redirect.
            if (url.Host == "github.com" && url != source) throw new InvalidDataException();
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.UserAgent.ParseAdd("Klync-Updates/1");
            using var response = await Client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token).ConfigureAwait(false);
            if ((int)response.StatusCode is 301 or 302 or 303 or 307 or 308 && response.Headers.Location is { } to)
            {
                url = new Uri(url, to);
                continue;
            }
            if (response.StatusCode != HttpStatusCode.OK || response.Content.Headers.ContentLength > limit)
                throw new HttpRequestException();
            await using var input = await response.Content.ReadAsStreamAsync(token).ConfigureAwait(false);
            var buffer = new byte[65536];
            int size;
            while ((size = await input.ReadAsync(buffer, token).ConfigureAwait(false)) > 0)
            {
                limit -= size;
                if (limit < 0) throw new InvalidDataException();
                await output.WriteAsync(buffer.AsMemory(0, size), token).ConfigureAwait(false);
            }
            return;
        }
        throw new InvalidDataException();
    }

    public static async Task<byte[]> CheckAsync(CancellationToken token)
    {
        using var data = new MemoryStream();
        await FetchAsync(ManifestUrl, data, 65536, token).ConfigureAwait(false);
        return data.ToArray();
    }
    public static async Task DownloadAsync(WindowsRelease release, Stream output, CancellationToken token)
    {
        await FetchAsync(PackageUrl(release), output, release.Bytes, token).ConfigureAwait(false);
        await VerifyAsync(release, output, token).ConfigureAwait(false);
    }
    public static async Task VerifyAsync(WindowsRelease release, Stream stream, CancellationToken token)
    {
        if (stream.Length != release.Bytes) throw new InvalidDataException();
        stream.Position = 0;
        var hash = await SHA256.HashDataAsync(stream, token).ConfigureAwait(false);
        if (!CryptographicOperations.FixedTimeEquals(hash, Convert.FromHexString(release.Sha256)))
            throw new CryptographicException();
    }
}
