using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Thêm, đổi tên và đổi thứ tự tuần trong lộ trình (FR-14, BR-21, BR-23, BR-27).</summary>
public sealed class WeekService(LearnOpsDbContext db, IActivityLog activityLog, TimeProvider time)
{
    public async Task<CreateWeekResult> CreateAsync(
        Guid userId,
        Guid roadmapId,
        string? normalizedName,
        int? requestedPosition,
        int expectedStructureVersion,
        CancellationToken cancellationToken = default)
    {
        var newStructureVersion = expectedStructureVersion + 1;

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        // Khóa dòng lộ trình bằng chính câu UPDATE tăng structure_version để chặn hai thao tác cấu trúc chạy chồng.
        var locked = await db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId && r.StructureVersion == expectedStructureVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.StructureVersion, newStructureVersion), cancellationToken);

        if (locked == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            var currentVersion = await db.Roadmaps.AsNoTracking()
                .Where(r => r.Id == roadmapId && r.UserId == userId)
                .Select(r => (int?)r.StructureVersion)
                .FirstOrDefaultAsync(cancellationToken);

            return currentVersion is null
                ? CreateWeekResult.NotFound()
                : CreateWeekResult.Conflict(currentVersion.Value);
        }

        // Lấy giờ sau khi có khóa để thứ tự updated_at khớp thứ tự commit.
        var now = time.GetUtcNow();
        var weekCount = await db.Weeks
            .Where(w => w.RoadmapId == roadmapId && w.UserId == userId)
            .CountAsync(cancellationToken);

        var targetPosition = requestedPosition ?? (weekCount + 1);
        if (targetPosition > weekCount + 1)
        {
            await tx.RollbackAsync(cancellationToken);
            return CreateWeekResult.PositionOutOfRange();
        }

        if (targetPosition <= weekCount)
        {
            // Đánh số lại bằng một câu SQL để không tăng row_version của các tuần sau (TC-168).
            await db.Weeks
                .Where(w => w.RoadmapId == roadmapId && w.UserId == userId && w.Position >= targetPosition)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(w => w.Position, w => w.Position + 1), cancellationToken);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        var week = new Week
        {
            RoadmapId = roadmapId,
            UserId = userId,
            Position = targetPosition,
            Name = normalizedName,
            RowVersion = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Weeks.Add(week);
        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            week.Id,
            ActivityAction.Created,
            RoadmapId: roadmapId,
            Before: null,
            After: new WeekCreatedSnapshot(week.Position, week.Name),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return CreateWeekResult.Ok(new CreateWeekResponse(
            week.Id,
            week.Position,
            week.Name,
            week.RowVersion,
            newStructureVersion));
    }

    public async Task<RenameWeekResult> RenameAsync(
        Guid userId,
        Guid weekId,
        string? normalizedName,
        int expectedVersion,
        CancellationToken cancellationToken = default)
    {
        // Đọc roadmap_id chưa khóa để biết cần khóa lộ trình nào trước; sau khi khóa phải kiểm lại tuần còn sống.
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return RenameWeekResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        if (await db.LockRoadmapAsync(userId, roadmapId.Value, cancellationToken) is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.NotFound();
        }

        var current = await db.LockWeekAsync(userId, roadmapId.Value, weekId, cancellationToken);
        if (current is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.NotFound();
        }

        // So không đổi gì trước khi so phiên bản để rời ô mà không sửa không báo 409 giả (TC-171).
        if (current.Name == normalizedName)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.Ok(new RenameWeekResponse(weekId, current.Name, current.RowVersion));
        }

        if (current.RowVersion != expectedVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return RenameWeekResult.Conflict(current.RowVersion);
        }

        var now = time.GetUtcNow();
        var nextVersion = expectedVersion + 1;

        var updated = await db.Weeks
            .Where(w => w.Id == weekId && w.RoadmapId == roadmapId.Value && w.UserId == userId && w.RowVersion == expectedVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(w => w.Name, normalizedName)
                .SetProperty(w => w.RowVersion, nextVersion)
                .SetProperty(w => w.UpdatedAt, now), cancellationToken);

        if (updated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            var latestVersion = await db.Weeks.AsNoTracking()
                .Where(w => w.Id == weekId && w.UserId == userId)
                .Select(w => (int?)w.RowVersion)
                .FirstOrDefaultAsync(cancellationToken);

            return latestVersion is null
                ? RenameWeekResult.NotFound()
                : RenameWeekResult.Conflict(latestVersion.Value);
        }

        await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UpdatedAt, now), cancellationToken);

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            weekId,
            ActivityAction.Updated,
            RoadmapId: roadmapId.Value,
            Before: new WeekNameSnapshot(current.Name),
            After: new WeekNameSnapshot(normalizedName),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return RenameWeekResult.Ok(new RenameWeekResponse(weekId, normalizedName, nextVersion));
    }

    public async Task<MoveWeekResult> MoveAsync(
        Guid userId,
        Guid weekId,
        int requestedPosition,
        int expectedStructureVersion,
        CancellationToken cancellationToken = default)
    {
        var roadmapId = await db.Weeks.AsNoTracking()
            .Where(w => w.Id == weekId && w.UserId == userId)
            .Select(w => (Guid?)w.RoadmapId)
            .FirstOrDefaultAsync(cancellationToken);

        if (roadmapId is null)
        {
            return MoveWeekResult.NotFound();
        }

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken);

        var lockedRoadmap = await db.LockRoadmapAsync(userId, roadmapId.Value, cancellationToken);
        if (lockedRoadmap is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.NotFound();
        }

        var currentStructureVersion = lockedRoadmap.StructureVersion;
        var lockedWeeks = await db.LockAllWeeksAsync(userId, roadmapId.Value, cancellationToken);

        var currentWeek = lockedWeeks.FirstOrDefault(w => w.Id == weekId);
        if (currentWeek is null)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.NotFound();
        }

        // Kiểm "không đổi gì" trước khi so phiên bản để trả 200 mà không ghi DB (TC-190c).
        if (currentWeek.Position == requestedPosition)
        {
            var currentOrder = lockedWeeks
                .OrderBy(w => w.Position)
                .ThenBy(w => w.Id)
                .Select(w => new MoveWeekItemDto(w.Id, w.Position))
                .ToList();
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.Ok(new MoveWeekResponse(currentStructureVersion, currentOrder));
        }

        if (currentStructureVersion != expectedStructureVersion)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.Conflict(currentStructureVersion);
        }

        if (requestedPosition > lockedWeeks.Count)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.PositionOutOfRange();
        }

        var currentPos = currentWeek.Position;
        var newStructureVersion = expectedStructureVersion + 1;
        var now = time.GetUtcNow();

        // Đánh số lại chỉ đổi position, không tăng row_version hay đổi updated_at của tuần (TC-180).
        if (requestedPosition < currentPos)
        {
            await db.Weeks
                .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId
                    && w.Id != weekId && w.Position >= requestedPosition && w.Position < currentPos)
                .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, w => w.Position + 1), cancellationToken);
        }
        else
        {
            await db.Weeks
                .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId
                    && w.Id != weekId && w.Position > currentPos && w.Position <= requestedPosition)
                .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, w => w.Position - 1), cancellationToken);
        }

        await db.Weeks
            .Where(w => w.Id == weekId && w.RoadmapId == roadmapId.Value && w.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(w => w.Position, requestedPosition), cancellationToken);

        var roadmapUpdated = await db.Roadmaps
            .Where(r => r.Id == roadmapId.Value && r.UserId == userId && r.StructureVersion == expectedStructureVersion)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.StructureVersion, newStructureVersion)
                .SetProperty(r => r.UpdatedAt, now), cancellationToken);

        if (roadmapUpdated == 0)
        {
            await tx.RollbackAsync(cancellationToken);
            return MoveWeekResult.Conflict(currentStructureVersion);
        }

        activityLog.Record(new ActivityEntry(
            userId,
            ActivityEntityType.Week,
            weekId,
            ActivityAction.Moved,
            RoadmapId: roadmapId.Value,
            Before: new WeekPositionSnapshot(currentPos),
            After: new WeekPositionSnapshot(requestedPosition),
            OccurredAt: now));

        await db.SaveChangesAsync(cancellationToken);
        var updatedOrder = await db.Weeks.AsNoTracking()
            .Where(w => w.RoadmapId == roadmapId.Value && w.UserId == userId)
            .OrderBy(w => w.Position)
            .ThenBy(w => w.Id)
            .Select(w => new MoveWeekItemDto(w.Id, w.Position))
            .ToListAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return MoveWeekResult.Ok(new MoveWeekResponse(newStructureVersion, updatedOrder));
    }
}
