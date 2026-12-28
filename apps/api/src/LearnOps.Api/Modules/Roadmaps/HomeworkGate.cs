using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>
/// Tuần mở khi mọi tuần đứng trước không còn bài tập chưa nộp (BR-50). Tính lúc đọc, không lưu cột riêng,
/// nên đổi thứ tự, xóa hay khôi phục tuần thì tự đúng.
/// </summary>
internal static class HomeworkGate
{
    /// <summary>
    /// Bài tập chưa nộp gần đầu lộ trình nhất đang chặn tuần này; null là tuần mở.
    /// Khi dùng để cho phép ghi thì phải đang giữ khóa lộ trình.
    /// </summary>
    public static Task<Guid?> GetBlockingHomeworkIdAsync(
        this LearnOpsDbContext db, Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken) =>
        db.Homeworks.AsNoTracking()
            .Where(h => h.RoadmapId == roadmapId && h.UserId == userId && h.SubmittedAt == null)
            .Join(db.Weeks, h => h.WeekId, w => w.Id, (h, w) => new { h.Id, w.Position })
            .Where(x => db.Weeks.Any(current => current.Id == weekId && x.Position < current.Position))
            .OrderBy(x => x.Position)
            .Select(x => (Guid?)x.Id)
            .FirstOrDefaultAsync(cancellationToken);

    public static async Task<IReadOnlyDictionary<Guid, WeekHomeworkResponse>> GetWeekHomeworksAsync(
        this LearnOpsDbContext db, Guid userId, Guid[] weekIds, CancellationToken cancellationToken) =>
        await db.Homeworks.AsNoTracking()
            .Where(h => h.UserId == userId && weekIds.Contains(h.WeekId))
            .ToDictionaryAsync(h => h.WeekId, h => new WeekHomeworkResponse(h.Id, h.SubmittedAt != null), cancellationToken);
}
