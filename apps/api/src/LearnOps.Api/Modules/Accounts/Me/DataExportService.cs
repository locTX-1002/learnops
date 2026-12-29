using System.IO.Compression;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace LearnOps.Api.Modules.Accounts.Me;

public sealed record DataExportResult(
    FileStream? ArchiveStream,
    string? FileName,
    DateTimeOffset? NextExportAt,
    int? RetryAfterSeconds)
{
    public bool Succeeded => ArchiveStream is not null;
}

/// <summary>Tạo gói .zip chứa toàn bộ dữ liệu đang hoạt động của người dùng, giới hạn 1 lần/ngày UTC+7 (FR-15, BR-28).</summary>
public sealed class DataExportService(
    LearnOpsDbContext db,
    IEnumerable<IUserDataExportSource> exportSources,
    TimeProvider time)
{
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public async Task<DataExportResult> ExportAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var vietnamNow = now.ToOffset(VietnamOffset);
        var exportDate = DateOnly.FromDateTime(vietnamNow.DateTime);
        var nextExportAt = new DateTimeOffset(exportDate.AddDays(1).ToDateTime(TimeOnly.MinValue), VietnamOffset).ToUniversalTime();
        var retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((nextExportAt - now).TotalSeconds));

        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new
            {
                u.Id,
                u.Email,
                u.DisplayName,
                u.UiLanguage,
                u.UiTheme,
                u.DailyGoal,
                u.CreatedAt,
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (user is null)
        {
            return new DataExportResult(null, null, null, null);
        }

        // Khóa hạn mức 1 lần/ngày bằng unique index (user_id, export_date) trước khi tạo archive.
        var record = new DataExport
        {
            UserId = userId,
            ExportDate = exportDate,
            Status = "completed",
            CreatedAt = now,
        };
        db.DataExports.Add(record);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.Entry(record).State = EntityState.Detached;
            return new DataExportResult(null, null, nextExportAt, retryAfterSeconds);
        }

        // Ghi vào file tạm tự xóa khi đóng stream để tránh giữ cả file .zip trong RAM (BR-28).
        var tempPath = Path.Combine(Path.GetTempPath(), $"learnops-export-{Guid.NewGuid():N}.zip");
        FileStream? stream = null;
        try
        {
            stream = new FileStream(
                tempPath,
                FileMode.CreateNew,
                FileAccess.ReadWrite,
                FileShare.None,
                bufferSize: 16 * 1024,
                FileOptions.DeleteOnClose | FileOptions.Asynchronous);

            using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
            {
                var accountJson = JsonSerializer.Serialize(
                    new
                    {
                        user.Id,
                        user.Email,
                        user.DisplayName,
                        UiLanguage = UserPreferences.FormatLanguage(user.UiLanguage),
                        UiTheme = UserPreferences.FormatTheme(user.UiTheme),
                        user.DailyGoal,
                        user.CreatedAt,
                        ExportedAt = now,
                    },
                    JsonOptions);
                await WriteEntryAsync(archive, "account.json", accountJson, cancellationToken);

                // Gọi tuần tự vì các export source dùng chung DbContext scoped của request.
                foreach (var source in exportSources)
                {
                    var entries = await source.ExportAsync(userId, cancellationToken);
                    foreach (var entry in entries)
                    {
                        await WriteEntryAsync(archive, entry.Path, entry.Content, cancellationToken);
                    }
                }
            }

            stream.Position = 0;
            return new DataExportResult(stream, $"learnops-export-{exportDate:yyyy-MM-dd}.zip", null, null);
        }
        catch
        {
            if (stream is not null)
            {
                await stream.DisposeAsync();
            }

            // Hoàn trả lượt xuất nếu tạo file thất bại trước khi trả cho người dùng.
            await db.DataExports.Where(e => e.Id == record.Id).ExecuteDeleteAsync(CancellationToken.None);
            throw;
        }
    }

    private static async Task WriteEntryAsync(ZipArchive archive, string path, string content, CancellationToken cancellationToken)
    {
        var entry = archive.CreateEntry(path, CompressionLevel.Fastest);
        await using var entryStream = entry.Open();
        var bytes = Encoding.UTF8.GetBytes(content);
        await entryStream.WriteAsync(bytes, cancellationToken);
    }
}
