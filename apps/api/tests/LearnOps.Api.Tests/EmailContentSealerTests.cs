using System.Security.Cryptography;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Api.Modules.Platform.Email;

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
