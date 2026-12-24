using System.Text;
using System.Text.Json;

namespace Klync.Core;

/// Bounded messages for a v1 workspace. One ordered reader or writer per trusted page.
/// An abandoned upload never opens the destination, and reloads discard all partial state.
internal sealed class WorkspacePackets(WorkspaceStore store)
{
    private const int Limit = 512 * 1024; // UTF-16 code units; also enforced in bridge.js.
    private int token, offset, size;
    private long generation;
    private string? document;
    private MemoryStream? upload;
    private WorkspaceIntegers? integers;

    public void NewPage()
    {
        Reset();
        integers = null;
    }

    public Task SaveAsync(JsonElement workspace)
    {
        Reset();
        return integers == null ? store.SaveAsync(workspace)
            : store.SaveUtf8Async(integers.Encode(workspace, toPage: false));
    }

    public void Reset()
    {
        document = null;
        upload?.Dispose();
        upload = null;
        token = offset = size = 0;
        generation++;
    }

    public async Task<object> ReadAsync(JsonElement body)
    {
        Reset();
        int fresh = body.GetProperty("token").GetInt32();
        if (fresh <= 0) throw new InvalidDataException();
        long reading = generation;
        var workspace = await store.LoadAsync();
        if (reading != generation) throw new InvalidDataException();
        token = fresh;
        integers = WorkspaceIntegers.Capture(workspace);
        document = integers == null ? workspace.GetRawText()
            : Encoding.UTF8.GetString(integers.Encode(workspace, toPage: true).Span);
        return Next();
    }

    public object Continue(JsonElement body)
    {
        if (document == null || body.GetProperty("token").GetInt32() != token ||
            body.GetProperty("offset").GetInt32() != offset)
        {
            Reset();
            throw new InvalidDataException();
        }
        return Next();
    }

    private object Next()
    {
        string raw = document!;
        int start = offset;
        offset = Math.Min(raw.Length, start + Limit);
        if (offset < raw.Length && char.IsHighSurrogate(raw[offset - 1])) offset--;
        var result = new { token, offset = start, text = raw[start..offset], last = offset == raw.Length };
        if (result.last) Reset();
        return result;
    }

    public async Task<bool> WriteAsync(JsonElement body)
    {
        try
        {
            int incoming = body.GetProperty("token").GetInt32();
            int start = body.GetProperty("offset").GetInt32();
            string text = body.GetProperty("text").GetString() ?? "";
            bool last = body.GetProperty("last").GetBoolean();
            int total = body.GetProperty("total").GetInt32();
            if (incoming <= 0 || text.Length is 0 or > Limit || body.EnumerateObject().Count() != 6 ||
                total is <= 0 or > WorkspaceStore.MaxBytes || start < 0 || start > total - text.Length ||
                last != (start + text.Length == total) || (start == 0 && token == incoming))
                throw new InvalidDataException();
            if (start == 0)
            {
                Reset();
                token = incoming;
                size = total;
                upload = new MemoryStream();
            }
            if (upload == null || incoming != token || start != offset || size != total) throw new InvalidDataException();
            var bytes = Encoding.UTF8.GetBytes(text);
            if (upload.Length + bytes.Length > WorkspaceStore.MaxBytes) throw new InvalidDataException();
            upload.Write(bytes);
            offset += text.Length;
            if (!last) return true;
            var complete = upload.GetBuffer().AsMemory(0, (int)upload.Length);
            Reset();
            if (integers == null) await store.SaveUtf8Async(complete);
            else
            {
                using var parsed = JsonDocument.Parse(complete, new JsonDocumentOptions { AllowDuplicateProperties = false });
                await SaveAsync(parsed.RootElement);
            }
            return true;
        }
        catch
        {
            Reset();
            throw;
        }
    }
}
