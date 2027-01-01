using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace LearnOps.Api.Tests;

// FR-11: câu lỗi trả cho người dùng phải lấy từ ErrorTexts*.resx để theo Accept-Language.
public sealed partial class ErrorTextLocalizationTests
{
    [Fact]
    public void Endpoint_khong_viet_cung_cau_loi()
    {
        var violations =
            from file in Directory.GetFiles(Path.Combine(Source(), "Modules"), "*Endpoints.cs", SearchOption.AllDirectories)
            from Match match in HardcodedMessage().Matches(File.ReadAllText(file))
            select $"{Path.GetFileName(file)}: {match.Value}";

        Assert.Empty(violations);
    }

    [Fact]
    public void Khoa_cau_loi_co_du_hai_ngon_ngu()
    {
        string[] used = ["pdf_too_large.title", "pdf_too_large.detail", .. 
            from file in Directory.GetFiles(Path.Combine(Source(), "Modules"), "*Endpoints.cs", SearchOption.AllDirectories)
            from Match match in ValidationKey().Matches(File.ReadAllText(file))
            select match.Groups[1].Value];

        foreach (var resx in new[] { "ErrorTexts.resx", "ErrorTexts.en.resx" })
        {
            var keys = XDocument.Load(Path.Combine(Source(), "Common", "Errors", resx))
                .Descendants("data").Select(data => data.Attribute("name")!.Value);
            Assert.Empty(used.Except(keys));
        }
    }

    private static string Source([CallerFilePath] string path = "") =>
        Path.Combine(Path.GetDirectoryName(path)!, "..", "..", "src", "LearnOps.Api");

    [GeneratedRegex("""(?:\]\s*=\s*\[|detail:)\s*"[^"]*" """, RegexOptions.IgnorePatternWhitespace)]
    private static partial Regex HardcodedMessage();

    [GeneratedRegex("""texts\["(validation\.[a-z_.]+)"\]""")]
    private static partial Regex ValidationKey();
}
