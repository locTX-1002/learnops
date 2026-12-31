using System.Text;
using System.Text.Json;

namespace LearnOps.Api.Modules.Ai;

/// <summary>Chuyển dòng SSE của dịch vụ AI tới trình duyệt, giữ lại sự kiện <c>usage</c> để trừ hạn mức (BR-12).</summary>
public sealed class AiChatRelay
{
    private AiTokenUsage? _usage;
    private int _answerLength;

    /// <summary>Nhà cung cấp hết hạn mức khi đang trả lời dở.</summary>
    public bool RateLimited { get; private set; }

    /// <summary>Số nhà cung cấp báo; bị ngắt trước khi có số thì ước lượng theo phần đã sinh. Chưa sinh chữ nào thì không trừ.</summary>
    public int TokensToCharge(int estimatedInput) =>
        _usage?.TotalTokens ?? (_answerLength == 0 ? 0 : estimatedInput + AiQuotaService.EstimateTokens(_answerLength));

    public async Task CopyAsync(Stream source, Stream target, CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(source, Encoding.UTF8, leaveOpen: true);
        var name = "";
        var data = "";
        while (await reader.ReadLineAsync(cancellationToken) is { } line)
        {
            if (line.StartsWith("event:", StringComparison.Ordinal))
            {
                name = line[6..].Trim();
            }
            else if (line.StartsWith("data:", StringComparison.Ordinal))
            {
                data = line[5..].Trim();
            }
            else if (line.Length == 0 && data.Length > 0)
            {
                if (Read(name, data))
                {
                    var prefix = name.Length == 0 ? "" : $"event: {name}\n";
                    await target.WriteAsync(Encoding.UTF8.GetBytes($"{prefix}data: {data}\n\n"), cancellationToken);
                    await target.FlushAsync(cancellationToken);
                }

                (name, data) = ("", "");
            }
        }
    }

    /// <summary>Trả false khi sự kiện chỉ dành cho API.</summary>
    private bool Read(string name, string data)
    {
        if (name == "usage")
        {
            try
            {
                _usage = JsonSerializer.Deserialize<AiTokenUsage>(data);
            }
            catch (JsonException)
            {
                // Số bị hỏng thì trừ theo ước lượng, không cắt ngang câu trả lời đang hiện.
            }

            return false;
        }

        if (name == "error")
        {
            RateLimited = data.Contains("ai_rate_limited", StringComparison.Ordinal);
        }
        else if (data != "[DONE]")
        {
            _answerLength += data.Length;
        }

        return true;
    }
}
