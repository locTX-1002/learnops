using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Signup;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Tests;

// Kiểm cấu hình bắt buộc của 4c1 qua IStartupValidator: Auth__CodeHmacKey, App__PublicUrl, Signup__MaxAccounts.
public sealed class SignupOptionsTests
{
    private const string ValidHmacKey = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="; // 32 byte base64

    [Fact]
    public void Thieu_Auth_CodeHmacKey_khong_khoi_dong_va_neu_ten_bien()
    {
        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: null,
            publicUrl: "https://learnops.test",
            environment: Environments.Production));

        Assert.Contains(SignupOptions.CodeHmacKeyEnvName, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Auth_CodeHmacKey_ngan_hon_32_byte_khong_khoi_dong_va_khong_lo_gia_tri()
    {
        var shortKey = Convert.ToBase64String(new byte[31]);

        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: shortKey,
            publicUrl: "https://learnops.test",
            environment: Environments.Production));

        Assert.Contains(SignupOptions.CodeHmacKeyEnvName, ex.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(shortKey, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Auth_CodeHmacKey_sai_base64_khong_khoi_dong_va_khong_lo_gia_tri()
    {
        const string badKey = "khong-phai-base64!!!bi-mat";

        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: badKey,
            publicUrl: "https://learnops.test",
            environment: Environments.Production));

        Assert.Contains(SignupOptions.CodeHmacKeyEnvName, ex.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(badKey, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Thieu_App_PublicUrl_khong_khoi_dong_va_neu_ten_bien()
    {
        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: ValidHmacKey,
            publicUrl: null,
            environment: Environments.Production));

        Assert.Contains(SignupOptions.PublicUrlEnvName, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void App_PublicUrl_la_http_ngoai_Development_khong_khoi_dong()
    {
        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: ValidHmacKey,
            publicUrl: "http://localhost:3000",
            environment: Environments.Production));

        Assert.Contains(SignupOptions.PublicUrlEnvName, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void App_PublicUrl_la_http_localhost_trong_Development_duoc_cho_phep()
    {
        Validate(
            hmacKey: ValidHmacKey,
            publicUrl: "http://localhost:3000",
            environment: Environments.Development);
    }

    [Fact]
    public void App_PublicUrl_la_http_khong_phai_localhost_trong_Development_khong_khoi_dong()
    {
        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: ValidHmacKey,
            publicUrl: "http://example.com",
            environment: Environments.Development));

        Assert.Contains(SignupOptions.PublicUrlEnvName, ex.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("https://learnops.test?foo=bar")]
    [InlineData("https://learnops.test#section")]
    [InlineData("https://user:pass@learnops.test")]
    [InlineData("http://localhost.evil.com")]
    public void App_PublicUrl_co_query_fragment_userinfo_hoac_localhost_gia_trong_Development_khong_khoi_dong(string publicUrl)
    {
        var ex = Assert.Throws<OptionsValidationException>(() => Validate(
            hmacKey: ValidHmacKey,
            publicUrl: publicUrl,
            environment: Environments.Development));

        Assert.Contains(SignupOptions.PublicUrlEnvName, ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void App_PublicUrl_https_hop_le_va_mac_dinh_MaxAccounts_la_50()
    {
        using var provider = BuildProvider(ValidHmacKey, "https://learnops.test/", null, Environments.Production);
        provider.GetRequiredService<IStartupValidator>().Validate();

        var options = provider.GetRequiredService<IOptions<SignupOptions>>().Value;
        Assert.Equal("https://learnops.test", options.NormalizedPublicUrl);
        Assert.Equal(50, options.MaxAccounts);
    }

    [Fact]
    public void Signup_MaxAccounts_am_hoac_khong_phai_so_khong_khoi_dong()
    {
        var negative = Assert.Throws<OptionsValidationException>(() => Validate(
            ValidHmacKey, "https://learnops.test", Environments.Production, maxAccounts: "-1"));
        Assert.Contains(SignupOptions.MaxAccountsEnvName, negative.Message, StringComparison.Ordinal);

        var notNumber = Assert.Throws<OptionsValidationException>(() => Validate(
            ValidHmacKey, "https://learnops.test", Environments.Production, maxAccounts: "abc"));
        Assert.Contains(SignupOptions.MaxAccountsEnvName, notNumber.Message, StringComparison.Ordinal);
    }

    private static void Validate(string? hmacKey, string? publicUrl, string environment, string? maxAccounts = null)
    {
        using var provider = BuildProvider(hmacKey, publicUrl, maxAccounts, environment);
        provider.GetRequiredService<IStartupValidator>().Validate();
    }

    private static ServiceProvider BuildProvider(string? hmacKey, string? publicUrl, string? maxAccounts, string environment)
    {
        var settings = new Dictionary<string, string?>
        {
            ["Auth:JwtSigningKey"] = ApiFactory.GenerateTestSigningKeyPem(),
        };
        if (hmacKey is not null)
        {
            settings[SignupOptions.CodeHmacKeyName] = hmacKey;
        }

        if (publicUrl is not null)
        {
            settings[SignupOptions.PublicUrlName] = publicUrl;
        }

        if (maxAccounts is not null)
        {
            settings[SignupOptions.MaxAccountsName] = maxAccounts;
        }

        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        services.AddSingleton<IHostEnvironment>(new TestHostEnvironment(environment));
        services.AddAccountsModule(configuration);
        return services.BuildServiceProvider();
    }

    private sealed class TestHostEnvironment(string environmentName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = environmentName;

        public string ApplicationName { get; set; } = "LearnOps.Api.Tests";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
