using System.Security.Cryptography;
using System.Text.Json;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>
/// Mã hóa và giải mã nội dung email đã dựng bằng AES-256-GCM (ADR-0008).
/// Định dạng: [phiên bản 1 byte (0x01)] [nonce 12 byte] [bản mã] [tag 16 byte].
/// Dữ liệu liên kết (AAD) = [phiên bản 1 byte] + outboxId.ToByteArray() (17 byte).
/// </summary>
public sealed class EmailContentSealer
{
    public const byte CurrentVersion = 0x01;
    public const int NonceSize = 12;
    public const int TagSize = 16;
    public const int HeaderSize = 1 + NonceSize;
    public const int MinSealedLength = HeaderSize + TagSize;
    public const int AadSize = 1 + 16;

    private readonly byte[] _key;

    public EmailContentSealer(byte[] key)
    {
        ArgumentNullException.ThrowIfNull(key);
        if (key.Length != EmailOptions.ContentKeyLength)
        {
            throw new ArgumentException($"Khóa mã hóa nội dung email phải đúng {EmailOptions.ContentKeyLength} byte.", nameof(key));
        }

        _key = [.. key];
    }

    public byte[] Seal(Guid outboxId, EmailContent content)
    {
        ArgumentNullException.ThrowIfNull(content);
        var plaintext = JsonSerializer.SerializeToUtf8Bytes(content);
        Span<byte> aad = stackalloc byte[AadSize];
        WriteAad(aad, CurrentVersion, outboxId);
        try
        {
            var sealedBytes = new byte[HeaderSize + plaintext.Length + TagSize];
            sealedBytes[0] = CurrentVersion;
            var nonce = sealedBytes.AsSpan(1, NonceSize);
            RandomNumberGenerator.Fill(nonce);
            var ciphertext = sealedBytes.AsSpan(HeaderSize, plaintext.Length);
            var tag = sealedBytes.AsSpan(HeaderSize + plaintext.Length, TagSize);

            using var aes = new AesGcm(_key, TagSize);
            aes.Encrypt(nonce, plaintext, ciphertext, tag, aad);
            return sealedBytes;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }

    /// <summary>Trả về null khi sai độ dài, phiên bản lạ, lỗi xác thực AES-GCM hoặc JSON hỏng; không ném ngoại lệ.</summary>
    public EmailContent? Unseal(Guid outboxId, byte[]? sealedContent)
    {
        if (sealedContent is null || sealedContent.Length < MinSealedLength || sealedContent[0] != CurrentVersion)
        {
            return null;
        }

        var nonce = sealedContent.AsSpan(1, NonceSize);
        var ciphertextLength = sealedContent.Length - MinSealedLength;
        var ciphertext = sealedContent.AsSpan(HeaderSize, ciphertextLength);
        var tag = sealedContent.AsSpan(HeaderSize + ciphertextLength, TagSize);
        var plaintext = new byte[ciphertextLength];
        Span<byte> aad = stackalloc byte[AadSize];
        WriteAad(aad, sealedContent[0], outboxId);
        try
        {
            using var aes = new AesGcm(_key, TagSize);
            aes.Decrypt(nonce, ciphertext, tag, plaintext, aad);
            var content = JsonSerializer.Deserialize<EmailContent>(plaintext);
            return content is { Subject: not null, Paragraphs: not null } ? content : null;
        }
        catch (CryptographicException)
        {
            return null;
        }
        catch (JsonException)
        {
            return null;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }

    private static void WriteAad(Span<byte> destination, byte version, Guid outboxId)
    {
        destination[0] = version;
        // Guid.TryWriteBytes ghi theo thứ tự byte riêng của .NET (3 nhóm đầu little-endian), khác chuỗi UUID;
        // công cụ ngoài .NET muốn giải mã content_sealed phải ghép AAD theo đúng thứ tự này.
        if (!outboxId.TryWriteBytes(destination[1..]))
        {
            throw new InvalidOperationException("Không ghi được outboxId vào AAD.");
        }
    }
}
