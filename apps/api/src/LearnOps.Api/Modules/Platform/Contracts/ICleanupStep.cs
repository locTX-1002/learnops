namespace LearnOps.Api.Modules.Platform.Contracts;

/// <param name="UndoClosedBefore">Thao tác xóa trước mốc này chắc chắn đã hết hạn hoàn tác.</param>
public sealed record CleanupTime(DateTimeOffset Now, DateTimeOffset UndoClosedBefore);

/// <summary>
/// Một việc dọn dữ liệu quá hạn của module (BR-36), chỉ job nền đăng ký và chạy (ADR-0006).
/// Phải chạy lại an toàn, và bỏ qua dòng request đang khóa thay vì chờ để không kẹt chéo với API.
/// </summary>
public interface ICleanupStep
{
    /// <summary>Tên để đọc log, không chứa dữ liệu người dùng.</summary>
    string Name { get; }

    /// <returns>Số dòng đã xóa hoặc xóa trắng.</returns>
    Task<int> RunAsync(CleanupTime time, CancellationToken cancellationToken = default);
}
