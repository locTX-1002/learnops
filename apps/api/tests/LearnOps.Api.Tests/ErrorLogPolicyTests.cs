using System.Text;
using LearnOps.Api.Modules.ErrorLogs;

namespace LearnOps.Api.Tests;

// FR-04, BR-25, BR-31, BR-35, TC-21b, TC-182, TC-183, TC-191.
public sealed class ErrorLogPolicyTests
{
    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   \t\r\n  ", null)]
    [InlineData("\0", null)]
    [InlineData("  \0  ", null)]
    [InlineData("  FK\0 lỗi migrate  ", "FK lỗi migrate")]
    public void NormalizeSymptom_bo_NUL_cat_khoang_trang_va_rong_tra_null(string? raw, string? expected)
    {
        Assert.Equal(expected, ErrorLogPolicy.NormalizeSymptom(raw));
    }

    [Fact]
    public void NormalizeMarkdown_giu_nguyen_byte_doi_rong_thanh_null_va_chan_NUL()
    {
        Assert.Null(ErrorLogPolicy.NormalizeMarkdown(null, out var nullFlag1));
        Assert.False(nullFlag1);

        Assert.Null(ErrorLogPolicy.NormalizeMarkdown("", out var nullFlag2));
        Assert.False(nullFlag2);

        const string raw = "<script>alert(1)</script>\r\n\tDòng có emoji 😀   ";
        var kept = ErrorLogPolicy.NormalizeMarkdown(raw, out var nullFlag3);
        Assert.False(nullFlag3);
        Assert.Equal(Encoding.UTF8.GetBytes(raw), Encoding.UTF8.GetBytes(kept!));

        Assert.Null(ErrorLogPolicy.NormalizeMarkdown("có \0 ở giữa", out var nullFlag4));
        Assert.True(nullFlag4);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   \t  ", null)]
    [InlineData("\0", null)]
    [InlineData("  EF-Core\0  ", "ef-core")]
    [InlineData("  Đọc\0Sách  ", "đọcsách")]
    public void NormalizeTag_bo_NUL_trim_va_chuyen_chu_thuong(string? raw, string? expected)
    {
        Assert.Equal(expected, ErrorLogPolicy.NormalizeTag(raw));
    }

    [Fact]
    public void NormalizeTags_chuan_hoa_gop_trung_sap_xep_va_kiem_moc_bien_10_11_30_31()
    {
        var mixed = ErrorLogPolicy.NormalizeTags([" Docker ", "docker", "", "   ", "\0", null, "EF-Core", "ef-core"]);
        Assert.False(mixed.TooMany);
        Assert.False(mixed.TooLong);
        Assert.Equal(["docker", "ef-core"], mixed.Tags);

        var tenDistinct = Enumerable.Range(1, 10).Select(i => $"tag-{i}").ToArray();
        var ok10 = ErrorLogPolicy.NormalizeTags(tenDistinct);
        Assert.False(ok10.TooMany);
        Assert.False(ok10.TooLong);
        Assert.Equal(10, ok10.Tags.Count);

        // 12 phần tử đầu vào nhưng gộp trùng còn đúng 10 tag -> phải hợp lệ.
        var twelveDedupTo10 = tenDistinct.Concat([" TAG-1 ", "TAG-2\0"]).ToArray();
        var ok12Dedup = ErrorLogPolicy.NormalizeTags(twelveDedupTo10);
        Assert.False(ok12Dedup.TooMany);
        Assert.False(ok12Dedup.TooLong);
        Assert.Equal(10, ok12Dedup.Tags.Count);

        var elevenDistinct = Enumerable.Range(1, 11).Select(i => $"tag-{i}").ToArray();
        var reject11 = ErrorLogPolicy.NormalizeTags(elevenDistinct);
        Assert.True(reject11.TooMany);

        // Tag 30 ký tự sau khi bỏ NUL và trim (chuỗi gốc 35 ký tự) -> phải hợp lệ.
        var len30Padded = "  " + new string('a', 15) + "\0" + new string('b', 15) + "  ";
        var ok30 = ErrorLogPolicy.NormalizeTags([len30Padded]);
        Assert.False(ok30.TooMany);
        Assert.False(ok30.TooLong);
        Assert.Equal(30, Assert.Single(ok30.Tags).Length);

        var reject31 = ErrorLogPolicy.NormalizeTags([new string('a', 31)]);
        Assert.True(reject31.TooLong);
    }

    [Fact]
    public void GetTotalUtf8Bytes_dem_byte_UTF8_qua_ca_ba_truong()
    {
        // 50 'á' = 100 byte UTF-8.
        var symptom = new string('á', 50);
        var rootCause = new string('a', 100_000);
        var fixExact = new string('b', 104_700);
        var fixOver = new string('b', 104_701);

        Assert.Equal(204_800, ErrorLogPolicy.GetTotalUtf8Bytes(symptom, rootCause, fixExact));
        Assert.Equal(204_801, ErrorLogPolicy.GetTotalUtf8Bytes(symptom, rootCause, fixOver));
        Assert.Equal(4, ErrorLogPolicy.GetTotalUtf8Bytes("😀", null, null));
    }

    [Fact]
    public void TruncateSymptom_khong_cat_doi_emoji_tai_moc_200()
    {
        var exact200 = new string('a', 200);
        var over201 = new string('a', 201);
        var splitBoundary = new string('a', 199) + "😀" + "bcdef";
        var intactBoundary = new string('a', 198) + "😀" + "bcdef";

        Assert.Equal(exact200, ErrorLogPolicy.TruncateSymptom(exact200));
        Assert.Equal(exact200, ErrorLogPolicy.TruncateSymptom(over201));

        var cut = ErrorLogPolicy.TruncateSymptom(splitBoundary);
        Assert.Equal(199, cut.Length);
        Assert.False(char.IsHighSurrogate(cut[^1]));
        Assert.Equal(new string('a', 199), cut);

        Assert.Equal(new string('a', 198) + "😀", ErrorLogPolicy.TruncateSymptom(intactBoundary));
    }

    [Theory]
    [InlineData("ef", "ef")]
    [InlineData("ef_", @"ef\_")]
    [InlineData("100%", @"100\%")]
    [InlineData(@"a\b", @"a\\b")]
    [InlineData(@"a\%_b", @"a\\\%\_b")]
    public void EscapeLikePrefix_thoat_backslash_phan_tram_va_gach_duoi(string input, string expected)
    {
        Assert.Equal(expected, ErrorLogPolicy.EscapeLikePrefix(input));
    }

    [Fact]
    public void HasSameTags_so_theo_tap_hop_khong_phu_thuoc_thu_tu()
    {
        // Collation en-x-icu của Postgres 18 xếp ef_a, ef-core, efa; Ordinal của C# xếp ef-core, ef_a, efa.
        Assert.True(ErrorLogPolicy.HasSameTags(["ef_a", "ef-core", "efa"], ["ef-core", "ef_a", "efa"]));
        Assert.False(ErrorLogPolicy.HasSameTags(["ef_a", "ef-core", "efa"], ["ef-core", "ef_a"]));
        Assert.False(ErrorLogPolicy.HasSameTags(["ef_a", "ef-core"], ["ef-core", "ef_a", "efa"]));
        Assert.False(ErrorLogPolicy.HasSameTags(["ef_a", "ef-core", "efa"], ["ef-core", "ef_a", "efb"]));
        Assert.True(ErrorLogPolicy.HasSameTags([], []));
    }
}
