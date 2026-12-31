using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using LearnOps.Api.Common;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Tùy chọn nạp JSON lộ trình mẫu; test có thể thay JsonLoader để thử bản sai lúc khởi động.</summary>
public sealed class RoadmapTemplateOptions
{
    public Func<UiLanguage, string>? JsonLoader { get; set; }
}

/// <summary>Kho lộ trình mẫu chỉ đọc đã nạp và kiểm chứng một lần lúc khởi động (FR-16, BR-48, TC-159).</summary>
public sealed partial class RoadmapTemplateCatalog
{
    public const int MaxWeeksPerTemplate = 12;
    public const int MaxItemsPerTemplate = 60;

    /// <summary>Nhóm và trình độ đầu vào của khóa, dùng cho bộ lọc (FR-18).</summary>
    private static readonly string[] Categories = ["programming", "languages"];
    private static readonly string[] Levels = ["beginner", "intermediate", "advanced"];

    private const string ViResourceName = "LearnOps.Api.Modules.Roadmaps.Templates.roadmap-templates.vi.json";
    private const string EnResourceName = "LearnOps.Api.Modules.Roadmaps.Templates.roadmap-templates.en.json";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
    };

    private readonly IReadOnlyDictionary<UiLanguage, IReadOnlyList<RoadmapTemplateResponse>> _lists;
    private readonly IReadOnlyDictionary<UiLanguage, IReadOnlyDictionary<string, RoadmapTemplateResponse>> _byId;

    private RoadmapTemplateCatalog(
        IReadOnlyDictionary<UiLanguage, IReadOnlyList<RoadmapTemplateResponse>> lists,
        IReadOnlyDictionary<UiLanguage, IReadOnlyDictionary<string, RoadmapTemplateResponse>> byId)
    {
        _lists = lists;
        _byId = byId;
    }

    public static string ReadEmbeddedJson(UiLanguage language)
    {
        var resourceName = language == UiLanguage.En ? EnResourceName : ViResourceName;
        using var stream = typeof(RoadmapTemplateCatalog).Assembly.GetManifestResourceStream(resourceName)
            ?? throw new InvalidOperationException($"Không tìm thấy file mẫu nhúng '{resourceName}'.");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    public static bool TryLoad(
        Func<UiLanguage, string> jsonLoader,
        out RoadmapTemplateCatalog? catalog,
        out IReadOnlyList<string> errors)
    {
        var listErrors = new List<string>();
        var vi = ParseAndValidateLanguage(UiLanguage.Vi, jsonLoader, listErrors);
        var en = ParseAndValidateLanguage(UiLanguage.En, jsonLoader, listErrors);

        if (vi is not null && en is not null)
        {
            ValidateLanguageParity(vi, en, listErrors);
        }

        if (listErrors.Count > 0 || vi is null || en is null)
        {
            catalog = null;
            errors = listErrors;
            return false;
        }

        var lists = new Dictionary<UiLanguage, IReadOnlyList<RoadmapTemplateResponse>>
        {
            [UiLanguage.Vi] = vi,
            [UiLanguage.En] = en,
        };
        var byId = new Dictionary<UiLanguage, IReadOnlyDictionary<string, RoadmapTemplateResponse>>
        {
            [UiLanguage.Vi] = vi.ToDictionary(t => t.Id, StringComparer.Ordinal),
            [UiLanguage.En] = en.ToDictionary(t => t.Id, StringComparer.Ordinal),
        };

        catalog = new RoadmapTemplateCatalog(lists, byId);
        errors = [];
        return true;
    }

    public static RoadmapTemplateCatalog Load(Func<UiLanguage, string> jsonLoader)
    {
        if (!TryLoad(jsonLoader, out var catalog, out var errors))
        {
            throw new OptionsValidationException(nameof(RoadmapTemplateOptions), typeof(RoadmapTemplateOptions), errors);
        }

        return catalog!;
    }

    // TC-159 siết mẫu chỉ dùng https để tránh link http thường hoặc scheme nguy hiểm đi kèm ứng dụng.
    public static bool IsValidTemplateUrl(string url) => RoadmapPolicy.IsValidHttpsUrl(url);

    public IReadOnlyList<RoadmapTemplateResponse> GetAll(UiLanguage language) =>
        _lists.TryGetValue(language, out var list) ? list : _lists[UiLanguage.Vi];

    public bool TryGet(UiLanguage language, string templateId, out RoadmapTemplateResponse? template)
    {
        var map = _byId.TryGetValue(language, out var found) ? found : _byId[UiLanguage.Vi];
        return map.TryGetValue(templateId, out template);
    }

    /// <summary>
    /// Tra ngược mã màn chơi từ khóa mẫu cho các lộ trình đã tạo trước khi màn chơi được gắn vào bài.
    /// Khớp theo tên bài (VI hoặc EN) trong đúng khóa mẫu để không gắn nhầm cho mục tự thêm.
    /// </summary>
    public string? ResolvePlayKey(string? templateId, string itemTitle)
    {
        if (string.IsNullOrWhiteSpace(itemTitle))
        {
            return null;
        }

        var trimmed = itemTitle.Trim().Normalize(NormalizationForm.FormC);
        string? candidate = null;
        var hasTemplateId = !string.IsNullOrWhiteSpace(templateId);

        foreach (var langMap in _byId.Values)
        {
            var templates = hasTemplateId
                ? (langMap.TryGetValue(templateId!, out var matched) ? [matched] : [])
                : langMap.Values;

            foreach (var template in templates)
            {
                foreach (var week in template.Weeks)
                {
                    foreach (var item in week.Items)
                    {
                        if (item.PlayKey is null)
                        {
                            continue;
                        }

                        var candidateTitle = item.Title.Trim().Normalize(NormalizationForm.FormC);
                        if (!string.Equals(candidateTitle, trimmed, StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }

                        if (hasTemplateId)
                        {
                            return item.PlayKey;
                        }

                        if (candidate is not null && !string.Equals(candidate, item.PlayKey, StringComparison.Ordinal))
                        {
                            return null;
                        }

                        candidate = item.PlayKey;
                    }
                }
            }
        }

        return candidate;
    }

    private static List<RoadmapTemplateResponse>? ParseAndValidateLanguage(
        UiLanguage language,
        Func<UiLanguage, string> jsonLoader,
        List<string> errors)
    {
        var lang = language == UiLanguage.En ? "en" : "vi";
        string json;
        try
        {
            json = jsonLoader(language);
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException)
        {
            errors.Add($"[{lang}] Không đọc được file mẫu: {ex.Message}");
            return null;
        }

        RawTemplateFile? file;
        try
        {
            file = JsonSerializer.Deserialize<RawTemplateFile>(json, JsonOptions);
        }
        catch (JsonException ex)
        {
            errors.Add($"[{lang}] JSON lộ trình mẫu không hợp lệ: {ex.Message}");
            return null;
        }

        if (file?.Items is null || file.Items.Count == 0)
        {
            errors.Add($"[{lang}] File mẫu phải có ít nhất một lộ trình.");
            return null;
        }

        var result = new List<RoadmapTemplateResponse>(file.Items.Count);
        var seenIds = new HashSet<string>(StringComparer.Ordinal);

        for (var tIndex = 0; tIndex < file.Items.Count; tIndex++)
        {
            var raw = file.Items[tIndex];
            var prefix = $"[{lang}] mẫu #{tIndex + 1}";

            if (raw is null)
            {
                errors.Add($"{prefix}: bị null.");
                continue;
            }

            if (string.IsNullOrEmpty(raw.Id) || !SlugRegex().IsMatch(raw.Id))
            {
                errors.Add($"{prefix}: mã mẫu '{raw.Id}' không hợp lệ.");
                continue;
            }

            prefix = $"[{lang}] mẫu '{raw.Id}'";
            if (!seenIds.Add(raw.Id))
            {
                errors.Add($"{prefix}: mã mẫu bị trùng.");
            }

            ValidateTextField(raw.Title, "title", RoadmapPolicy.MaxTitleLength, prefix, errors);
            ValidateTextField(raw.Description, "description", maxLength: null, prefix, errors);

            ValidateChoice(raw.Category, "category", Categories, prefix, errors);
            ValidateChoice(raw.Level, "level", Levels, prefix, errors);

            if (raw.Weeks is null || raw.Weeks.Count is 0 or > MaxWeeksPerTemplate)
            {
                errors.Add($"{prefix}: số tuần phải từ 1 đến {MaxWeeksPerTemplate}.");
                continue;
            }

            var weeks = new List<RoadmapTemplateWeekResponse>(raw.Weeks.Count);
            var totalItems = 0;

            for (var wIndex = 0; wIndex < raw.Weeks.Count; wIndex++)
            {
                var rawWeek = raw.Weeks[wIndex];
                var weekPrefix = $"{prefix}, tuần {wIndex + 1}";

                if (rawWeek is null)
                {
                    errors.Add($"{weekPrefix}: bị null.");
                    continue;
                }

                ValidateTextField(rawWeek.Name, "name", RoadmapPolicy.MaxWeekNameLength, weekPrefix, errors);

                if (rawWeek.Items is null || rawWeek.Items.Count == 0)
                {
                    errors.Add($"{weekPrefix}: tuần không được rỗng.");
                    continue;
                }

                var items = new List<RoadmapTemplateItemResponse>(rawWeek.Items.Count);
                for (var iIndex = 0; iIndex < rawWeek.Items.Count; iIndex++)
                {
                    var rawItem = rawWeek.Items[iIndex];
                    var itemPrefix = $"{weekPrefix}, mục {iIndex + 1}";

                    if (rawItem is null)
                    {
                        errors.Add($"{itemPrefix}: bị null.");
                        continue;
                    }

                    ValidateTextField(rawItem.Title, "title", RoadmapPolicy.MaxTitleLength, itemPrefix, errors);

                    if (rawItem.ResourceUrl is not null && !IsValidTemplateUrl(rawItem.ResourceUrl))
                    {
                        errors.Add($"{itemPrefix}: resourceUrl phải là link https hợp lệ và tối đa {RoadmapPolicy.MaxResourceUrlLength} ký tự.");
                    }

                    if (rawItem.Play is not null && !PlayPolicy.Keys.Contains(rawItem.Play, StringComparer.Ordinal))
                    {
                        errors.Add($"{itemPrefix}: không có màn chơi '{rawItem.Play}'.");
                    }

                    ValidateMarkdown(rawItem.DescriptionMd, "descriptionMd", RoadmapPolicy.MaxItemDescriptionLength, itemPrefix, errors);

                    items.Add(new RoadmapTemplateItemResponse(rawItem.Title ?? "", rawItem.ResourceUrl, rawItem.DescriptionMd, rawItem.Play));
                    totalItems++;
                }

                ValidateHomework(rawWeek.Homework, items.Count, $"{weekPrefix}, bài tập", errors);
                weeks.Add(new RoadmapTemplateWeekResponse(rawWeek.Name ?? "", items, rawWeek.Homework));
            }

            if (totalItems is 0 or > MaxItemsPerTemplate)
            {
                errors.Add($"{prefix}: tổng số mục phải từ 1 đến {MaxItemsPerTemplate} (hiện có {totalItems}).");
            }

            result.Add(new RoadmapTemplateResponse(
                raw.Id,
                raw.Title ?? "",
                raw.Description ?? "",
                raw.Category ?? "",
                raw.Level ?? "",
                weeks.Count,
                totalItems,
                weeks));
        }

        return result;
    }

    private static void ValidateHomework(RoadmapTemplateHomework? homework, int itemCount, string prefix, List<string> errors)
    {
        if (homework is null)
        {
            return;
        }

        ValidateMarkdown(homework.BriefMd ?? "", "briefMd", RoadmapPolicy.MaxHomeworkTextLength, prefix, errors);
        ValidateMarkdown(homework.HintStartMd, "hintStartMd", RoadmapPolicy.MaxHomeworkTextLength, prefix, errors);
        ValidateMarkdown(homework.HintPitfallMd, "hintPitfallMd", RoadmapPolicy.MaxHomeworkTextLength, prefix, errors);
        ValidateMarkdown(homework.SampleMd, "sampleMd", RoadmapPolicy.MaxHomeworkTextLength, prefix, errors);

        if (homework.Criteria is null || homework.Criteria.Count is 0 or > RoadmapPolicy.MaxHomeworkCriteria)
        {
            errors.Add($"{prefix}: số tiêu chí phải từ 1 đến {RoadmapPolicy.MaxHomeworkCriteria}.");
            return;
        }

        foreach (var criterion in homework.Criteria)
        {
            ValidateTextField(criterion?.Title, "criteria.title", RoadmapPolicy.MaxCriterionLength, prefix, errors);
            if (criterion?.Item is < 1 || criterion?.Item > itemCount)
            {
                errors.Add($"{prefix}: tiêu chí trỏ tới bài {criterion.Item}, tuần chỉ có {itemCount} bài.");
            }
        }
    }

    private static void ValidateMarkdown(string? markdown, string fieldName, int maxLength, string prefix, List<string> errors)
    {
        if (markdown is null)
        {
            return;
        }

        ValidateTextField(markdown, fieldName, maxLength, prefix, errors);
        if (MarkdownLinks(markdown).Any(url => !IsValidTemplateUrl(url)))
        {
            errors.Add($"{prefix}: link trong {fieldName} phải là https hợp lệ.");
        }
    }

    // Hai bản ngôn ngữ phải cùng phần nào có, phần nào không, cùng link và cùng bài học lại của từng tiêu chí.
    private static string? HomeworkShape(RoadmapTemplateHomework? homework) =>
        homework is null
            ? null
            : string.Join('|', new[] { homework.BriefMd, homework.HintStartMd, homework.HintPitfallMd, homework.SampleMd }
                .Select(text => text is null ? "-" : string.Join(' ', MarkdownLinks(text)))
                .Append(string.Join(',', homework.Criteria?.Select(c => c?.Item) ?? [])));

    private static void ValidateChoice(string? value, string fieldName, string[] allowed, string prefix, List<string> errors)
    {
        if (!allowed.Contains(value, StringComparer.Ordinal))
        {
            errors.Add($"{prefix}: '{fieldName}' phải là một trong: {string.Join(", ", allowed)}.");
        }
    }

    private static void ValidateTextField(
        string? value,
        string fieldName,
        int? maxLength,
        string prefix,
        List<string> errors)
    {
        if (string.IsNullOrEmpty(value) || value.Trim().Length == 0)
        {
            errors.Add($"{prefix}: thiếu '{fieldName}'.");
            return;
        }

        if (RoadmapPolicy.ContainsNul(value))
        {
            errors.Add($"{prefix}: '{fieldName}' không được chứa ký tự NUL.");
            return;
        }

        if (value != value.Trim())
        {
            errors.Add($"{prefix}: '{fieldName}' có khoảng trắng thừa ở đầu hoặc cuối.");
        }

        if (maxLength.HasValue && value.Length > maxLength.Value)
        {
            errors.Add($"{prefix}: '{fieldName}' vượt quá {maxLength.Value} ký tự.");
        }
    }

    private static void ValidateLanguageParity(
        IReadOnlyList<RoadmapTemplateResponse> vi,
        IReadOnlyList<RoadmapTemplateResponse> en,
        List<string> errors)
    {
        if (vi.Count != en.Count)
        {
            errors.Add($"Bản vi ({vi.Count} mẫu) và bản en ({en.Count} mẫu) không cùng số lượng mẫu.");
            return;
        }

        for (var t = 0; t < vi.Count; t++)
        {
            var viTemplate = vi[t];
            var enTemplate = en[t];

            if (!string.Equals(viTemplate.Id, enTemplate.Id, StringComparison.Ordinal))
            {
                errors.Add($"Mẫu #{t + 1}: mã vi '{viTemplate.Id}' khác mã en '{enTemplate.Id}'.");
                continue;
            }

            if (viTemplate.Category != enTemplate.Category || viTemplate.Level != enTemplate.Level)
            {
                errors.Add($"Mẫu '{viTemplate.Id}': nhóm hoặc trình độ vi và en không khớp.");
            }

            if (viTemplate.Weeks.Count != enTemplate.Weeks.Count)
            {
                errors.Add($"Mẫu '{viTemplate.Id}': số tuần vi ({viTemplate.Weeks.Count}) khác en ({enTemplate.Weeks.Count}).");
                continue;
            }

            for (var w = 0; w < viTemplate.Weeks.Count; w++)
            {
                var viItems = viTemplate.Weeks[w].Items;
                var enItems = enTemplate.Weeks[w].Items;

                if (viItems.Count != enItems.Count)
                {
                    errors.Add($"Mẫu '{viTemplate.Id}', tuần {w + 1}: số mục vi ({viItems.Count}) khác en ({enItems.Count}).");
                    continue;
                }

                if (HomeworkShape(viTemplate.Weeks[w].Homework) != HomeworkShape(enTemplate.Weeks[w].Homework))
                {
                    errors.Add($"Mẫu '{viTemplate.Id}', tuần {w + 1}: bài tập vi và en không khớp (thiếu một phần, khác link hoặc khác tiêu chí).");
                }

                for (var i = 0; i < viItems.Count; i++)
                {
                    if (!string.Equals(viItems[i].ResourceUrl, enItems[i].ResourceUrl, StringComparison.Ordinal))
                    {
                        errors.Add($"Mẫu '{viTemplate.Id}', tuần {w + 1}, mục {i + 1}: link vi và en không khớp.");
                    }

                    if (viItems[i].PlayKey != enItems[i].PlayKey)
                    {
                        errors.Add($"Mẫu '{viTemplate.Id}', tuần {w + 1}, mục {i + 1}: màn chơi vi và en không khớp.");
                    }

                    if (!ComparableLinks(viItems[i].DescriptionMd).SequenceEqual(ComparableLinks(enItems[i].DescriptionMd), StringComparer.Ordinal)
                        || (viItems[i].DescriptionMd is null) != (enItems[i].DescriptionMd is null))
                    {
                        errors.Add($"Mẫu '{viTemplate.Id}', tuần {w + 1}, mục {i + 1}: mô tả vi và en không khớp (thiếu một bản hoặc khác link).");
                    }
                }
            }
        }
    }

    private static IEnumerable<string> MarkdownLinks(string? markdown) =>
        MarkdownLinkRegex().Matches(markdown ?? "").Select(match => match.Groups[1].Value);

    // Mỗi bản được chọn video cùng ngôn ngữ, nên chỉ so chỗ đặt video; mọi link khác phải giống hệt.
    private static IEnumerable<string> ComparableLinks(string? markdown) =>
        MarkdownLinks(markdown).Select(url => url.StartsWith("https://www.youtube.com/watch?v=", StringComparison.Ordinal) ? "video" : url);

    // File mẫu do nhóm tự viết, chỉ dùng dạng [tên](link); đủ để bắt link sai trước khi phát hành.
    [GeneratedRegex(@"\]\(([^)]*)\)")]
    private static partial Regex MarkdownLinkRegex();

    [GeneratedRegex("^[a-z0-9]+(?:-[a-z0-9]+)*$")]
    private static partial Regex SlugRegex();

    private sealed record RawTemplateFile(List<RawTemplate?>? Items);

    private sealed record RawTemplate(
        string? Id, string? Title, string? Description, string? Category, string? Level, List<RawWeek?>? Weeks);

    private sealed record RawWeek(string? Name, List<RawItem?>? Items, RoadmapTemplateHomework? Homework);

    private sealed record RawItem(string? Title, string? ResourceUrl, string? DescriptionMd, string? Play);
}

internal sealed class RoadmapTemplateStore
{
    private readonly Lock _gate = new();
    private (RoadmapTemplateCatalog? Catalog, IReadOnlyList<string> Errors)? _cached;

    // Không inject IOptions vào Store để tránh vòng lặp DI với IValidateOptions; cache một lần giữa ValidateOnStart và request đầu.
    public (RoadmapTemplateCatalog? Catalog, IReadOnlyList<string> Errors) LoadOnce(RoadmapTemplateOptions options)
    {
        lock (_gate)
        {
            if (_cached is { } existing)
            {
                return existing;
            }

            var loader = options.JsonLoader ?? RoadmapTemplateCatalog.ReadEmbeddedJson;
            _cached = RoadmapTemplateCatalog.TryLoad(loader, out var catalog, out var errors)
                ? (catalog, [])
                : (null, errors);
            return _cached.Value;
        }
    }
}

internal sealed class RoadmapTemplateOptionsValidator(RoadmapTemplateStore store) : IValidateOptions<RoadmapTemplateOptions>
{
    public ValidateOptionsResult Validate(string? name, RoadmapTemplateOptions options)
    {
        var (_, errors) = store.LoadOnce(options);
        return errors.Count > 0 ? ValidateOptionsResult.Fail(errors) : ValidateOptionsResult.Success;
    }
}
