using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Modules.Roadmaps;

namespace LearnOps.Api.Tests;

/// <summary>Ý chính app tự ghi vào Sổ tay, rút từ bài học (FR-05, không cần Docker).</summary>
public sealed class LessonRecapParserTests
{
    [Fact]
    public void Rut_doan_mo_dau_va_cho_hay_sai_thanh_chu_thuong()
    {
        var recap = LessonRecapParser.Parse("""
            **CRUD** gồm bốn thao tác, xem [tài liệu](https://example.com) và mã `201`.
            Đoạn này còn một dòng nữa.

            # Những chỗ hay sai

            - **Nhận thẳng entity làm body `POST`.** Có thể chèn `Role` (*mass assignment*). Cách sửa: tách DTO.
            - **Hét quá cao:** dùng quãng giọng tự nhiên.
            - **Gọi `chay(**thamSo)` mà không kiểm.** Kết quả 2 * 3 vẫn giữ dấu nhân.
            - **Mở đầu bằng *Where is…?***: nên chào trước.

            **Các bước:**

            - **Không phải chỗ hay sai.** Dòng này nằm ở phần khác.
            """);

        Assert.Equal("CRUD gồm bốn thao tác, xem tài liệu và mã 201. Đoạn này còn một dòng nữa.", recap.Intro);
        Assert.Equal(
            [
                new LessonPitfall("Nhận thẳng entity làm body POST", "Có thể chèn Role (mass assignment). Cách sửa: tách DTO."),
                new LessonPitfall("Hét quá cao", "dùng quãng giọng tự nhiên."),
                new LessonPitfall("Gọi chay(**thamSo) mà không kiểm", "Kết quả 2 * 3 vẫn giữ dấu nhân."),
                new LessonPitfall("Mở đầu bằng Where is…?", "nên chào trước."),
            ],
            recap.Pitfalls);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  \n ")]
    [InlineData("# Đề mục trước\n\nĐoạn sau")]
    [InlineData("- danh sách")]
    [InlineData("```csharp\nvar a = 1;\n```")]
    public void Bai_khong_mo_dau_bang_cau_chu_thi_khong_trich_bua(string? markdown)
    {
        var recap = LessonRecapParser.Parse(markdown);
        Assert.Equal("", recap.Intro);
        Assert.Empty(recap.Pitfalls);
    }

    // Người soạn khóa đổi khuôn bài mà quên bộ rút ý thì đỏ ở đây, không để Sổ tay trống trên web.
    [Theory]
    [InlineData(UiLanguage.Vi)]
    [InlineData(UiLanguage.En)]
    public void Moi_bai_trong_khoa_mau_deu_rut_duoc_y_chinh(UiLanguage language)
    {
        using var json = JsonDocument.Parse(RoadmapTemplateCatalog.ReadEmbeddedJson(language));
        var items = json.RootElement.GetProperty("items").EnumerateArray()
            .SelectMany(t => t.GetProperty("weeks").EnumerateArray())
            .SelectMany(w => w.GetProperty("items").EnumerateArray())
            .ToList();

        Assert.NotEmpty(items);
        Assert.All(items, item =>
        {
            var recap = LessonRecapParser.Parse(item.GetProperty("descriptionMd").GetString());
            Assert.True(recap.Intro.Length >= 40, item.GetProperty("title").GetString());
            Assert.InRange(recap.Pitfalls.Count, 2, 6);
            Assert.All(recap.Pitfalls, p => Assert.True(p.Lead.Length > 0 && !p.Lead.EndsWith('('), p.Lead));
            Assert.Contains(recap.Pitfalls, p => p.Detail.Length > 0);
            Assert.All(recap.Pitfalls, p => Assert.DoesNotMatch(@"^\p{P}*$|^[*:.]", p.Lead + p.Detail));
        });
    }
}
