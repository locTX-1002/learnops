using System.Buffers.Text;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace LearnOps.Api.Common;

public readonly record struct UpdatedAtCursor(DateTimeOffset UpdatedAt, Guid Id);

/// <summary>Con trỏ phân trang Base64url theo cặp (updated_at, id), giữ tới micro giây.</summary>
public static class UpdatedAtCursorCodec
{
    public const int MaxCursorLength = 256;

    private const string CursorTimeFormat = "yyyy-MM-dd'T'HH:mm:ss.ffffff'Z'";
    private static readonly DateTimeOffset MinCursorTime = new(1970, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset MaxCursorTime = new DateTimeOffset(2999, 12, 31, 23, 59, 59, TimeSpan.Zero).AddTicks(9_999_990);

    public static string Encode(DateTimeOffset updatedAt, Guid id)
    {
        var utc = updatedAt.ToUniversalTime();
        var payload = new CursorPayload(utc.ToString(CursorTimeFormat, CultureInfo.InvariantCulture), id.ToString("D"));
        var utf8 = JsonSerializer.SerializeToUtf8Bytes(payload);
        return Base64Url.EncodeToString(utf8);
    }

    public static bool TryDecode(string raw, out UpdatedAtCursor cursor)
    {
        cursor = default;
        if (string.IsNullOrEmpty(raw) || raw.Length > MaxCursorLength)
        {
            return false;
        }

        byte[] bytes;
        try
        {
            var decodedLength = Base64Url.GetMaxDecodedLength(raw.Length);
            bytes = new byte[decodedLength];
            if (!Base64Url.TryDecodeFromChars(raw, bytes, out var written))
            {
                return false;
            }

            bytes = bytes[..written];
        }
        catch (FormatException)
        {
            return false;
        }

        CursorPayload? payload;
        try
        {
            payload = JsonSerializer.Deserialize<CursorPayload>(bytes);
        }
        catch (JsonException)
        {
            return false;
        }

        if (payload is null || string.IsNullOrEmpty(payload.U) || string.IsNullOrEmpty(payload.I))
        {
            return false;
        }

        if (!DateTimeOffset.TryParseExact(
                payload.U,
                CursorTimeFormat,
                CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
                out var updatedAt))
        {
            return false;
        }

        if (updatedAt < MinCursorTime || updatedAt > MaxCursorTime)
        {
            return false;
        }

        if (!Guid.TryParseExact(payload.I, "D", out var id))
        {
            return false;
        }

        cursor = new UpdatedAtCursor(updatedAt, id);
        return true;
    }

    private sealed record CursorPayload(
        [property: JsonPropertyName("u")] string? U,
        [property: JsonPropertyName("i")] string? I);
}
