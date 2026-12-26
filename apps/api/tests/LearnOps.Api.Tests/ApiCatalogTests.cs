using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace LearnOps.Api.Tests;

/// <summary>Mọi API phải có nhóm, tên, chú thích và một dòng đúng nhóm trong docs/api/README.md.</summary>
public sealed partial class ApiCatalogTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public void Moi_api_co_nhom_ten_va_chu_thich()
    {
        var endpoints = ApiEndpoints();

        Assert.NotEmpty(endpoints);
        Assert.All(endpoints, endpoint =>
        {
            Assert.Single(endpoint.Metadata.GetMetadata<ITagsMetadata>()?.Tags ?? []);
            Assert.False(string.IsNullOrWhiteSpace(endpoint.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName));
            Assert.False(string.IsNullOrWhiteSpace(endpoint.Metadata.GetMetadata<IEndpointSummaryMetadata>()?.Summary));
        });
    }

    [Fact]
    public void Danh_muc_trong_tai_lieu_khop_voi_code()
    {
        var inCode = ApiEndpoints().Select(endpoint => string.Join(
            " | ",
            endpoint.Metadata.GetMetadata<ITagsMetadata>()?.Tags[0],
            endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods[0]
                + " " + RouteConstraint().Replace(endpoint.RoutePattern.RawText!, "}"),
            endpoint.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName));

        Assert.Equal(inCode.Order(StringComparer.Ordinal), DocumentedEndpoints().Order(StringComparer.Ordinal));
    }

    private List<RouteEndpoint> ApiEndpoints() =>
        [.. factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.RoutePattern.RawText!.StartsWith("/api/", StringComparison.Ordinal))];

    private static IEnumerable<string> DocumentedEndpoints()
    {
        var folder = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(folder.FullName, "docs", "api", "README.md")))
        {
            folder = folder.Parent ?? throw new InvalidOperationException("Không tìm thấy docs/api/README.md.");
        }

        var group = "";
        foreach (var line in File.ReadLines(Path.Combine(folder.FullName, "docs", "api", "README.md")))
        {
            if (line.StartsWith("### ", StringComparison.Ordinal))
            {
                group = line[4..].Trim();
            }
            else if (CatalogRow().Match(line) is { Success: true } row)
            {
                yield return $"{group} | {row.Groups["api"].Value} | {row.Groups["name"].Value}";
            }
        }
    }

    [GeneratedRegex(@":\w+\}")]
    private static partial Regex RouteConstraint();

    [GeneratedRegex(@"^\| \d+ \| `(?<api>[A-Z]+ /api/[^`]+)` \| `(?<name>\w+)` \|")]
    private static partial Regex CatalogRow();
}
