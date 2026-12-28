using LearnOps.Api.Common.Errors;
using Microsoft.Extensions.Localization;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Kiểm và chuẩn hóa nội dung bài tập trước khi vào service, gom đủ lỗi theo từng trường (BR-52, BR-53).</summary>
internal sealed class HomeworkValidator(IStringLocalizer<ErrorTexts> texts)
{
    public Dictionary<string, string[]> Errors { get; } = [];

    public HomeworkPatch ValidateNew(CreateHomeworkRequest request) => Validate(new UpdateHomeworkRequest
    {
        BriefMd = PatchValue<string>.From(request.BriefMd),
        HintStartMd = PatchValue<string?>.From(request.HintStartMd),
        HintPitfallMd = PatchValue<string?>.From(request.HintPitfallMd),
        SampleMd = PatchValue<string?>.From(request.SampleMd),
        Criteria = PatchValue<IReadOnlyList<HomeworkCriterionRequest?>>.From(request.Criteria),
    });

    public HomeworkPatch Validate(UpdateHomeworkRequest request) => new(
        Brief(request.BriefMd),
        Hint("hintStartMd", request.HintStartMd),
        Hint("hintPitfallMd", request.HintPitfallMd),
        Hint("sampleMd", request.SampleMd),
        request.SubmissionUrl.HasValue
            ? PatchValue<string?>.From(Link(request.SubmissionUrl.Value))
            : PatchValue<string?>.Unset,
        Criteria(request.Criteria));

    public int Version(int? version)
    {
        if (version is null or < 0)
        {
            Errors["version"] = [texts["version.invalid"]];
        }

        return version ?? 0;
    }

    /// <summary>Link đã chuẩn hóa; trống thì null, để nơi gọi tự quyết có bắt buộc hay không.</summary>
    public string? Link(string? value)
    {
        var url = RoadmapPolicy.NormalizeOptionalText(value);
        if (url is not null && !RoadmapPolicy.IsValidHttpsUrl(url))
        {
            Errors["submissionUrl"] = [texts["homework.submission_url_invalid", RoadmapPolicy.MaxResourceUrlLength]];
        }

        return url;
    }

    private PatchValue<string> Brief(PatchValue<string> brief)
    {
        if (brief.HasValue && string.IsNullOrWhiteSpace(brief.Value))
        {
            Errors["briefMd"] = [texts["homework.brief_required"]];
        }
        else if (brief.HasValue)
        {
            CheckMarkdown("briefMd", brief.Value!);
        }

        return brief;
    }

    private PatchValue<string?> Hint(string field, PatchValue<string?> hint)
    {
        if (!hint.HasValue || string.IsNullOrWhiteSpace(hint.Value))
        {
            return hint.HasValue ? PatchValue<string?>.From(null) : hint;
        }

        CheckMarkdown(field, hint.Value);
        return hint;
    }

    private void CheckMarkdown(string field, string markdown)
    {
        if (RoadmapPolicy.ContainsNul(markdown))
        {
            Errors[field] = [texts["homework.text_invalid"]];
        }
        else if (markdown.Length > RoadmapPolicy.MaxHomeworkTextLength)
        {
            Errors[field] = [texts["homework.text_max_length", RoadmapPolicy.MaxHomeworkTextLength]];
        }
    }

    private PatchValue<IReadOnlyList<CriterionDraft>> Criteria(PatchValue<IReadOnlyList<HomeworkCriterionRequest?>> criteria)
    {
        if (!criteria.HasValue)
        {
            return PatchValue<IReadOnlyList<CriterionDraft>>.Unset;
        }

        var drafts = (criteria.Value ?? [])
            .Select(c => new CriterionDraft(c?.Id, RoadmapPolicy.NormalizeTitle(c?.Title), c?.ItemId))
            .ToList();
        if (drafts.Count is 0 or > RoadmapPolicy.MaxHomeworkCriteria)
        {
            Errors["criteria"] = [texts["homework.criteria_count", RoadmapPolicy.MaxHomeworkCriteria]];
        }
        else if (drafts.Any(d => d.Title.Length is 0 or > RoadmapPolicy.MaxCriterionLength))
        {
            Errors["criteria"] = [texts["homework.criterion_length", RoadmapPolicy.MaxCriterionLength]];
        }

        return PatchValue<IReadOnlyList<CriterionDraft>>.From(drafts);
    }
}
