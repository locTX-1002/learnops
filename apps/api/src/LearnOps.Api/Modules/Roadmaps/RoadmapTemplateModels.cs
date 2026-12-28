using System.Text.Json.Serialization;

namespace LearnOps.Api.Modules.Roadmaps;

public sealed record CreateRoadmapFromTemplateRequest(string? TemplateId);

public sealed record RoadmapTemplateListResponse(IReadOnlyList<RoadmapTemplateResponse> Items);

public sealed record RoadmapTemplateResponse(
    string Id,
    string Title,
    string Description,
    int WeekCount,
    int ItemCount,
    IReadOnlyList<RoadmapTemplateWeekResponse> Weeks);

public sealed record RoadmapTemplateWeekResponse(
    string Name,
    IReadOnlyList<RoadmapTemplateItemResponse> Items,
    [property: JsonIgnore] RoadmapTemplateHomework? Homework = null);

/// <summary>Bài tập của một tuần trong mẫu, chép vào tuần khi dùng mẫu (BR-54).</summary>
public sealed record RoadmapTemplateHomework(
    string BriefMd,
    string? HintStartMd,
    string? HintPitfallMd,
    string? SampleMd,
    IReadOnlyList<RoadmapTemplateCriterion> Criteria);

/// <param name="Item">Số thứ tự bài nên học lại trong cùng tuần, đếm từ 1; null là không gắn bài nào.</param>
public sealed record RoadmapTemplateCriterion(string Title, int? Item);

/// <param name="DescriptionMd">Chỉ chép vào mục học khi dùng mẫu. Không trả ở danh sách mẫu vì trang xem trước không hiện.</param>
public sealed record RoadmapTemplateItemResponse(
    string Title,
    string? ResourceUrl,
    [property: JsonIgnore] string? DescriptionMd);

internal sealed record RoadmapFromTemplateSnapshot(
    string Title,
    string TemplateId,
    int WeekCount,
    int ItemCount);
