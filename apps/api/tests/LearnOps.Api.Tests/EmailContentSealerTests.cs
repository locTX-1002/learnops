using System.Security.Cryptography;
using System.Text;
using LearnOps.Api.Modules.Platform;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;
using LearnOps.Api.Modules.Platform.Turnstile;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// ADR-0008: mã hóa nội dung email AES-256-GCM và kiểm cấu hình EMAIL_CONTENT_KEY.
public sealed class EmailContentSealerTests
{
    private static readonly EmailContent SampleContent = new(
        "Xác minh email LearnOps",
        ["Mã của bạn: 482913", "Có hiệu lực trong 15 phút."],
        "https://learnops.test/signup/set-password?token=sg_abc123",
        "Đặt mật khẩu",
        ["Nếu không phải bạn, hãy bỏ qua email này."]);

    private static byte[] NewKey() => RandomNumberGenerator.GetBytes(EmailOptions.ContentKeyLength);

    [Fact]
    public void Seal_va_Unseal_dung_noi_dung_va_2_lan_seal_ra_ban_ma_khac_nhau()
    {
        var sealer = new EmailContentSealer(NewKey());
        var outboxId = Guid.CreateVersion7();

        var sealed1 = sealer.Seal(outboxId, SampleContent);
        var sealed2 = sealer.Seal(outboxId, SampleContent);

        Assert.Equal(EmailContentSealer.CurrentVersion, sealed1[0]);
        Assert.True(sealed1.Length >= EmailContentSealer.MinSealedLength);
        Assert.False(sealed1.SequenceEqual(sealed2));

        var unsealed = sealer.Unseal(outboxId, sealed1);
        Assert.NotNull(unsealed);
        Assert.Equal(SampleContent.Subject, unsealed.Subject);
        Assert.Equal(SampleContent.Paragraphs, unsealed.Paragraphs);
        Assert.Equal(SampleContent.ActionUrl, unsealed.ActionUrl);
        Assert.Equal(SampleContent.ActionLabel, unsealed.ActionLabel);
        Assert.Equal(SampleContent.FooterParagraphs, unsealed.FooterParagraphs);
    }

    [Fact]
    public void Unseal_khac_AAD_id_tra_null()
    {
        var sealer = new EmailContentSealer(NewKey());
        var sealedBytes = sealer.Seal(Guid.CreateVersion7(), SampleContent);

        Assert.Null(sealer.Unseal(Guid.CreateVersion7(), sealedBytes));
    }

    [Fact]
    public void Unseal_phien_ban_la_tra_null()
    {
        var sealer = new EmailContentSealer(NewKey());
        var outboxId = Guid.CreateVersion7();
        var sealedBytes = sealer.Seal(outboxId, SampleContent);
        sealedBytes[0] = 0x02;

        Assert.Null(sealer.Unseal(outboxId, sealedBytes));
    }

    [Fact]
    public void Unseal_sua_1_byte_hoac_doi_khoa_tra_null()
    {
        var sealer = new EmailContentSealer(NewKey());
        var otherSealer = new EmailContentSealer(NewKey());
        var outboxId = Guid.CreateVersion7();
        var sealedBytes = sealer.Seal(outboxId, SampleContent);

        Assert.Null(otherSealer.Unseal(outboxId, sealedBytes));

        var tampered = (byte[])sealedBytes.Clone();
        tampered[^1] ^= 0x01;
        Assert.Null(sealer.Unseal(outboxId, tampered));

        var tamperedBody = (byte[])sealedBytes.Clone();
        tamperedBody[EmailContentSealer.HeaderSize] ^= 0x01;
        Assert.Null(sealer.Unseal(outboxId, tamperedBody));

        var tamperedNonce = (byte[])sealedBytes.Clone();
        tamperedNonce[1] ^= 0x01;
        Assert.Null(sealer.Unseal(outboxId, tamperedNonce));
    }

    [Fact]
    public void AAD_cu_chi_co_id_khong_giai_ma_duoc_ban_ma_moi()
    {
        var key = NewKey();
        var sealer = new EmailContentSealer(key);
        var outboxId = Guid.CreateVersion7();
        var sealedNew = sealer.Seal(outboxId, SampleContent);

        var nonce = sealedNew.AsSpan(1, EmailContentSealer.NonceSize).ToArray();
        var ciphertextLength = sealedNew.Length - EmailContentSealer.MinSealedLength;
        var ciphertext = sealedNew.AsSpan(EmailContentSealer.HeaderSize, ciphertextLength).ToArray();
        var tag = sealedNew.AsSpan(EmailContentSealer.HeaderSize + ciphertextLength, EmailContentSealer.TagSize).ToArray();
        var plaintext = new byte[ciphertextLength];
        using (var aes = new AesGcm(key, EmailContentSealer.TagSize))
        {
            Assert.ThrowsAny<CryptographicException>(() => aes.Decrypt(nonce, ciphertext, tag, plaintext, outboxId.ToByteArray()));
        }

        var sealedWithOldAad = SealRaw(key, Encoding.UTF8.GetBytes("{}"), outboxId.ToByteArray());
        Assert.Null(sealer.Unseal(outboxId, sealedWithOldAad));
    }

    [Theory]
    [InlineData("{khong-phai-json")]
    [InlineData("null")]
    [InlineData("{}")]
    public void Unseal_JSON_hong_hoac_null_hoac_rong_tra_null(string json)
    {
        var key = NewKey();
        var sealer = new EmailContentSealer(key);
        var outboxId = Guid.CreateVersion7();
        var aad = new byte[EmailContentSealer.AadSize];
        aad[0] = EmailContentSealer.CurrentVersion;
        Assert.True(outboxId.TryWriteBytes(aad.AsSpan(1)));

        var sealedBytes = SealRaw(key, Encoding.UTF8.GetBytes(json), aad);
        Assert.Null(sealer.Unseal(outboxId, sealedBytes));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void Thieu_EMAIL_CONTENT_KEY_khong_khoi_dong(string? key)
    {
        var ex = Assert.Throws<OptionsValidationException>(() => ValidateOnStart(key));
        Assert.Contains(EmailOptions.ContentKeyName, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void EMAIL_CONTENT_KEY_31_byte_khong_khoi_dong_va_khong_lo_gia_tri()
    {
        var shortKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(31));

        var ex = Assert.Throws<OptionsValidationException>(() => ValidateOnStart(shortKey));
        Assert.Contains(EmailOptions.ContentKeyName, ex.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(shortKey, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task WebApplicationFactory_EMAIL_CONTENT_KEY_co_khoang_trang_dau_cuoi_van_chay_duoc()
    {
        var paddedKey = $"  {ApiFactory.GenerateTestEmailContentKey()}  ";
        await using var baseFactory = new ApiFactory();
        await using var factory = baseFactory.WithWebHostBuilder(builder =>
            builder.UseSetting(EmailOptions.ContentKeyName, paddedKey));

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(LearnOps.Api.Common.Http.InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        using var response = await client.GetAsync("/test/ok", TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
    }

    // Gọi thẳng bộ kiểm lúc khởi động. Dựng cả host rồi chờ nó hỏng thì tùy luồng nào nhanh hơn
    // mà nhận OptionsValidationException hoặc ObjectDisposedException, nên test đỏ ngẫu nhiên.
    private static void ValidateOnStart(string? contentKey)
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["EMAIL_PROVIDER"] = "smtp",
                ["EMAIL_FROM"] = "LearnOps <no-reply@learnops.test>",
                ["OPS_ALERT_EMAIL"] = "van-hanh@learnops.test",
                ["SMTP_HOST"] = "127.0.0.1",
                ["SMTP_PORT"] = "1",
                ["SMTP_SECURITY"] = "none",
                [TurnstileOptions.SecretKeyName] = ApiFactory.TestTurnstileSecret,
                [EmailOptions.ContentKeyName] = contentKey,
            })
            .Build();
        var services = new ServiceCollection();
        services.AddPlatformModule(config);
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IStartupValidator>().Validate();
    }

    private static byte[] SealRaw(byte[] key, byte[] plaintext, byte[] aad)
    {
        var sealedBytes = new byte[EmailContentSealer.HeaderSize + plaintext.Length + EmailContentSealer.TagSize];
        sealedBytes[0] = EmailContentSealer.CurrentVersion;
        var nonce = sealedBytes.AsSpan(1, EmailContentSealer.NonceSize);
        RandomNumberGenerator.Fill(nonce);
        var ciphertext = sealedBytes.AsSpan(EmailContentSealer.HeaderSize, plaintext.Length);
        var tag = sealedBytes.AsSpan(EmailContentSealer.HeaderSize + plaintext.Length, EmailContentSealer.TagSize);
        using var aes = new AesGcm(key, EmailContentSealer.TagSize);
        aes.Encrypt(nonce, plaintext, ciphertext, tag, aad);
        return sealedBytes;
    }

    [Fact]
    public void Unseal_bien_do_dai_toi_thieu_28_va_29_byte()
    {
        var sealer = new EmailContentSealer(NewKey());
        var outboxId = Guid.CreateVersion7();

        var len28 = new byte[EmailContentSealer.MinSealedLength - 1];
        len28[0] = EmailContentSealer.CurrentVersion;
        Assert.Null(sealer.Unseal(outboxId, len28));

        var len29 = new byte[EmailContentSealer.MinSealedLength];
        len29[0] = EmailContentSealer.CurrentVersion;
        // Đúng ngưỡng 29 byte: không ném ngoại lệ (tag sai hoặc JSON rỗng đều trả null).
        Assert.Null(sealer.Unseal(outboxId, len29));

        Assert.Null(sealer.Unseal(outboxId, null));
        Assert.Null(sealer.Unseal(outboxId, []));
    }

    [Theory]
    [InlineData(31)]
    [InlineData(33)]
    public void Sealer_constructor_sai_do_dai_khoa_nem_ArgumentException(int length)
    {
        Assert.Throws<ArgumentException>(() => new EmailContentSealer(RandomNumberGenerator.GetBytes(length)));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("khong-phai-base64!!!")]
    public void EmailOptions_FindError_thieu_hoac_khong_phai_base64_bao_loi_khong_lo_gia_tri(string? key)
    {
        var options = CreateValidOptions(key ?? "");

        var error = options.FindError();

        Assert.NotNull(error);
        Assert.Contains(EmailOptions.ContentKeyName, error, StringComparison.Ordinal);
        if (!string.IsNullOrWhiteSpace(key))
        {
            Assert.DoesNotContain(key, error, StringComparison.Ordinal);
        }
    }

    [Theory]
    [InlineData(31, true)]
    [InlineData(32, false)]
    [InlineData(33, true)]
    public void EmailOptions_FindError_bien_do_dai_khoa_31_32_33_byte(int byteLength, bool expectError)
    {
        var rawKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(byteLength));
        var options = CreateValidOptions(rawKey);

        var error = options.FindError();

        if (expectError)
        {
            Assert.NotNull(error);
            Assert.Contains(EmailOptions.ContentKeyName, error, StringComparison.Ordinal);
            Assert.DoesNotContain(rawKey, error, StringComparison.Ordinal);
        }
        else
        {
            Assert.Null(error);
            Assert.Equal(EmailOptions.ContentKeyLength, options.GetContentKeyBytes().Length);
        }
    }

    private static EmailOptions CreateValidOptions(string contentKey) => new()
    {
        Provider = EmailOptions.Smtp,
        From = "LearnOps <no-reply@learnops.test>",
        SmtpHost = "127.0.0.1",
        SmtpPort = 1025,
        SmtpSecurity = "none",
        ContentKey = contentKey,
    };
}
