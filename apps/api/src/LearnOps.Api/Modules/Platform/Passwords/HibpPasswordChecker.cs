using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Passwords;

/// <summary>
/// Kiểm mật khẩu lộ qua Have I Been Pwned Pwned Passwords Range API (BR-03, k-anonymity).
/// Chỉ gửi 5 ký tự đầu của SHA-1 (viết hoa) kèm header Add-Padding: true.
/// Lỗi mạng, IO, quá 3 giây hoặc HTTP khác 200 trả Unavailable và ghi cảnh báo (fail open).
/// Không bao giờ ghi mật khẩu, hash đầy đủ hay tiền tố vào log (NFR-07).
/// </summary>
public sealed class HibpPasswordChecker(
    HttpClient httpClient,
    TimeProvider time,
    ILogger<HibpPasswordChecker> logger) : IPwnedPasswordChecker
{
    public const string RangeBaseUrl = "https://api.pwnedpasswords.com/range/";
    public static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(3);
    private const int PrefixLength = 5;

    public async Task<PwnedPasswordResult> CheckAsync(string password, CancellationToken cancellationToken = default)
    {
        // Giao thức k-anonymity của HIBP yêu cầu SHA-1; mật khẩu gốc không bao giờ rời khỏi máy chủ.
#pragma warning disable CA5350
        var hashHex = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(password)));
#pragma warning restore CA5350
        var prefix = hashHex[..PrefixLength];
        var suffix = hashHex[PrefixLength..];

        using var request = new HttpRequestMessage(HttpMethod.Get, $"{RangeBaseUrl}{prefix}");
        request.Headers.TryAddWithoutValidation("Add-Padding", "true");
        request.Headers.TryAddWithoutValidation("User-Agent", "LearnOps-API");

        using var delayCts = new CancellationTokenSource(RequestTimeout, time);
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, delayCts.Token);

        try
        {
            using var response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                logger.LogWarning("HIBP trả mã HTTP {StatusCode}, tạm cho qua", (int)response.StatusCode);
                return PwnedPasswordResult.Unavailable;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(timeoutCts.Token);
            using var reader = new StreamReader(stream, Encoding.UTF8);

            while (await reader.ReadLineAsync(timeoutCts.Token) is { } line)
            {
                if (IsMatchingPwnedLine(line.AsSpan(), suffix.AsSpan()))
                {
                    return PwnedPasswordResult.Pwned;
                }
            }

            return PwnedPasswordResult.NotPwned;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("HIBP quá thời gian chờ, tạm cho qua");
            return PwnedPasswordResult.Unavailable;
        }
        catch (HttpRequestException)
        {
            logger.LogWarning("HIBP lỗi mạng, tạm cho qua");
            return PwnedPasswordResult.Unavailable;
        }
        catch (IOException)
        {
            logger.LogWarning("HIBP lỗi đọc phản hồi, tạm cho qua");
            return PwnedPasswordResult.Unavailable;
        }
    }

    private static bool IsMatchingPwnedLine(ReadOnlySpan<char> line, ReadOnlySpan<char> expectedSuffix)
    {
        var colonIndex = line.IndexOf(':');
        if (colonIndex <= 0)
        {
            return false;
        }

        var candidateSuffix = line[..colonIndex].Trim();
        var countText = line[(colonIndex + 1)..].Trim();
        if (!long.TryParse(countText, NumberStyles.Integer, CultureInfo.InvariantCulture, out var count) || count <= 0)
        {
            return false;
        }

        return candidateSuffix.Equals(expectedSuffix, StringComparison.OrdinalIgnoreCase);
    }
}
