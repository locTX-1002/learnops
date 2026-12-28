using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Đọc chi tiết mục học kèm ghi chú và bản ghi lỗi gắn vào (FR-03, FR-04, TC-170).</summary>
public sealed class ItemDetailService(
    LearnOpsDbContext db,
    IItemNotesReader notesReader,
    IItemErrorLogsReader errorLogsReader)
{
    public async Task<ItemDetailResponse?> GetDetailAsync(
        Guid userId, Guid itemId, CancellationToken cancellationToken = default)
    {
        // Query filter tự bỏ item/week/roadmap đã xóa; Join tường minh đảm bảo mục thuộc tuần và lộ trình còn sống.
        var item = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.UserId == userId
                && db.Weeks.Any(w => w.Id == i.WeekId)
                && db.Roadmaps.Any(r => r.Id == i.RoadmapId))
            .Select(i => new
            {
                i.Id,
                i.WeekId,
                i.RoadmapId,
                i.Title,
                i.DescriptionMd,
                i.ResourceUrl,
                i.Status,
                i.RowVersion,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (item is null)
        {
            return null;
        }

        var blockingHomeworkId = await db.GetBlockingHomeworkIdAsync(userId, item.RoadmapId, item.WeekId, cancellationToken);

        // Gọi tuần tự vì hai reader dùng chung DbContext scoped của request.
        var notes = await notesReader.ListByItemAsync(userId, itemId, cancellationToken);
        var errorLogs = await errorLogsReader.ListByItemAsync(userId, itemId, cancellationToken);

        return new ItemDetailResponse(
            item.Id,
            item.WeekId,
            item.RoadmapId,
            item.Title,
            item.DescriptionMd,
            item.ResourceUrl,
            RoadmapPolicy.FormatItemStatus(item.Status),
            item.RowVersion,
            blockingHomeworkId,
            notes.Select(n => new ItemNoteResponse(n.Id, n.DisplayTitle)).ToList(),
            errorLogs.Select(e => new ItemErrorLogResponse(e.Id, e.Symptom)).ToList());
    }
}
