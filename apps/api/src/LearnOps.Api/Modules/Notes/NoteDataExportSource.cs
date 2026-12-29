using System.Globalization;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;
using Microsoft.EntityFrameworkCore;

namespace LearnOps.Api.Modules.Notes;

/// <summary>Xuất danh mục và file Markdown cho các ghi chú đang hoạt động của đúng chủ sở hữu (FR-15).</summary>
public sealed class NoteDataExportSource(LearnOpsDbContext db) : IUserDataExportSource
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public async Task<IReadOnlyList<ExportArchiveEntry>> ExportAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var notes = await db.Notes.AsNoTracking()
            .Where(n => n.UserId == userId)
            .OrderByDescending(n => n.UpdatedAt)
            .ThenByDescending(n => n.Id)
            .Select(n => new
            {
                n.Id,
                n.ItemId,
                n.Title,
                n.ContentMd,
                n.RowVersion,
                n.CreatedAt,
                n.UpdatedAt,
            })
            .ToListAsync(cancellationToken);

        var entries = new List<ExportArchiveEntry>(notes.Count + 1);
        var index = new List<object>(notes.Count);

        foreach (var note in notes)
        {
            // Lấy phần đuôi ngẫu nhiên: 8 ký tự đầu của UUID v7 là thời gian, ghi chú tạo gần nhau sẽ trùng tên file.
            var shortId = note.Id.ToString("N")[^8..];
            var slug = MakeSafeSlug(note.Title);
            var fileName = string.IsNullOrEmpty(slug) ? $"note-{shortId}.md" : $"{slug}-{shortId}.md";
            var path = $"notes/{fileName}";
            entries.Add(new ExportArchiveEntry(path, note.ContentMd));
            index.Add(new
            {
                note.Id,
                note.ItemId,
                note.Title,
                File = path,
                Version = note.RowVersion,
                note.CreatedAt,
                note.UpdatedAt,
            });
        }

        entries.Insert(0, new ExportArchiveEntry("notes/index.json", JsonSerializer.Serialize(index, JsonOptions)));
        return entries;
    }

    private static string MakeSafeSlug(string? title)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return "";
        }

        var builder = new StringBuilder(Math.Min(title.Length, 48));
        var lastWasDash = false;
        foreach (var ch in title.Trim().ToLowerInvariant().Replace('đ', 'd').Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (builder.Length >= 48)
            {
                break;
            }

            if (ch is (>= 'a' and <= 'z') or (>= '0' and <= '9'))
            {
                builder.Append(ch);
                lastWasDash = false;
            }
            else if (!lastWasDash && builder.Length > 0)
            {
                builder.Append('-');
                lastWasDash = true;
            }
        }

        return builder.ToString().Trim('-');
    }
}
