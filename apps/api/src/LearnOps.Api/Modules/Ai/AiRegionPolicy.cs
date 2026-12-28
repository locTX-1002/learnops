namespace LearnOps.Api.Modules.Ai;

/// <summary>Chặn AI cho EEA, Thụy Sĩ và Anh theo điều khoản gói miễn phí (FR-08, BR-32).</summary>
public static class AiRegionPolicy
{
    public const string CountryHeaderName = "CF-IPCountry";
    public const string ForwardedCountryHeaderName = "X-LearnOps-Country";

    private static readonly HashSet<string> BlockedCountries = new(StringComparer.OrdinalIgnoreCase)
    {
        "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
        "DE", "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT", "LU",
        "MT", "NL", "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
        "GB", "CH",
    };

    public static bool IsBlocked(HttpRequest request)
    {
        var raw = request.Headers[ForwardedCountryHeaderName].FirstOrDefault()
            ?? request.Headers[CountryHeaderName].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(raw))
        {
            return false;
        }

        return BlockedCountries.Contains(raw.Trim());
    }
}
