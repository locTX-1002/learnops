namespace LearnOps.Api.Modules.Platform.Contracts;

/// <param name="UndoClosedBefore">Thao tác xóa trước mốc này chắc chắn đã hết hạn hoàn tác.</param>
public sealed record CleanupTime(DateTimeOffset Now, DateTimeOffset UndoClosedBefore);

/// <summary>
/// Một việc dọn dữ liệu quá hạn của module (BR-36), chỉ job nền đăng ký và chạy (ADR-0006).
/// Phải chạy lại an toàn và không kẹt chéo với API: bỏ qua dòng đang bị khóa, hoặc khóa đúng thứ tự BR-23.
/// </summary>
public interface ICleanupStep
{
    /// <summary>Tên để đọc log, không chứa dữ liệu người dùng.</summary>
    string Name { get; }

    /// <returns>Số dòng đã xóa hoặc xóa trắng.</returns>
    Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default);
}
