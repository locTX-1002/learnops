using System.Globalization;
using LearnOps.Api.Modules.Accounts.Contracts;
using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Accounts.Login;
using LearnOps.Api.Modules.Accounts.Me;
using LearnOps.Api.Modules.Accounts.PasswordChange;
using LearnOps.Api.Modules.Accounts.PasswordReset;
using LearnOps.Api.Modules.Accounts.Reauthentication;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Accounts;

public static class AccountsSetup
{
    public static void AddAccountsModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddAccountsNoticeEmails();
        services.AddSessionAuth(configuration);
        services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddSingleton<DummyPasswordHash>();
        services.AddScoped<LoginLockoutService>();
        services.AddScoped<LoginService>();

        services.AddOptions<SignupOptions>()
            .Configure(options =>
            {
                options.CodeHmacKey = configuration[SignupOptions.CodeHmacKeyName];
                options.PublicUrl = configuration[SignupOptions.PublicUrlName];
                options.RawMaxAccounts = configuration[SignupOptions.MaxAccountsName];
                if (int.TryParse(options.RawMaxAccounts?.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var maxAccounts) && maxAccounts >= 0)
                {
                    options.MaxAccounts = maxAccounts;
                }
            })
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<SignupOptions>, SignupOptionsValidator>();
        services.AddScoped<SignupService>();
        services.AddScoped<SignupCompleteService>();
        services.AddScoped<SignupRequestFactory>();
        services.AddScoped<IEmailComposer, SignupLinkEmail>();
        services.AddScoped<IEmailComposer, AlreadyRegisteredEmail>();
        services.AddScoped<PasswordResetService>();
        services.AddScoped<IEmailComposer, ResetPasswordEmail>();
        services.AddScoped<ReauthenticationService>();
        services.AddScoped<PasswordChangeService>();
        services.AddScoped<MeService>();
        services.AddScoped<IUserDailyGoalReader, UserDailyGoalReader>();
        services.AddScoped<IUserAiSettings, UserSettings>();
        services.AddScoped<IUserLanguageReader, UserSettings>();
        services.AddScoped<DataExportService>();
        services.AddScoped<AccountDeletionService>();
    }

    /// <summary>Email thông báo không chứa link hay mã; job nền chỉ được đăng ký nhóm này (ADR-0006).</summary>
    public static void AddAccountsNoticeEmails(this IServiceCollection services)
    {
        services.AddScoped<IEmailComposer, TokenReuseAlertEmail>();
        services.AddScoped<IEmailComposer, DeletionScheduledEmail>();
    }

    private sealed class SignupOptionsValidator(IHostEnvironment environment) : IValidateOptions<SignupOptions>
    {
        public ValidateOptionsResult Validate(string? name, SignupOptions options) =>
            options.FindError(environment.IsDevelopment()) is { } error
                ? ValidateOptionsResult.Fail(error)
                : ValidateOptionsResult.Success;
    }
}
