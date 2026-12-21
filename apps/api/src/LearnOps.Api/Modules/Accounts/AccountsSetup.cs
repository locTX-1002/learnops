using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Accounts;

public static class AccountsSetup
{
    public static void AddAccountsModule(this IServiceCollection services) =>
        services.AddScoped<IEmailComposer, TokenReuseAlertEmail>();
}
