using System.Text.Json.Serialization;

namespace LearnOps.Api.Modules.Roadmaps;

public sealed record CreateRoadmapFromTemplateRequest(string? TemplateId);

public sealed record RoadmapTemplateListResponse(IReadOnlyList<RoadmapTemplateResponse> Items);

public sealed record RoadmapTemplateResponse(
    string Id,
    string Title,
    string Description,
    string Category,
    string Level,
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
/// <param name="PlayKey">Mã màn chơi chép vào mục học khi dùng mẫu (BR-60).</param>
public sealed record RoadmapTemplateItemResponse(
    string Title,
    string? ResourceUrl,
    [property: JsonIgnore] string? DescriptionMd,
    [property: JsonIgnore] string? PlayKey = null);

/// <summary>Nội dung một bài của khóa mẫu để xem thử, không tạo lộ trình (FR-18).</summary>
/// <param name="Number">Số thứ tự bài trong cả khóa, đếm từ 1.</param>
public sealed record RoadmapTemplateLessonResponse(
    string TemplateId,
    string TemplateTitle,
    int Number,
    int ItemCount,
    int WeekPosition,
    string WeekName,
    string Title,
    string? DescriptionMd,
    string? ResourceUrl);

internal sealed record RoadmapFromTemplateSnapshot(
    string Title,
    string TemplateId,
    int WeekCount,
    int ItemCount);
