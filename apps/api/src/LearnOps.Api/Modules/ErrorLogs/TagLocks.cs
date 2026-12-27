using LearnOps.Api.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace LearnOps.Api.Modules.ErrorLogs;

/// <summary>Tạo tag nếu chưa có rồi khóa, từng tag theo tên tăng dần để không kẹt chéo với request khác và job dọn tag mồ côi (TC-166).</summary>
internal static class TagLocks
{
    private const int MaxTagResolveAttempts = 3;

    public static async Task<List<Guid>> ResolveAndLockTagsAsync(
        this LearnOpsDbContext db, Guid userId, IReadOnlyList<string> sortedTagNames, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var ids = new List<Guid>(sortedTagNames.Count);
        foreach (var name in sortedTagNames)
        {
            Guid? tagId = null;
            for (var attempt = 0; attempt < MaxTagResolveAttempts; attempt++)
            {
                await db.Database.ExecuteSqlRawAsync(
                    """
                    INSERT INTO tags (id, user_id, name, created_at)
                    VALUES (@id, @userId, @name, @now)
                    ON CONFLICT (user_id, name) DO NOTHING
                    """,
                    [
                        new NpgsqlParameter("id", NpgsqlDbType.Uuid) { Value = Guid.CreateVersion7() },
                        new NpgsqlParameter("userId", NpgsqlDbType.Uuid) { Value = userId },
                        new NpgsqlParameter("name", NpgsqlDbType.Varchar) { Value = name },
                        new NpgsqlParameter("now", NpgsqlDbType.TimestampTz) { Value = now.ToUniversalTime() },
                    ],
                    cancellationToken);

                var locked = await db.Database
                    .SqlQuery<Guid>(
                        $"""
                        SELECT id AS "Value"
                        FROM tags
                        WHERE user_id = {userId}
                          AND name = {name}
                        FOR KEY SHARE
                        """)
                    .ToListAsync(cancellationToken);

                if (locked.Count > 0)
                {
                    tagId = locked[0];
                    break;
                }
            }

            if (tagId is null)
            {
                throw new InvalidOperationException("Không thể khóa tag sau 3 lượt thử.");
            }

            ids.Add(tagId.Value);
        }

        return ids;
    }
}
