using LearnOps.Api.Common;

namespace LearnOps.Api.Tests;

public sealed class EnvFileTests
{
    [Fact]
    public void Doc_dung_dinh_dang_cua_env_example()
    {
        var values = EnvFile.Parse(
        [
            "# ghi chú",
            "",
            "INTERNAL_API_KEY=abc=def==",
            "ConnectionStrings__Api=Host=localhost;Password=a#b",
            "EMAIL_FROM=LearnOps <no-reply@learnops.local>",
            "SMTP_USERNAME=",
            "dong-khong-hop-le",
        ]);

        Assert.Equal("abc=def==", values["INTERNAL_API_KEY"]);
        Assert.Equal("Host=localhost;Password=a#b", values["ConnectionStrings:Api"]);
        Assert.Equal("LearnOps <no-reply@learnops.local>", values["EMAIL_FROM"]);
        Assert.Equal("", values["SMTP_USERNAME"]);
        Assert.Equal(4, values.Count);
    }
}
