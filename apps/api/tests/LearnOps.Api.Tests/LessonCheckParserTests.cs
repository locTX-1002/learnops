using LearnOps.Api.Modules.Roadmaps;

namespace LearnOps.Api.Tests;

// FR-20, BR-64: kiểm thử đơn vị parser mục "Thử nhanh" / "Quick check" (không cần Docker).
public sealed class LessonCheckParserTests
{
    private const string ViLesson = """
        User story nói ai cần gì và để làm gì.

        # Thử nhanh

        1. Tiêu chí nào kiểm được: (a) "App phải an toàn", (b) "Sai mật khẩu 5 lần thì khóa đăng nhập 15 phút"?
        2. "Là bạn đọc, tôi muốn có API `POST /loans`" sai ở đâu?
        3. Vì sao tình huống bị từ chối nên có dòng "không có phiếu mượn mới"?

        **Đáp án:**

        1. Câu (b). Nó có số lần và số phút, nên hai người cùng kiểm sẽ ra cùng kết quả.
        2. API là cách làm. Bạn đọc cần mượn được sách, còn làm bằng API nào là việc của bạn.
        3. Vì app có thể hiện đúng thông báo lỗi mà vẫn lưu dữ liệu. Phải kiểm cả hai.

        **Video:** [How to Write Acceptance Criteria](https://www.youtube.com/watch?v=YLyjnhiDFno) (7 phút, tiếng Anh)

        **Đọc thêm:**

        - [Acceptance criteria](https://www.atlassian.com/work-management/project-management/acceptance-criteria)
        """;

    private const string EnLesson = """
        An ADR records one technical decision and its reason.

        # Quick check

        1. What is missing from "We chose PostgreSQL because it's the best"?
        2. Six months later you switch databases. What do you do with the old ADR?
        3. Which one deserves an ADR: (a) a new button colour, (b) how users sign in?

        **Answers:**

        1. The context and an option to compare with. Best for what, and compared with which?
        2. Keep its content, write a new ADR, then mark the old one as superseded.
        3. (b). Changing how users sign in later takes a lot of work and touches many parts.

        **Video:** [Lesson 55 - Architecture Decision Records](https://www.youtube.com/watch?v=LMBqGPLvonU) (10 minutes)

        **Read more:**

        - [MADR](https://adr.github.io/madr/)
        """;

    [Fact]
    public void Tach_dung_3_cau_tieng_viet_va_khong_nuot_video_hay_doc_them()
    {
        var entries = LessonCheckParser.Parse(ViLesson);

        Assert.Equal(3, entries.Count);
        Assert.Equal(["1", "2", "3"], entries.Select(e => e.Key).ToArray());
        Assert.Equal("Tiêu chí nào kiểm được: (a) \"App phải an toàn\", (b) \"Sai mật khẩu 5 lần thì khóa đăng nhập 15 phút\"?", entries[0].Prompt);
        Assert.Equal("Câu (b). Nó có số lần và số phút, nên hai người cùng kiểm sẽ ra cùng kết quả.", entries[0].Answer);
        Assert.Equal("Vì app có thể hiện đúng thông báo lỗi mà vẫn lưu dữ liệu. Phải kiểm cả hai.", entries[2].Answer);
        Assert.DoesNotContain("Video:", entries[2].Answer, StringComparison.Ordinal);
        Assert.DoesNotContain("Đọc thêm:", entries[2].Answer, StringComparison.Ordinal);
    }

    [Fact]
    public void Tach_dung_3_cau_tieng_anh_va_khong_nuot_video_hay_read_more()
    {
        var entries = LessonCheckParser.Parse(EnLesson);

        Assert.Equal(3, entries.Count);
        Assert.Equal(["1", "2", "3"], entries.Select(e => e.Key).ToArray());
        Assert.Equal("What is missing from \"We chose PostgreSQL because it's the best\"?", entries[0].Prompt);
        Assert.Equal("(b). Changing how users sign in later takes a lot of work and touches many parts.", entries[2].Answer);
        Assert.DoesNotContain("Video:", entries[2].Answer, StringComparison.Ordinal);
        Assert.DoesNotContain("Read more:", entries[2].Answer, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   \r\n  ")]
    [InlineData("# Bài không có thử nhanh\n\nNội dung thường.")]
    [InlineData("```markdown\n# Thử nhanh\n\n1. Câu giả\n\n**Đáp án:**\n\n1. Đáp án giả\n```")]
    public void Khong_co_muc_thu_nhanh_tra_rong(string? markdown)
    {
        Assert.Empty(LessonCheckParser.Parse(markdown));
    }

    [Fact]
    public void Thieu_phan_dap_an_hoac_thieu_dap_an_mot_cau_thi_bo()
    {
        const string noAnswerSection = """
            # Thử nhanh

            1. Câu 1?
            2. Câu 2?
            """;
        Assert.Empty(LessonCheckParser.Parse(noAnswerSection));

        const string missingOneAnswer = """
            # Thử nhanh

            1. Câu 1?
            2. Câu 2?
            3. Câu 3?

            **Đáp án:**

            1. Trả lời 1.
            3. Trả lời 3.
            """;
        var entries = LessonCheckParser.Parse(missingOneAnswer);
        Assert.Equal(["1", "3"], entries.Select(e => e.Key).ToArray());
        Assert.Equal("Trả lời 1.", entries[0].Answer);
        Assert.Equal("Trả lời 3.", entries[1].Answer);
    }

    [Fact]
    public void Xu_ly_dung_xuong_dong_crlf_va_khong_giu_ky_tu_cr()
    {
        var crlf = ViLesson.Replace("\r\n", "\n", StringComparison.Ordinal).Replace("\n", "\r\n", StringComparison.Ordinal);
        var entries = LessonCheckParser.Parse(crlf);

        Assert.Equal(3, entries.Count);
        Assert.All(entries, e =>
        {
            Assert.DoesNotContain('\r', e.Prompt);
            Assert.DoesNotContain('\r', e.Answer);
        });
        Assert.Equal(LessonCheckParser.Parse(ViLesson), entries);
    }

    [Fact]
    public void Giu_nguyen_khoi_code_ben_trong_cau_hoi_va_dap_an()
    {
        const string withCode = """
            # Thử nhanh

            1. Đoạn mã sau in ra gì?

            ```csharp
            # region demo
            Console.WriteLine("2. không phải câu mới");
            // **Đáp án:** giả trong code
            ```

            2. Vì sao cần kiểm tra null?

            **Đáp án:**

            1. Nó in ra:

            ```text
            2. không phải câu mới
            ```

            2. Để tránh lỗi chạy chương trình.
            """;

        var entries = LessonCheckParser.Parse(withCode);

        Assert.Equal(2, entries.Count);
        Assert.Equal(["1", "2"], entries.Select(e => e.Key).ToArray());
        Assert.Contains("```csharp", entries[0].Prompt, StringComparison.Ordinal);
        Assert.Contains("# region demo", entries[0].Prompt, StringComparison.Ordinal);
        Assert.Contains("**Đáp án:** giả trong code", entries[0].Prompt, StringComparison.Ordinal);
        Assert.Contains("```text", entries[0].Answer, StringComparison.Ordinal);
        Assert.Contains("2. không phải câu mới", entries[0].Answer, StringComparison.Ordinal);
        Assert.Equal("Vì sao cần kiểm tra null?", entries[1].Prompt);
        Assert.Equal("Để tránh lỗi chạy chương trình.", entries[1].Answer);
    }

    [Fact]
    public void Muc_thu_nhanh_nam_o_cuoi_bai_van_tach_dung()
    {
        const string atEndWithoutTrailingNewline = "# Giới thiệu\n\nNội dung bài.\n\n# Thử nhanh\n\n1. Câu A?\n2. Câu B?\n\n**Đáp án:**\n\n1. Đáp án A.\n2. Đáp án B.";
        var withTrailingNewline = atEndWithoutTrailingNewline + "\n";

        foreach (var markdown in new[] { atEndWithoutTrailingNewline, withTrailingNewline })
        {
            var entries = LessonCheckParser.Parse(markdown);
            Assert.Equal(2, entries.Count);
            Assert.Equal(["1", "2"], entries.Select(e => e.Key).ToArray());
            Assert.Equal("Câu A?", entries[0].Prompt);
            Assert.Equal("Đáp án A.", entries[0].Answer);
            Assert.Equal("Câu B?", entries[1].Prompt);
            Assert.Equal("Đáp án B.", entries[1].Answer);
        }
    }
}
