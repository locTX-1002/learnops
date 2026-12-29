using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Localization;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Accounts.Signup;

/// <summary>Composer email đăng ký mới: sinh link 24 giờ và mã 6 số 15 phút ngay lúc worker gửi (BR-29, BR-45).</summary>
public sealed class SignupLinkEmail(
    SignupRequestFactory factory,
    IOptions<SignupOptions> options,
    IStringLocalizer<AccountEmailTexts> texts) : IEmailComposer
{
    public EmailKind Kind => EmailKind.SignupLink;

    public async Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
    {
        var credentials = await factory.CreateAsync(email, isRealSignup: true, cancellationToken);
        var url = $"{options.Value.NormalizedPublicUrl}/signup/set-password?token={credentials.RawLinkToken}";

        return new EmailContent(
            texts["signup_link.subject"],
            [texts["signup_link.intro"]],
            ActionUrl: url,
            ActionLabel: texts["signup_link.button"],
            FooterParagraphs:
            [
                texts["signup_link.code", credentials.RawCode!],
                texts["signup_link.fallback_link", url],
                texts["signup_link.ignore"],
            ]);
    }
}

/// <summary>Composer email báo đã có tài khoản: vẫn tạo dòng signup_requests ngẫu nhiên, không gửi link/mã đăng ký (BR-45).</summary>
public sealed class AlreadyRegisteredEmail(
    LearnOpsDbContext db,
    SignupRequestFactory factory,
    IOptions<SignupOptions> options,
    IStringLocalizer<AccountEmailTexts> texts) : IEmailComposer
{
    public EmailKind Kind => EmailKind.AlreadyRegistered;

    public async Task<EmailContent> ComposeAsync(QueuedEmail email, CancellationToken cancellationToken)
    {
        _ = await factory.CreateAsync(email, isRealSignup: false, cancellationToken);
        var baseUrl = options.Value.NormalizedPublicUrl;
        var loginUrl = $"{baseUrl}/login";
        var forgotUrl = $"{baseUrl}/forgot-password";

        // FR-09: tài khoản đang chờ xóa thì nhắc chủ tài khoản đăng nhập để hủy; màn hình đăng ký vẫn y như thường.
        var isPendingDeletion = await db.Users.AsNoTracking()
            .AnyAsync(u => u.Id == email.UserId && u.Status == AccountStatus.PendingDeletion, cancellationToken);

        return new EmailContent(
            texts["already_registered.subject"],
            [texts[isPendingDeletion ? "already_registered.pending_deletion" : "already_registered.intro"]],
            ActionUrl: loginUrl,
            ActionLabel: texts["already_registered.button"],
            FooterParagraphs:
            [
                texts["already_registered.login_link", loginUrl],
                texts["already_registered.forgot_link", forgotUrl],
                texts["already_registered.ignore"],
            ]);
    }
}
