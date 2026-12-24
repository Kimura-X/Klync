using System.Buffers;
using System.Text.Json;

namespace Klync.Core;

/// An imported workspace may contain fields unknown to the current JavaScript UI.
/// Pass wide integers as strings. Restore numeric type only at the original location
/// and only for the exact value supplied by the store. Other strings stay strings.
internal sealed class WorkspaceIntegers
{
    private readonly Dictionary<string, WorkspaceIntegers> fields = new();
    private readonly JsonValueKind kind;
    private readonly string? digits;
    private WorkspaceIntegers(JsonValueKind kind, string? digits = null) => (this.kind, this.digits) = (kind, digits);

    public static WorkspaceIntegers? Capture(JsonElement element)
    {
        // Keep a sparse tree: no original JsonDocument or workspace text survives the load.
        WorkspaceIntegers? branch = null;
        if (element.ValueKind == JsonValueKind.Number && Math.Abs(element.GetDouble()) >= 9007199254740992d)
        {
            string token = element.GetRawText();
            if (token.AsSpan().IndexOfAny('.', 'e', 'E') < 0) return new(element.ValueKind, token);
        }
        else if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var item in element.EnumerateObject())
                if (Capture(item.Value) is { } child)
                    (branch ??= new(element.ValueKind)).fields.Add(item.Name, child);
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            int index = 0;
            foreach (var item in element.EnumerateArray())
            {
                if (Capture(item) is { } child)
                    (branch ??= new(element.ValueKind)).fields.Add(index.ToString(), child);
                index++;
            }
        }
        return branch;
    }

    public ReadOnlyMemory<byte> Encode(JsonElement data, bool toPage)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using var writer = new Utf8JsonWriter(buffer);
        Write(writer, data, toPage);
        writer.Flush();
        if (buffer.WrittenCount > WorkspaceStore.MaxBytes) throw new InvalidDataException();
        return buffer.WrittenMemory;
    }

    private void Write(Utf8JsonWriter writer, JsonElement data, bool toPage)
    {
        void Child(string key, JsonElement item)
        {
            if (fields.TryGetValue(key, out var child)) child.Write(writer, item, toPage);
            else writer.WriteRawValue(item.GetRawText(), skipInputValidation: true);
        }

        if (kind == JsonValueKind.Object && data.ValueKind == kind)
        {
            writer.WriteStartObject();
            foreach (var prop in data.EnumerateObject())
            {
                writer.WritePropertyName(prop.Name);
                Child(prop.Name, prop.Value);
            }
            writer.WriteEndObject();
        }
        else if (kind == JsonValueKind.Array && data.ValueKind == kind)
        {
            writer.WriteStartArray();
            int index = 0;
            foreach (var item in data.EnumerateArray()) Child((index++).ToString(), item);
            writer.WriteEndArray();
        }
        else if (digits != null && toPage) writer.WriteStringValue(digits);
        else if (digits != null && data.ValueKind == JsonValueKind.String && data.GetString() == digits)
            writer.WriteRawValue(digits, skipInputValidation: true); // Captured from a validated JSON number.
        else writer.WriteRawValue(data.GetRawText(), skipInputValidation: true);
    }
}
