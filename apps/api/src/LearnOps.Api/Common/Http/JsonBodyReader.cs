using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

namespace LearnOps.Api.Common.Http;

public readonly record struct ReadJsonResult<T>(T? Value, bool TooLarge) where T : class;

/// <summary>Đọc JSON có trần byte bảo vệ RAM và bắt 413 từ Kestrel khi gửi luồng chunked.</summary>
public static class JsonBodyReader
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    // Cho phép body JSON lớn hơn trần nội dung UTF-8 để ký tự thoát (\uXXXX) vẫn gửi được.
    public static async Task<ReadJsonResult<T>> ReadWithLimitAsync<T>(
        HttpContext http, int maxBodyBytes, CancellationToken cancellationToken) where T : class
    {
        var bodySizeFeature = http.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (bodySizeFeature is { IsReadOnly: false })
        {
            bodySizeFeature.MaxRequestBodySize = maxBodyBytes;
        }

        if (http.Request.ContentLength is > 0 && http.Request.ContentLength > maxBodyBytes)
        {
            return new ReadJsonResult<T>(null, TooLarge: true);
        }

        using var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        var totalRead = 0;

        try
        {
            while (true)
            {
                var read = await http.Request.Body.ReadAsync(chunk, cancellationToken);
                if (read == 0)
                {
                    break;
                }

                totalRead += read;
                if (totalRead > maxBodyBytes)
                {
                    return new ReadJsonResult<T>(null, TooLarge: true);
                }

                buffer.Write(chunk, 0, read);
            }
        }
        catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            // Kestrel ném 413 khi luồng chunked vượt MaxRequestBodySize trước khi vòng đọc cộng đủ byte.
            return new ReadJsonResult<T>(null, TooLarge: true);
        }

        if (totalRead == 0)
        {
            return new ReadJsonResult<T>(null, TooLarge: false);
        }

        try
        {
            var value = JsonSerializer.Deserialize<T>(buffer.GetBuffer().AsSpan(0, totalRead), JsonOptions);
            return new ReadJsonResult<T>(value, TooLarge: false);
        }
        catch (JsonException)
        {
            return new ReadJsonResult<T>(null, TooLarge: false);
        }
    }
}
