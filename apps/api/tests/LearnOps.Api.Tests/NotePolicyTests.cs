using System.Text;
using LearnOps.Api.Modules.Notes;

namespace LearnOps.Api.Tests;

// FR-05, BR-25, BR-34, TC-90, TC-172, TC-173.
public sealed class NotePolicyTests
{
    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   \t\r\n  ", null)]
    [InlineData("\0", null)]
    [InlineData("  \0  ", null)]
    [InlineData("  Docker\0 Notes  ", "Docker Notes")]
    public void NormalizeTitle_bo_NUL_cat_khoang_trang_va_rong_tra_null(string? raw, string? expected)
    {
        // Đổi bỏ lọc \0, bỏ Trim hoặc lưu chuỗi rỗng thay vì null thì đỏ.
        Assert.Equal(expected, NotePolicy.NormalizeTitle(raw));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   ", null)]
    [InlineData("\0", null)]
    [InlineData("  dock\0er  ", "docker")]
    public void NormalizeQuery_bo_NUL_cat_khoang_trang_va_rong_tra_null(string? raw, string? expected)
    {
        // Đổi bỏ lọc \0 hoặc không trả null khi chỉ có khoảng trắng thì đỏ.
        Assert.Equal(expected, NotePolicy.NormalizeQuery(raw));
    }

    [Fact]
    public void GetTotalUtf8Bytes_dem_byte_UTF8_khong_dem_ky_tu()
    {
        // Đổi sang đếm string.Length thay vì byte UTF-8 thì đỏ.
        Assert.Equal(2, NotePolicy.GetTotalUtf8Bytes(null, "á"));
        Assert.Equal(4, NotePolicy.GetTotalUtf8Bytes(null, "😀"));
        Assert.Equal(204_800, NotePolicy.GetTotalUtf8Bytes(new string('á', 50), new string('x', 204_700)));
        Assert.Equal(204_801, NotePolicy.GetTotalUtf8Bytes(new string('á', 50), new string('x', 204_701)));
        Assert.Equal(204_800, Encoding.UTF8.GetByteCount(new string('á', 102_400)));
    }

    [Fact]
    public void TruncateSafe_khong_lam_vo_cap_surrogate_emoji_tai_moc_cat()
    {
        // Đổi sang Substring(0, maxLength) thuần làm tách đôi emoji tạo lone surrogate thì đỏ.
        var text = new string('a', 199) + "😀" + "bcdef";
        var cut = NotePolicy.TruncateSafe(text, 200);

        Assert.Equal(199, cut.Length);
        Assert.False(char.IsHighSurrogate(cut[^1]));
        Assert.Equal(new string('a', 199), cut);

        var exact = new string('a', 198) + "😀" + "bcdef";
        Assert.Equal(new string('a', 198) + "😀", NotePolicy.TruncateSafe(exact, 200));
    }

    [Fact]
    public void TC90_BuildDisplayTitle_va_BuildListPreview_xu_ly_markdown_dong_trong_va_180KB()
    {
        // Đổi bỏ lọc markdown, không bỏ dòng trống đầu hoặc không giới hạn 200 ký tự thì đỏ.
        var fromMarkdown = NotePolicy.BuildListPreview(null, "\n\n  # Tiêu đề Markdown\nNội dung **đậm** [tài liệu](https://example.com) `code`\n");
        Assert.Equal("Tiêu đề Markdown", fromMarkdown.DisplayTitle);
        Assert.False(fromMarkdown.HasTitle);
        Assert.Equal("Nội dung đậm tài liệu code", fromMarkdown.Excerpt);

        var withTitle = NotePolicy.BuildListPreview("Docker", "## Cài đặt\n- Bật **WSL 2**");
        Assert.Equal("Docker", withTitle.DisplayTitle);
        Assert.True(withTitle.HasTitle);
        Assert.Equal("Cài đặt Bật WSL 2", withTitle.Excerpt);

        var empty = NotePolicy.BuildListPreview(null, "   \r\n\t\n");
        Assert.Equal("", empty.DisplayTitle);
        Assert.False(empty.HasTitle);
        Assert.Equal("", empty.Excerpt);

        var onlyOneLine = NotePolicy.BuildListPreview(null, "# Một dòng duy nhất");
        Assert.Equal("Một dòng duy nhất", onlyOneLine.DisplayTitle);
        Assert.False(onlyOneLine.HasTitle);
        Assert.Equal("", onlyOneLine.Excerpt);

        var longLine = new string('x', 180 * 1024);
        var fromLong = NotePolicy.BuildListPreview(null, longLine);
        Assert.Equal(200, fromLong.DisplayTitle.Length);
        Assert.False(fromLong.HasTitle);
        Assert.Equal(fromLong.DisplayTitle, NotePolicy.BuildDisplayTitle(null, longLine));
    }

    [Fact]
    public void BuildDisplayTitle_bo_dau_code_fence_blockquote_list_va_gach_ngang()
    {
        // Đổi không bỏ ký hiệu markdown đầu dòng thì displayTitle dính ký tự định dạng và đỏ.
        var preview = NotePolicy.BuildListPreview(null, "```\n---\n> Trích dẫn\n- [x] Mục cần nhớ\n```");
        Assert.Equal("Trích dẫn", preview.DisplayTitle);
        Assert.False(preview.HasTitle);
        Assert.Equal("Mục cần nhớ", preview.Excerpt);
    }

    [Fact]
    public void EncodeCursor_va_TryDecodeCursor_giu_du_micro_giay_va_tu_choi_con_tro_hong()
    {
        // Đổi làm mất micro giây hoặc bỏ kiểm tra khoảng thời gian/độ dài con trỏ thì đỏ.
        var id = Guid.Parse("01950000-0000-7000-8000-000000000042");
        var time = new DateTimeOffset(2026, 12, 25, 10, 20, 30, TimeSpan.Zero).AddTicks(1234560);
        var encoded = NotePolicy.EncodeCursor(time, id);

        Assert.True(NotePolicy.TryDecodeCursor(encoded, out var decoded));
        Assert.Equal(time, decoded.UpdatedAt);
        Assert.Equal(id, decoded.Id);

        Assert.False(NotePolicy.TryDecodeCursor("", out _));
        Assert.False(NotePolicy.TryDecodeCursor("not-base64!!!", out _));
        Assert.False(NotePolicy.TryDecodeCursor(new string('a', 257), out _));

        // JSON thiếu trường hoặc thời điểm ngoài khoảng [1970, 2999].
        var outOfRangeLow = Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"u\":\"1969-12-31T23:59:59.000000Z\",\"i\":\"01950000-0000-7000-8000-000000000042\"}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var outOfRangeHigh = Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"u\":\"3000-01-01T00:00:00.000000Z\",\"i\":\"01950000-0000-7000-8000-000000000042\"}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var badGuid = Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"u\":\"2026-12-25T10:00:00.000000Z\",\"i\":\"khong-phai-uuid\"}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var missingField = Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"u\":\"2026-12-25T10:00:00.000000Z\"}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

        Assert.False(NotePolicy.TryDecodeCursor(outOfRangeLow, out _));
        Assert.False(NotePolicy.TryDecodeCursor(outOfRangeHigh, out _));
        Assert.False(NotePolicy.TryDecodeCursor(badGuid, out _));
        Assert.False(NotePolicy.TryDecodeCursor(missingField, out _));
    }
}
