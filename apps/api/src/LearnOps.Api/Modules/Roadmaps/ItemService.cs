using LearnOps.Api.Data;
using LearnOps.Api.Modules.ErrorLogs.Contracts;
using LearnOps.Api.Modules.Notes.Contracts;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Thêm, sửa, chuyển và xóa mục học, giữ đồng bộ phần trăm và nhật ký trong cùng transaction (FR-03, FR-13, FR-14, BR-21, BR-23).</summary>
public sealed class ItemService(
    LearnOpsDbContext db,
    IActivityLog activityLog,
    INoteItemUnlinker noteUnlinker,
    IErrorLogItemUnlinker errorLogUnlinker,
    TimeProvider time)
{
    public async Task<CreateItemResponse?> CreateAsync(
        Guid userId,
        Guid weekId,
        string normalizedTitle,
        string? descriptionMd,
        string? normalizedUrl,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return null;
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Thứ tự khóa bắt buộc: lộ trình trước rồi mới tới tuần để tránh kẹt chéo với xóa lộ trình/tuần (BR-23).
        var lockedRoadmap = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmap.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var lockedWeek = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM weeks WHERE id = {weekId} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedWeek.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var now = time.GetUtcNow();
        var maxPosition = await db.Items
            .Where(i => i.WeekId == weekId && i.UserId == userId)
            .MaxAsync(i => (int?)i.Position, cancellationToken) ?? 0;

        var item = new Item
        {
            WeekId = weekId,
            RoadmapId = roadmapId.Value,
            UserId = userId,
            Position = maxPosition + 1,
            Title = normalizedTitle,
            DescriptionMd = descriptionMd,
            ResourceUrl = normalizedUrl,
            Status = ItemStatus.Todo,
            CompletedAt = null,
            RowVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Items.Add(item);
        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Item,
            item.Id,
            ActivityAction.Created,
            RoadmapId: roadmapId.Value,
            Before: null,
            After: new ItemCreatedSnapshot(
                weekId,
                item.Position,
                item.Title,
                RoadmapPolicy.FormatItemStatus(item.Status),
                item.ResourceUrl,
                HasDescription: !string.IsNullOrEmpty(descriptionMd)),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        var (weekPercent, roadmapPercent) = await CalculateProgressAsync(userId, roadmapId.Value, weekId, cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new CreateItemResponse(
            item.Id,
            item.Position,
            item.Title,
            RoadmapPolicy.FormatItemStatus(item.Status),
            item.RowVersion,
            NoteCount: 0,
            ErrorLogCount: 0,
            weekPercent,
            roadmapPercent);
    }

    public async Task<UpdateItemResult> UpdateAsync(
        Guid userId,
        Guid itemId,
        UpdateItemPatch patch,
        int expectedVersion,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.UserId == userId)
            .Select(i => (Guid?)i.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return UpdateItemResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var lockedRoadmap = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmap.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return UpdateItemResult.NotFound();
        }

        var currentWeekId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .Select(i => (Guid?)i.WeekId)
            .FirstOrDefaultAsync(cancellationToken);

        if (currentWeekId is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return UpdateItemResult.NotFound();
        }

        var lockedWeek = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM weeks WHERE id = {currentWeekId.Value} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedWeek.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return UpdateItemResult.NotFound();
        }

        // EFCore.NamingConventions ánh xạ record sang cột snake_case trong SqlQuery.
        var lockedItems = await db.Database
            .SqlQuery<LockedItemRow>(
                $"SELECT title, description_md, resource_url, status::text AS status, completed_at, row_version FROM items WHERE id = {itemId} AND week_id = {currentWeekId.Value} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedItems.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return UpdateItemResult.NotFound();
        }

        var current = lockedItems[0];
        if (!RoadmapPolicy.TryParseItemStatus(current.Status, out var currentStatus))
        {
            throw new InvalidOperationException("Trạng thái mục học trong DB không hợp lệ.");
        }

        var nextTitle = patch.Title.HasValue ? patch.Title.Value! : current.Title;
        var nextDescription = patch.DescriptionMd.HasValue ? patch.DescriptionMd.Value : current.DescriptionMd;
        var nextResourceUrl = patch.ResourceUrl.HasValue ? patch.ResourceUrl.Value : current.ResourceUrl;
        var nextStatus = patch.Status.HasValue ? patch.Status.Value : currentStatus;

        var titleChanged = nextTitle != current.Title;
        var descriptionChanged = nextDescription != current.DescriptionMd;
        var resourceUrlChanged = nextResourceUrl != current.ResourceUrl;
        var statusChanged = nextStatus != currentStatus;
        var contentChanged = titleChanged || descriptionChanged || resourceUrlChanged;

        // So sau chuẩn hóa trước khi kiểm version để gửi lại đúng giá trị cũ không báo 409 giả (TC-171).
        if (!contentChanged && !statusChanged)
        {
            var (sameWeekPercent, sameRoadmapPercent) =
                await CalculateProgressAsync(userId, roadmapId.Value, currentWeekId.Value, cancellationToken);
            await tx.RollbackAsync(cancellationToken);
            return UpdateItemResult.Ok(new UpdateItemResponse(
                itemId,
                RoadmapPolicy.FormatItemStatus(currentStatus),
                current.RowVersion,
                sameWeekPercent,
                sameRoadmapPercent));
        }

        if (current.RowVersion != expectedVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return UpdateItemResult.Conflict(current.RowVersion);
        }

        var now = time.GetUtcNow();
        // Chỉ ghi completed_at khi chuyển từ trạng thái khác sang done; gửi lại done giữ ngày cũ.
        var nextCompletedAt = (currentStatus, nextStatus) switch
        {
            (not ItemStatus.Done, ItemStatus.Done) => now,
            (ItemStatus.Done, ItemStatus.Done) => current.CompletedAt,
            (_, not ItemStatus.Done) => (DateTimeOffset?)null,
        };

        var nextVersion = expectedVersion + 1;
        var updated = await db.Items
            .Where(i => i.Id == itemId && i.WeekId == currentWeekId.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId && i.RowVersion == expectedVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.Title, nextTitle)
                .SetProperty(i => i.DescriptionMd, nextDescription)
                .SetProperty(i => i.ResourceUrl, nextResourceUrl)
                .SetProperty(i => i.Status, nextStatus)
                .SetProperty(i => i.CompletedAt, nextCompletedAt)
                .SetProperty(i => i.RowVersion, nextVersion)
                .SetProperty(i => i.UpdatedAt, now), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            var latestVersion = await db.Items.AsNoTracking()
                .Where(i => i.Id == itemId && i.UserId == userId)
                .Select(i => (int?)i.RowVersion)
                .FirstOrDefaultAsync(cancellationToken);

            return latestVersion is null
                ? UpdateItemResult.NotFound()
                : UpdateItemResult.Conflict(latestVersion.Value);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        if (contentChanged)
        {
            var before = new Dictionary<string, object?>();
            var after = new Dictionary<string, object?>();
            if (titleChanged)
            {
                before["title"] = current.Title;
                after["title"] = nextTitle;
            }

            if (descriptionChanged)
            {
                // Không chép nội dung markdown vào nhật ký hoạt động.
                before["descriptionChanged"] = true;
                after["descriptionChanged"] = true;
            }

            if (resourceUrlChanged)
            {
                before["resourceUrl"] = current.ResourceUrl;
                after["resourceUrl"] = nextResourceUrl;
            }

            activityLog.Record(new ActivityEntry(
                userId,
                ActivityEntityType.Item,
                itemId,
                ActivityAction.Updated,
                RoadmapId: roadmapId.Value,
                Before: before,
                After: after,
                OccurredAt: now));
        }

        if (statusChanged)
        {
            activityLog.Record(new ActivityEntry(
                userId,
                ActivityEntityType.Item,
                itemId,
                ActivityAction.StatusChanged,
                RoadmapId: roadmapId.Value,
                Before: new ItemStatusSnapshot(RoadmapPolicy.FormatItemStatus(currentStatus)),
                After: new ItemStatusSnapshot(RoadmapPolicy.FormatItemStatus(nextStatus)),
                OccurredAt: now));
        }

        await db.SaveChangesAsync(cancellationToken);
        var (weekPercent, roadmapPercent) = await CalculateProgressAsync(userId, roadmapId.Value, currentWeekId.Value, cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return UpdateItemResult.Ok(new UpdateItemResponse(
            itemId,
            RoadmapPolicy.FormatItemStatus(nextStatus),
            nextVersion,
            weekPercent,
            roadmapPercent));
    }

    public async Task<MoveItemResult> MoveAsync(
        Guid userId,
        Guid itemId,
        Guid? requestedTargetWeekId,
        int requestedPosition,
        int expectedVersion,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.UserId == userId)
            .Select(i => (Guid?)i.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return MoveItemResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa lộ trình FOR NO KEY UPDATE trước rồi mới đọc lại tuần của mục để không kẹt chéo (BR-23).
        var lockedRoadmap = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmap.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        var sourceWeekId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .Select(i => (Guid?)i.WeekId)
            .FirstOrDefaultAsync(cancellationToken);

        if (sourceWeekId is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        var targetWeekId = requestedTargetWeekId ?? sourceWeekId.Value;
        var sameWeek = targetWeekId == sourceWeekId.Value;
        var weekIdsToLock = sameWeek
            ? [sourceWeekId.Value]
            : new[] { sourceWeekId.Value, targetWeekId };

        // Khóa tuần nguồn và tuần đích theo id tăng dần để chặn kẹt chéo khi chuyển ngược chiều (TC-179).
        var lockedWeekIds = await db.Database
            .SqlQueryRaw<Guid>(
                """
                SELECT id AS "Value"
                FROM weeks
                WHERE id = ANY(@ids)
                  AND roadmap_id = @roadmapId
                  AND user_id = @userId
                  AND deleted_at IS NULL
                ORDER BY id
                FOR UPDATE
                """,
                new NpgsqlParameter("ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = weekIdsToLock },
                new NpgsqlParameter("roadmapId", NpgsqlDbType.Uuid) { Value = roadmapId.Value },
                new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId })
            .ToListAsync(cancellationToken);

        if (!lockedWeekIds.Contains(sourceWeekId.Value))
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        var lockedItems = await db.Database
            .SqlQuery<LockedItemMoveRow>(
                $"SELECT week_id, position, row_version FROM items WHERE id = {itemId} AND week_id = {sourceWeekId.Value} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedItems.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.NotFound();
        }

        var current = lockedItems[0];
        // Kiểm "không đổi gì" trước khi so phiên bản để trả 200 mà không ghi DB (TC-190b).
        if (sameWeek && current.Position == requestedPosition)
        {
            var samePercent = await CalculateWeekPercentAsync(userId, roadmapId.Value, sourceWeekId.Value, cancellationToken) ?? 0;
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.Ok(new MoveItemResponse(
                itemId,
                sourceWeekId.Value,
                current.Position,
                current.RowVersion,
                samePercent,
                samePercent));
        }

        if (current.RowVersion != expectedVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.Conflict(current.RowVersion);
        }

        if (!sameWeek && !lockedWeekIds.Contains(targetWeekId))
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.InvalidTargetWeek();
        }

        var targetCount = await db.Items
            .Where(i => i.WeekId == targetWeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .CountAsync(cancellationToken);

        var maxPosition = sameWeek ? targetCount : targetCount + 1;
        if (requestedPosition > maxPosition)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.PositionOutOfRange();
        }

        var now = time.GetUtcNow();
        var nextVersion = expectedVersion + 1;

        // Đánh số lại chỉ đổi position, không tăng row_version và không đổi updated_at của mục khác (TC-178).
        if (sameWeek)
        {
            if (requestedPosition < current.Position)
            {
                await db.Items
                    .Where(i => i.WeekId == sourceWeekId.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId
                        && i.Id != itemId && i.Position >= requestedPosition && i.Position < current.Position)
                    .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position + 1), cancellationToken);
            }
            else
            {
                await db.Items
                    .Where(i => i.WeekId == sourceWeekId.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId
                        && i.Id != itemId && i.Position > current.Position && i.Position <= requestedPosition)
                    .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position - 1), cancellationToken);
            }
        }
        else
        {
            await db.Items
                .Where(i => i.WeekId == sourceWeekId.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId
                    && i.Position > current.Position)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position - 1), cancellationToken);

            await db.Items
                .Where(i => i.WeekId == targetWeekId && i.RoadmapId == roadmapId.Value && i.UserId == userId
                    && i.Position >= requestedPosition)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position + 1), cancellationToken);
        }

        // Tự tay chuyển mục thì xóa trắng dữ liệu chờ hoàn tác từ lần xóa tuần trước.
        var updated = await db.Items
            .Where(i => i.Id == itemId && i.WeekId == sourceWeekId.Value && i.RoadmapId == roadmapId.Value
                && i.UserId == userId && i.RowVersion == expectedVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.WeekId, targetWeekId)
                .SetProperty(i => i.Position, requestedPosition)
                .SetProperty(i => i.RowVersion, nextVersion)
                .SetProperty(i => i.UpdatedAt, now)
                .SetProperty(i => i.MovedBatchId, (Guid?)null)
                .SetProperty(i => i.PrevWeekId, (Guid?)null)
                .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveItemResult.Conflict(current.RowVersion);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Item,
            itemId,
            ActivityAction.Moved,
            RoadmapId: roadmapId.Value,
            Before: new ItemPositionSnapshot(sourceWeekId.Value, current.Position),
            After: new ItemPositionSnapshot(targetWeekId, requestedPosition),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);

        int? sourceWeekPercent;
        int targetWeekPercent;
        if (sameWeek)
        {
            targetWeekPercent = await CalculateWeekPercentAsync(userId, roadmapId.Value, targetWeekId, cancellationToken) ?? 0;
            sourceWeekPercent = targetWeekPercent;
        }
        else
        {
            sourceWeekPercent = await CalculateWeekPercentAsync(userId, roadmapId.Value, sourceWeekId.Value, cancellationToken);
            targetWeekPercent = await CalculateWeekPercentAsync(userId, roadmapId.Value, targetWeekId, cancellationToken) ?? 0;
        }

        await tx.CommitAsync(cancellationToken);

        return MoveItemResult.Ok(new MoveItemResponse(
            itemId,
            targetWeekId,
            requestedPosition,
            nextVersion,
            sourceWeekPercent,
            targetWeekPercent));
    }

    public async Task<DeleteItemResponse?> DeleteAsync(
        Guid userId,
        Guid itemId,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.UserId == userId)
            .Select(i => (Guid?)i.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return null;
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var lockedRoadmap = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM roadmaps WHERE id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR NO KEY UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedRoadmap.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var weekId = await db.Items.AsNoTracking()
            .Where(i => i.Id == itemId && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .Select(i => (Guid?)i.WeekId)
            .FirstOrDefaultAsync(cancellationToken);

        if (weekId is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var lockedWeek = await db.Database
            .SqlQuery<Guid>(
                $"SELECT id AS \"Value\" FROM weeks WHERE id = {weekId.Value} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedWeek.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var lockedItemPositions = await db.Database
            .SqlQuery<int>(
                $"SELECT position AS \"Value\" FROM items WHERE id = {itemId} AND week_id = {weekId.Value} AND roadmap_id = {roadmapId.Value} AND user_id = {userId} AND deleted_at IS NULL FOR UPDATE")
            .ToListAsync(cancellationToken);

        if (lockedItemPositions.Count == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        var deletedPosition = lockedItemPositions[0];
        var now = time.GetUtcNow();
        var batchId = Guid.CreateVersion7();

        var deleted = await db.Items
            .Where(i => i.Id == itemId && i.WeekId == weekId.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(i => i.DeletedAt, now)
                .SetProperty(i => i.DeletedBatchId, batchId)
                .SetProperty(i => i.MovedBatchId, (Guid?)null)
                .SetProperty(i => i.PrevWeekId, (Guid?)null)
                .SetProperty(i => i.PrevPosition, (int?)null), cancellationToken);

        if (deleted == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return null;
        }

        // Đánh số lại các mục sau không tăng row_version và không đổi updated_at.
        await db.Items
            .Where(i => i.WeekId == weekId.Value && i.RoadmapId == roadmapId.Value && i.UserId == userId
                && i.Position > deletedPosition)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Position, i => i.Position - 1), cancellationToken);

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        // Xóa mềm mục trước, gỡ liên kết ghi chú/lỗi sau trong cùng transaction và cùng mã lô (TC-14, TC-163).
        var unlinkedNotes = await noteUnlinker.UnlinkItemsAsync(userId, [itemId], batchId, now, cancellationToken);
        var unlinkedErrorLogs = await errorLogUnlinker.UnlinkItemsAsync(userId, [itemId], batchId, now, cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Item,
            itemId,
            ActivityAction.Deleted,
            RoadmapId: roadmapId.Value,
            Before: null,
            After: new DeleteBatchSnapshot(batchId),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        var (weekPercent, roadmapPercent) = await CalculateNullableProgressAsync(userId, roadmapId.Value, weekId.Value, cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new DeleteItemResponse(
            batchId,
            now.AddSeconds(RoadmapPolicy.UndoWindowSeconds),
            unlinkedNotes,
            unlinkedErrorLogs,
            weekPercent,
            roadmapPercent);
    }

    private async Task<int?> CalculateWeekPercentAsync(
        Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken)
    {
        var stats = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId && i.WeekId == weekId && i.UserId == userId)
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Total = g.Count(),
                Done = g.Count(i => i.Status == ItemStatus.Done),
            })
            .FirstOrDefaultAsync(cancellationToken);

        return RoadmapProgress.CalculatePercent(stats?.Done ?? 0, stats?.Total ?? 0);
    }

    private async Task<(int? WeekPercent, int? RoadmapPercent)> CalculateNullableProgressAsync(
        Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken)
    {
        var stats = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId && i.UserId == userId
                && db.Weeks.Any(w => w.Id == i.WeekId))
            .GroupBy(_ => 1)
            .Select(g => new
            {
                RoadmapTotal = g.Count(),
                RoadmapDone = g.Count(i => i.Status == ItemStatus.Done),
                WeekTotal = g.Count(i => i.WeekId == weekId),
                WeekDone = g.Count(i => i.WeekId == weekId && i.Status == ItemStatus.Done),
            })
            .FirstOrDefaultAsync(cancellationToken);

        var weekPercent = RoadmapProgress.CalculatePercent(stats?.WeekDone ?? 0, stats?.WeekTotal ?? 0);
        var roadmapPercent = RoadmapProgress.CalculatePercent(stats?.RoadmapDone ?? 0, stats?.RoadmapTotal ?? 0);
        return (weekPercent, roadmapPercent);
    }

    private async Task<(int WeekPercent, int RoadmapPercent)> CalculateProgressAsync(
        Guid userId, Guid roadmapId, Guid weekId, CancellationToken cancellationToken)
    {
        var stats = await db.Items.AsNoTracking()
            .Where(i => i.RoadmapId == roadmapId && i.UserId == userId
                && db.Weeks.Any(w => w.Id == i.WeekId))
            .GroupBy(_ => 1)
            .Select(g => new
            {
                RoadmapTotal = g.Count(),
                RoadmapDone = g.Count(i => i.Status == ItemStatus.Done),
                WeekTotal = g.Count(i => i.WeekId == weekId),
                WeekDone = g.Count(i => i.WeekId == weekId && i.Status == ItemStatus.Done),
            })
            .FirstOrDefaultAsync(cancellationToken);

        var weekPercent = RoadmapProgress.CalculatePercent(stats?.WeekDone ?? 0, stats?.WeekTotal ?? 0) ?? 0;
        var roadmapPercent = RoadmapProgress.CalculatePercent(stats?.RoadmapDone ?? 0, stats?.RoadmapTotal ?? 0) ?? 0;
        return (weekPercent, roadmapPercent);
    }

    private sealed record LockedItemMoveRow(Guid WeekId, int Position, int RowVersion);

    private sealed record LockedItemRow(
        string Title,
        string? DescriptionMd,
        string? ResourceUrl,
        string Status,
        DateTimeOffset? CompletedAt,
        int RowVersion);
}
