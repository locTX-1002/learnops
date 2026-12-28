namespace LearnOps.Api.Modules.Platform.Contracts;

/// <summary>Một mục (file JSON hoặc Markdown) trong gói .zip xuất toàn bộ dữ liệu người dùng (FR-15).</summary>
public sealed record ExportArchiveEntry(string Path, string Content);

/// <summary>Mỗi module dữ liệu cung cấp phần dữ liệu đang hoạt động của đúng userId để đóng gói .zip.</summary>
public interface IUserDataExportSource
{
    Task<IReadOnlyList<ExportArchiveEntry>> ExportAsync(Guid userId, CancellationToken cancellationToken = default);
}
