using LearnOps.Api.Modules.Accounts.Emails;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Accounts;

public static class AccountsSetup
{
    public static void AddAccountsModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<IEmailComposer, TokenReuseAlertEmail>();
        services.AddSessionAuth(configuration);
    }
}
