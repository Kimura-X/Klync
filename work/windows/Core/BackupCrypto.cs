using System.Security.Cryptography;

namespace Klync.Core;

/// Same private binary pipe as BackupCrypto.swift. Key derivation stays in local_backup.py.
/// No paths, raw data, or secrets in argv, environment, diagnostics, or WebView messages.
public static class BackupCrypto
{
    private const int MaxArchive = 128 * 1024 * 1024;
    private const int Key = 32, Header = 24, Nonce = 12, Tag = 16, Prefix = Key + Header;

    public static int Run(string operation)
    {
        if (operation is not ("open" or "seal") || !Console.IsInputRedirected || !Console.IsOutputRedirected)
            return 2;

        using var data = new MemoryStream();
        byte[] block = new byte[65536];
        byte[]? result = null;
        try
        {
            using var input = Console.OpenStandardInput();
            int count;
            int overhead = operation == "open" ? 0 : Nonce + Tag;
            while ((count = input.Read(block)) != 0)
            {
                if (data.Length + count > MaxArchive + Key - overhead) return 2;
                data.Write(block, 0, count);
            }
            var raw = data.GetBuffer().AsSpan(0, (int)data.Length);
            if (raw.Length <= Prefix || !raw.Slice(Key, 8).SequenceEqual("KLYNCB1\n"u8)) return 2;
            var header = raw.Slice(Key, Header);
            var body = raw[Prefix..];
            using var cipher = new AesGcm(raw[..Key], Tag);
            if (operation == "open")
            {
                if (body.Length <= Nonce + Tag) return 2;
                result = new byte[body.Length - Nonce - Tag];
                cipher.Decrypt(body[..Nonce], body[Nonce..^Tag], body[^Tag..], result, header);
            }
            else
            {
                result = new byte[Nonce + body.Length + Tag];
                var box = result.AsSpan();
                RandomNumberGenerator.Fill(box[..Nonce]);
                cipher.Encrypt(box[..Nonce], body, box[Nonce..^Tag], box[^Tag..], header);
            }
            using var output = Console.OpenStandardOutput();
            output.Write(result);
            output.Flush();
            return 0;
        }
        catch (Exception e) when (e is IOException or CryptographicException or ArgumentException)
        {
            return 1;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(block);
            CryptographicOperations.ZeroMemory(data.GetBuffer());
            if (result != null) CryptographicOperations.ZeroMemory(result);
        }
    }
}
