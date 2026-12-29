using System.Collections.Concurrent;
using System.Data.Common;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Common;
using LearnOps.Api.Common.Http;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace LearnOps.Api.Tests;

// FR-11, NFR-02, NFR-07, BR-15, TC-53 (phần API).
public sealed class MeTests : IClassFixture<MeTests.MeHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);
    private const string Password = "Strong@2026-Me-Password";

    private readonly DatabaseFixture _database;
    private readonly MeHost _host;

    public MeTests(MeHost host, DatabaseFixture database)
    {
        _host = host;
        _database = database;
        // Đặt lại đồng hồ dùng chung trước mỗi test để kết quả không phụ thuộc thứ tự chạy.
        _host.Clock.SetUtcNow(BaseTime);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public void UserPreferences_dinh_dang_du_gia_tri_enum_va_chan_gia_tri_ngoai_pham_vi()
    {
        Assert.Equal("vi", UserPreferences.FormatLanguage(UiLanguage.Vi));
        Assert.Equal("en", UserPreferences.FormatLanguage(UiLanguage.En));
        Assert.Throws<ArgumentOutOfRangeException>(() => UserPreferences.FormatLanguage((UiLanguage)99));

        Assert.Equal("light", UserPreferences.FormatTheme(UiTheme.Light));
        Assert.Equal("dark", UserPreferences.FormatTheme(UiTheme.Dark));
        Assert.Equal("system", UserPreferences.FormatTheme(UiTheme.System));
        Assert.Throws<ArgumentOutOfRangeException>(() => UserPreferences.FormatTheme((UiTheme)99));
    }

    [Fact]
    public async Task TC247_Patch_dailyGoal_chap_nhan_1_den_3_va_tu_choi_0_va_4()
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var user = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.Dark, initialUpdatedAt, "An");
        var session = await LoginAsync(user.Email);

        foreach (var bad in new[] { 0, 4, -1 })
        {
            using var badVi = await PatchPreferencesAsync(session.AccessToken, $"{{\"dailyGoal\":{bad}}}", acceptLanguage: "vi");
            var bodyVi = await ProblemAssert.IsAsync(badVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal(
                "Mục tiêu ngày chỉ nhận 1, 2 hoặc 3.",
                Assert.Single(bodyVi.GetProperty("errors").GetProperty("dailyGoal").EnumerateArray()).GetString());

            using var badEn = await PatchPreferencesAsync(session.AccessToken, $"{{\"dailyGoal\":{bad}}}", acceptLanguage: "en");
            var bodyEn = await ProblemAssert.IsAsync(badEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal(
                "Daily goal must be 1, 2, or 3.",
                Assert.Single(bodyEn.GetProperty("errors").GetProperty("dailyGoal").EnumerateArray()).GetString());
        }

        await using (var db = _database.CreateContext())
        {
            var unchanged = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal((short)1, unchanged.DailyGoal);
            Assert.Equal(UiTheme.Dark, unchanged.UiTheme);
            Assert.Equal(initialUpdatedAt, unchanged.UpdatedAt);
        }

        foreach (var goal in new[] { 2, 3, 1 })
        {
            using var ok = await PatchPreferencesAsync(session.AccessToken, $"{{\"dailyGoal\":{goal}}}");
            Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);

            using var me = await GetMeAsync(session.AccessToken);
            Assert.Equal(HttpStatusCode.OK, me.StatusCode);
            var body = await me.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(goal, body.GetProperty("dailyGoal").GetInt32());
            Assert.Equal("dark", body.GetProperty("uiTheme").GetString());
        }
    }

    // Đổi trường trả về của GET /api/me (thiếu/thừa trường, sai chữ thường, lộ user khác) thì đỏ.
    [Fact]
    public async Task Get_me_tra_200_du_va_chi_5_truong_theo_spec_dung_du_lieu_cua_A()
    {
        var userA = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-2), "An");
        var userB = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.Dark, BaseTime.AddDays(-1), "Bình");

        var tokensA = await LoginAsync(userA.Email);
        var tokensB = await LoginAsync(userB.Email);

        using (var resA = await GetMeAsync(tokensA.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, resA.StatusCode);
            var body = await resA.Content.ReadFromJsonAsync<JsonElement>(Ct);
            var names = body.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal).ToArray();
            Assert.Equal(["createdAt", "dailyGoal", "deletionDueAt", "displayName", "email", "id", "status", "uiLanguage", "uiTheme"], names);
            Assert.Equal(userA.Id, body.GetProperty("id").GetGuid());
            Assert.Equal(userA.Email, body.GetProperty("email").GetString());
            Assert.Equal("An", body.GetProperty("displayName").GetString());
            Assert.Equal("vi", body.GetProperty("uiLanguage").GetString());
            Assert.Equal("system", body.GetProperty("uiTheme").GetString());
            Assert.Equal(1, body.GetProperty("dailyGoal").GetInt32());
            Assert.Equal(BaseTime.AddDays(-2), body.GetProperty("createdAt").GetDateTimeOffset());
        }

        using (var resB = await GetMeAsync(tokensB.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, resB.StatusCode);
            var body = await resB.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(userB.Id, body.GetProperty("id").GetGuid());
            Assert.Equal(userB.Email, body.GetProperty("email").GetString());
            Assert.Equal("Bình", body.GetProperty("displayName").GetString());
            Assert.Equal("en", body.GetProperty("uiLanguage").GetString());
            Assert.Equal("dark", body.GetProperty("uiTheme").GetString());
            Assert.Equal(BaseTime.AddDays(-1), body.GetProperty("createdAt").GetDateTimeOffset());
        }

        await using var db = _database.CreateContext();
        var dbA = await db.Users.AsNoTracking().SingleAsync(u => u.Id == userA.Id, Ct);
        Assert.Equal(UiLanguage.Vi, dbA.UiLanguage);
        Assert.Equal(UiTheme.System, dbA.UiTheme);
        var dbB = await db.Users.AsNoTracking().SingleAsync(u => u.Id == userB.Id, Ct);
        Assert.Equal(UiLanguage.En, dbB.UiLanguage);
        Assert.Equal(UiTheme.Dark, dbB.UiTheme);
    }

    // Đổi việc lưu ui_language vào tài khoản hoặc không đọc lại từ DB ở phiên mới thì đỏ.
    [Fact]
    public async Task TC53_A_doi_sang_en_roi_dang_nhap_o_phien_khac_tra_en()
    {
        var user = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-1));
        var session1 = await LoginAsync(user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var patch = await PatchPreferencesAsync(session1.AccessToken, "{\"uiLanguage\":\"en\"}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patch.StatusCode);
            Assert.Empty(await patch.Content.ReadAsByteArrayAsync(Ct));
        }

        await using (var db = _database.CreateContext())
        {
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(UiLanguage.En, updated.UiLanguage);
            Assert.Equal(UiTheme.System, updated.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(1), updated.UpdatedAt);
        }

        // Đăng nhập ở máy khác (phiên mới) phải nhận đúng ngôn ngữ đã lưu.
        using var login2 = await PostLoginAsync(user.Email);
        Assert.Equal(HttpStatusCode.OK, login2.StatusCode);
        var login2Body = await login2.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("en", login2Body.GetProperty("user").GetProperty("uiLanguage").GetString());
        var accessToken2 = login2Body.GetProperty("accessToken").GetString()!;

        using var me2 = await GetMeAsync(accessToken2);
        Assert.Equal(HttpStatusCode.OK, me2.StatusCode);
        var me2Body = await me2.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("en", me2Body.GetProperty("uiLanguage").GetString());
        Assert.Equal("system", me2Body.GetProperty("uiTheme").GetString());
    }

    // Đổi ánh xạ một giá trị hợp lệ của uiLanguage hoặc uiTheme (vi/en, light/dark/system) thì đỏ.
    [Fact]
    public async Task Patch_moi_gia_tri_hop_le_cua_hai_truong_tra_204_va_luu_dung_DB()
    {
        var user = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-1));
        var session = await LoginAsync(user.Email);

        var cases = new (string Json, UiLanguage ExpectedLang, string LangText, UiTheme ExpectedTheme, string ThemeText)[]
        {
            ("{\"uiLanguage\":\"en\",\"uiTheme\":\"light\"}", UiLanguage.En, "en", UiTheme.Light, "light"),
            ("{\"uiLanguage\":\"vi\",\"uiTheme\":\"dark\"}", UiLanguage.Vi, "vi", UiTheme.Dark, "dark"),
            ("{\"uiLanguage\":\"en\",\"uiTheme\":\"system\"}", UiLanguage.En, "en", UiTheme.System, "system"),
        };

        for (var i = 0; i < cases.Length; i++)
        {
            var expectedTime = BaseTime.AddMinutes(i + 1);
            _host.Clock.SetUtcNow(expectedTime);

            using (var patch = await PatchPreferencesAsync(session.AccessToken, cases[i].Json))
            {
                Assert.Equal(HttpStatusCode.NoContent, patch.StatusCode);
                Assert.Empty(await patch.Content.ReadAsByteArrayAsync(Ct));
            }

            await using (var db = _database.CreateContext())
            {
                var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
                Assert.Equal(cases[i].ExpectedLang, updated.UiLanguage);
                Assert.Equal(cases[i].ExpectedTheme, updated.UiTheme);
                Assert.Equal(expectedTime, updated.UpdatedAt);
            }

            using var me = await GetMeAsync(session.AccessToken);
            Assert.Equal(HttpStatusCode.OK, me.StatusCode);
            var body = await me.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(cases[i].LangText, body.GetProperty("uiLanguage").GetString());
            Assert.Equal(cases[i].ThemeText, body.GetProperty("uiTheme").GetString());
        }
    }

    // Đổi partial UPDATE thành ghi đè cả trường không gửi (vd bằng giá trị mặc định) thì đỏ.
    [Fact]
    public async Task Patch_chi_gui_mot_truong_tra_204_khong_doi_truong_kia()
    {
        // Khởi tạo khác giá trị mặc định (Vi, System) để bắt lỗi ghi đè bằng mặc định.
        var user = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.Dark, BaseTime.AddDays(-1));
        var session = await LoginAsync(user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var patchTheme = await PatchPreferencesAsync(session.AccessToken, "{\"uiTheme\":\"light\"}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patchTheme.StatusCode);
        }

        await using (var db = _database.CreateContext())
        {
            var u = await db.Users.AsNoTracking().SingleAsync(x => x.Id == user.Id, Ct);
            Assert.Equal(UiLanguage.En, u.UiLanguage);
            Assert.Equal(UiTheme.Light, u.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(1), u.UpdatedAt);
        }

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var patchLang = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":\"vi\"}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patchLang.StatusCode);
        }

        await using (var db = _database.CreateContext())
        {
            var u = await db.Users.AsNoTracking().SingleAsync(x => x.Id == user.Id, Ct);
            Assert.Equal(UiLanguage.Vi, u.UiLanguage);
            Assert.Equal(UiTheme.Light, u.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(2), u.UpdatedAt);
        }

        // Gửi tường minh null cho uiTheme coi như không gửi trường đó.
        _host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        using (var patchNull = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":\"en\",\"uiTheme\":null}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patchNull.StatusCode);
        }

        await using (var db = _database.CreateContext())
        {
            var u = await db.Users.AsNoTracking().SingleAsync(x => x.Id == user.Id, Ct);
            Assert.Equal(UiLanguage.En, u.UiLanguage);
            Assert.Equal(UiTheme.Light, u.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(3), u.UpdatedAt);
        }
    }

    // Cho phép body {} hoặc cả hai trường đều null đi qua hoặc vẫn ghi DB, hoặc thiếu câu lỗi vi/en, thì đỏ.
    [Fact]
    public async Task Patch_body_rong_hoac_ca_hai_null_tra_400_DB_khong_doi()
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var user = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.Dark, initialUpdatedAt);
        var session = await LoginAsync(user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(5));
        using (var emptyVi = await PatchPreferencesAsync(session.AccessToken, "{}", acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(emptyVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Dữ liệu không hợp lệ", body.GetProperty("title").GetString());
            Assert.Equal("Cần gửi ít nhất một trong displayName, uiLanguage, uiTheme hoặc dailyGoal.", Assert.Single(body.GetProperty("errors").GetProperty("preferences").EnumerateArray()).GetString());
        }

        using (var emptyEn = await PatchPreferencesAsync(session.AccessToken, "{}", acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(emptyEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Invalid data", body.GetProperty("title").GetString());
            Assert.Equal("Provide at least one of displayName, uiLanguage, uiTheme, or dailyGoal.", Assert.Single(body.GetProperty("errors").GetProperty("preferences").EnumerateArray()).GetString());
        }

        using (var bothNull = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":null,\"uiTheme\":null}"))
        {
            var body = await ProblemAssert.IsAsync(bothNull, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("preferences", out _));
        }

        await using var db = _database.CreateContext();
        var after = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(UiLanguage.En, after.UiLanguage);
        Assert.Equal(UiTheme.Dark, after.UiTheme);
        Assert.Equal(initialUpdatedAt, after.UpdatedAt);
    }

    // Dùng Enum.TryParse, bỏ phân biệt hoa/thường, cho qua chuỗi rỗng/\0 hoặc ghi trường đúng khi trường kia sai thì đỏ.
    [Fact]
    public async Task Patch_gia_tri_ngoai_danh_sach_hoac_mot_truong_sai_tra_400_dung_truong_DB_khong_doi()
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var user = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.Dark, initialUpdatedAt);
        var session = await LoginAsync(user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(5));
        using (var frVi = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":\"fr\"}", acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(frVi, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("uiLanguage").EnumerateArray().Select(x => x.GetString()).ToArray();
            Assert.Contains("Chỉ nhận vi hoặc en.", messages);
        }

        using (var frEn = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":\"fr\"}", acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(frEn, HttpStatusCode.BadRequest, "validation_failed");
            var messages = body.GetProperty("errors").GetProperty("uiLanguage").EnumerateArray().Select(x => x.GetString()).ToArray();
            Assert.Contains("Only vi or en is accepted.", messages);
        }

        using (var themeVi = await PatchPreferencesAsync(session.AccessToken, "{\"uiTheme\":\"neon\"}", acceptLanguage: "vi"))
        {
            var body = await ProblemAssert.IsAsync(themeVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Chỉ nhận light, dark hoặc system.", Assert.Single(body.GetProperty("errors").GetProperty("uiTheme").EnumerateArray()).GetString());
        }

        using (var themeEn = await PatchPreferencesAsync(session.AccessToken, "{\"uiTheme\":\"neon\"}", acceptLanguage: "en"))
        {
            var body = await ProblemAssert.IsAsync(themeEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Only light, dark, or system is accepted.", Assert.Single(body.GetProperty("errors").GetProperty("uiTheme").EnumerateArray()).GetString());
        }

        var invalidCases = new (string Json, string[] ExpectedFields, string[] AbsentFields)[]
        {
            ("{\"uiLanguage\":\"0\"}", ["uiLanguage"], ["uiTheme"]),
            ("{\"uiTheme\":\"0\"}", ["uiTheme"], ["uiLanguage"]),
            ("{\"uiLanguage\":\"\"}", ["uiLanguage"], ["uiTheme"]),
            ("{\"uiTheme\":\"\"}", ["uiTheme"], ["uiLanguage"]),
            ("{\"uiLanguage\":\"VI\"}", ["uiLanguage"], ["uiTheme"]),
            ("{\"uiTheme\":\"Dark\"}", ["uiTheme"], ["uiLanguage"]),
            ("{\"uiLanguage\":\" en \"}", ["uiLanguage"], ["uiTheme"]),
            ("{\"uiLanguage\":\"vi\\u0000\"}", ["uiLanguage"], ["uiTheme"]),
            ("{\"uiTheme\":\"light\\u0000\"}", ["uiTheme"], ["uiLanguage"]),
            ("{\"uiLanguage\":\"vi\",\"uiTheme\":\"neon\"}", ["uiTheme"], ["uiLanguage"]),
            ("{\"uiLanguage\":\"fr\",\"uiTheme\":\"light\"}", ["uiLanguage"], ["uiTheme"]),
            ("{\"uiLanguage\":\"fr\",\"uiTheme\":\"0\"}", ["uiLanguage", "uiTheme"], []),
        };

        foreach (var (json, expectedFields, absentFields) in invalidCases)
        {
            using var res = await PatchPreferencesAsync(session.AccessToken, json);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            var errors = body.GetProperty("errors");
            foreach (var field in expectedFields)
            {
                Assert.True(errors.TryGetProperty(field, out var msgs), $"Thiếu lỗi ở trường {field} cho payload {json}");
                Assert.NotEmpty(msgs.EnumerateArray());
            }

            foreach (var field in absentFields)
            {
                Assert.False(errors.TryGetProperty(field, out _), $"Không được báo lỗi ở trường {field} cho payload {json}");
            }
        }

        await using var db = _database.CreateContext();
        var after = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(UiLanguage.En, after.UiLanguage);
        Assert.Equal(UiTheme.Dark, after.UiTheme);
        Assert.Equal(initialUpdatedAt, after.UpdatedAt);
    }

    // Để body sai kiểu, JSON hỏng hoặc chỉ có trường lạ trả 500/204, hoặc ghi DB, thì đỏ.
    [Theory]
    [InlineData("{\"uiLanguage\":0}")]
    [InlineData("{\"uiLanguage\":[]}")]
    [InlineData("{\"uiTheme\":{}}")]
    [InlineData("{\"uiTheme\":true}")]
    [InlineData("{\"unknown\":\"en\"}")]
    [InlineData("[]")]
    [InlineData("null")]
    [InlineData("{")]
    [InlineData("")]
    public async Task Patch_body_sai_kieu_hoac_hong_tra_400_DB_khong_doi(string json)
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var user = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.Dark, initialUpdatedAt);
        var session = await LoginAsync(user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var res = await PatchPreferencesAsync(session.AccessToken, json))
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
        }

        await using var db = _database.CreateContext();
        var after = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(UiLanguage.En, after.UiLanguage);
        Assert.Equal(UiTheme.Dark, after.UiTheme);
        Assert.Equal(initialUpdatedAt, after.UpdatedAt);
    }

    // Bỏ lọc user_id trong UPDATE hoặc đọc user_id từ body request thì đỏ.
    [Fact]
    public async Task A_doi_cai_dat_khong_anh_huong_cai_dat_cua_B()
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var userA = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, initialUpdatedAt);
        var userB = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, initialUpdatedAt);

        var sessionA = await LoginAsync(userA.Email);
        var sessionB = await LoginAsync(userB.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(3));
        var payloadWithForgedUserId = JsonSerializer.Serialize(new
        {
            userId = userB.Id,
            uiLanguage = "en",
            uiTheme = "dark",
        });

        using (var patchA = await PatchPreferencesAsync(sessionA.AccessToken, payloadWithForgedUserId))
        {
            Assert.Equal(HttpStatusCode.NoContent, patchA.StatusCode);
        }

        await using (var db = _database.CreateContext())
        {
            var dbA = await db.Users.AsNoTracking().SingleAsync(u => u.Id == userA.Id, Ct);
            Assert.Equal(UiLanguage.En, dbA.UiLanguage);
            Assert.Equal(UiTheme.Dark, dbA.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(3), dbA.UpdatedAt);

            var dbB = await db.Users.AsNoTracking().SingleAsync(u => u.Id == userB.Id, Ct);
            Assert.Equal(UiLanguage.Vi, dbB.UiLanguage);
            Assert.Equal(UiTheme.System, dbB.UiTheme);
            Assert.Equal(initialUpdatedAt, dbB.UpdatedAt);
        }

        using var meB = await GetMeAsync(sessionB.AccessToken);
        Assert.Equal(HttpStatusCode.OK, meB.StatusCode);
        var bodyB = await meB.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("vi", bodyB.GetProperty("uiLanguage").GetString());
        Assert.Equal("system", bodyB.GetProperty("uiTheme").GetString());
    }

    // Nếu hai request đồng thời ghi đè cả cột không gửi thì mất một thay đổi và đỏ.
    [Fact]
    public async Task Hai_request_dong_thoi_doi_hai_truong_khac_nhau_giu_ca_hai_thay_doi()
    {
        var user = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-1));
        var interceptor = new TwoUpdateBarrierInterceptor();
        await using var customHost = CreateCustomHost(_database.ApiConnectionString, interceptor);

        using var client = CreateBffClient(customHost);
        var session = await LoginWithClientAsync(client, user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        interceptor.Armed = true;

        var taskLang = PatchPreferencesWithClientAsync(client, session.AccessToken, "{\"uiLanguage\":\"en\"}");
        var taskTheme = PatchPreferencesWithClientAsync(client, session.AccessToken, "{\"uiTheme\":\"dark\"}");
        var responses = await Task.WhenAll(taskLang, taskTheme);
        using var resLang = responses[0];
        using var resTheme = responses[1];

        Assert.True(interceptor.ObservedConcurrentUpdates);
        Assert.Equal(HttpStatusCode.NoContent, resLang.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, resTheme.StatusCode);

        var sqls = interceptor.RecordedSql.ToArray();
        Assert.Equal(2, sqls.Length);
        Assert.Contains(sqls, sql =>
        {
            var setClause = ExtractSetClause(sql);
            return setClause.Contains("ui_language", StringComparison.OrdinalIgnoreCase)
                && !setClause.Contains("ui_theme", StringComparison.OrdinalIgnoreCase);
        });
        Assert.Contains(sqls, sql =>
        {
            var setClause = ExtractSetClause(sql);
            return setClause.Contains("ui_theme", StringComparison.OrdinalIgnoreCase)
                && !setClause.Contains("ui_language", StringComparison.OrdinalIgnoreCase);
        });

        await using (var db = _database.CreateContext())
        {
            var after = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(UiLanguage.En, after.UiLanguage);
            Assert.Equal(UiTheme.Dark, after.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(1), after.UpdatedAt);
        }

        using var me = await GetMeWithClientAsync(client, session.AccessToken);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var body = await me.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("en", body.GetProperty("uiLanguage").GetString());
        Assert.Equal("dark", body.GetProperty("uiTheme").GetString());
    }

    // Bỏ RequireAuthorization, bỏ kiểm thu hồi phiên hoặc bỏ kiểm khóa nội bộ thì đỏ.
    [Fact]
    public async Task Thieu_bearer_hoac_phien_da_thu_hoi_tra_401_o_ca_hai_API()
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var user = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, initialUpdatedAt);
        var session1 = await LoginAsync(user.Email);

        // Thiếu Authorization header.
        await ProblemAssert.IsAsync(await GetMeAsync(accessToken: null), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await PatchPreferencesAsync(accessToken: null, "{\"uiLanguage\":\"en\"}"), HttpStatusCode.Unauthorized, "unauthenticated");

        // Sai khóa nội bộ.
        using (var wrongKeyClient = _host.Api.CreateClient())
        {
            wrongKeyClient.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, "sai-khoa");
            wrongKeyClient.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, TestIpGenerator.NextIpv4());
            wrongKeyClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session1.AccessToken);
            await ProblemAssert.IsAsync(await wrongKeyClient.GetAsync("/api/me", Ct), HttpStatusCode.Unauthorized, "internal_key_invalid");
            await ProblemAssert.IsAsync(
                await wrongKeyClient.PatchAsync("/api/me/preferences", new StringContent("{\"uiLanguage\":\"en\"}", Encoding.UTF8, "application/json"), Ct),
                HttpStatusCode.Unauthorized,
                "internal_key_invalid");
        }

        // Thu hồi phiên rồi gọi lại bằng token cũ.
        using (var logoutClient = CreateBffClient(_host.Api, session1.AccessToken))
        {
            Assert.Equal(HttpStatusCode.NoContent, (await logoutClient.PostAsync("/api/auth/logout", null, Ct)).StatusCode);
        }

        await ProblemAssert.IsAsync(await GetMeAsync(session1.AccessToken), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await PatchPreferencesAsync(session1.AccessToken, "{\"uiLanguage\":\"en\"}"), HttpStatusCode.Unauthorized, "unauthenticated");

        // Phiên mới nhưng access token đã hết hạn (5 phút + 30 giây lệch đồng hồ + 1 giây).
        var session2 = await LoginAsync(user.Email);
        _host.Clock.SetUtcNow(BaseTime.AddMinutes(5).AddSeconds(31));
        await ProblemAssert.IsAsync(await GetMeAsync(session2.AccessToken), HttpStatusCode.Unauthorized, "unauthenticated");
        await ProblemAssert.IsAsync(await PatchPreferencesAsync(session2.AccessToken, "{\"uiLanguage\":\"en\"}"), HttpStatusCode.Unauthorized, "unauthenticated");

        await using var db = _database.CreateContext();
        var after = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
        Assert.Equal(UiLanguage.Vi, after.UiLanguage);
        Assert.Equal(UiTheme.System, after.UiTheme);
        Assert.Equal(initialUpdatedAt, after.UpdatedAt);
    }

    // Đổi cách xử lý khi không tìm thấy user (vd trả 404/204/500 thay vì 401) thì đỏ.
    [Fact]
    public async Task Phien_hop_le_nhung_nguoi_dung_khong_con_tra_401_o_ca_hai_API()
    {
        var interceptor = new DeleteUserBeforeUsersQueryInterceptor(_database.ApiConnectionString);
        await using var customHost = CreateCustomHost(_database.ApiConnectionString, interceptor);
        using var client = CreateBffClient(customHost);

        var user1 = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-1));
        var session1 = await LoginWithClientAsync(client, user1.Email);
        interceptor.Arm(user1.Id);
        using (var getRes = await GetMeWithClientAsync(client, session1.AccessToken))
        {
            await ProblemAssert.IsAsync(getRes, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        var user2 = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-1));
        var session2 = await LoginWithClientAsync(client, user2.Email);
        interceptor.Arm(user2.Id);
        using (var patchRes = await PatchPreferencesWithClientAsync(client, session2.AccessToken, "{\"uiLanguage\":\"en\"}"))
        {
            await ProblemAssert.IsAsync(patchRes, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        Assert.Equal(2, interceptor.DeletedCount);
    }

    // Ghi email, access token hoặc refresh token vào log của /api/me hay /api/me/preferences thì đỏ.
    [Fact]
    public async Task Log_cac_request_me_va_preferences_khong_chua_email()
    {
        var email = $"me-log-secret-{Guid.NewGuid():N}@learnops.test";
        await SeedUserAsync(email, UiLanguage.Vi, UiTheme.System, BaseTime.AddDays(-1));
        var session = await LoginAsync(email);

        var logsBefore = _host.Logs.Lines.Count;

        using (var getOk = await GetMeAsync(session.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, getOk.StatusCode);
        }

        using (var patchOk = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":\"en\",\"uiTheme\":\"dark\"}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patchOk.StatusCode);
        }

        using (var patchBad = await PatchPreferencesAsync(session.AccessToken, "{\"uiLanguage\":\"fr\"}"))
        {
            await ProblemAssert.IsAsync(patchBad, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var getUnauth = await GetMeAsync(accessToken: null))
        {
            await ProblemAssert.IsAsync(getUnauth, HttpStatusCode.Unauthorized, "unauthenticated");
        }

        var newLogs = _host.Logs.Lines.Skip(logsBefore).ToArray();
        Assert.Contains(newLogs, line => line.Contains("GET /api/me ", StringComparison.Ordinal));
        Assert.Contains(newLogs, line => line.Contains("PATCH /api/me/preferences ", StringComparison.Ordinal));
        foreach (var line in newLogs)
        {
            Assert.DoesNotContain(email, line, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(session.AccessToken, line, StringComparison.Ordinal);
            Assert.DoesNotContain(session.RefreshToken, line, StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task TC205_Patch_chi_gui_displayName_tra_204_giu_nguyen_ngon_ngu_va_giao_dien()
    {
        const string secretUpdatedName = "Bình Bí Mật 94821";
        var user = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.Dark, BaseTime.AddDays(-1), "An");
        var session = await LoginAsync(user.Email);

        using (var firstMe = await GetMeAsync(session.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, firstMe.StatusCode);
            Assert.Equal("An", (await firstMe.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("displayName").GetString());
        }

        var logsBefore = _host.Logs.Lines.Count;
        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var patch = await PatchPreferencesAsync(session.AccessToken, $"{{\"displayName\":\"  {secretUpdatedName}\\u0000  \"}}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patch.StatusCode);
            Assert.Empty(await patch.Content.ReadAsByteArrayAsync(Ct));
        }

        await using (var db = _database.CreateContext())
        {
            var updated = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(secretUpdatedName, updated.DisplayName);
            Assert.Equal(UiLanguage.En, updated.UiLanguage);
            Assert.Equal(UiTheme.Dark, updated.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(1), updated.UpdatedAt);
        }

        using (var me = await GetMeAsync(session.AccessToken))
        {
            Assert.Equal(HttpStatusCode.OK, me.StatusCode);
            var body = await me.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(secretUpdatedName, body.GetProperty("displayName").GetString());
            Assert.Equal("en", body.GetProperty("uiLanguage").GetString());
            Assert.Equal("dark", body.GetProperty("uiTheme").GetString());
        }

        // Đăng nhập lại phải nhận tên mới.
        using (var login2 = await PostLoginAsync(user.Email))
        {
            Assert.Equal(HttpStatusCode.OK, login2.StatusCode);
            var login2Body = await login2.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(secretUpdatedName, login2Body.GetProperty("user").GetProperty("displayName").GetString());
        }

        // Gửi tường minh displayName = null thì giữ nguyên tên.
        _host.Clock.SetUtcNow(BaseTime.AddMinutes(2));
        using (var patchNull = await PatchPreferencesAsync(session.AccessToken, "{\"displayName\":null,\"uiTheme\":\"light\"}"))
        {
            Assert.Equal(HttpStatusCode.NoContent, patchNull.StatusCode);
        }

        await using (var db = _database.CreateContext())
        {
            var afterNull = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(secretUpdatedName, afterNull.DisplayName);
            Assert.Equal(UiLanguage.En, afterNull.UiLanguage);
            Assert.Equal(UiTheme.Light, afterNull.UiTheme);
        }

        // Cả ba trường null thì trả 400 ở preferences.
        using (var allNull = await PatchPreferencesAsync(session.AccessToken, "{\"displayName\":null,\"uiLanguage\":null,\"uiTheme\":null}"))
        {
            var body = await ProblemAssert.IsAsync(allNull, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("preferences", out _));
        }

        // Tên rỗng kèm trường hợp lệ khác -> 400 ở displayName, không đổi cột nào.
        using (var emptyName = await PatchPreferencesAsync(session.AccessToken, "{\"displayName\":\"\",\"uiTheme\":\"system\"}"))
        {
            var body = await ProblemAssert.IsAsync(emptyName, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("displayName", out _));
            Assert.False(body.GetProperty("errors").TryGetProperty("uiTheme", out _));
        }

        // Tên hợp lệ kèm trường khác sai -> 400 ở uiTheme, không đổi tên.
        using (var badTheme = await PatchPreferencesAsync(session.AccessToken, "{\"displayName\":\"Tên Mới\",\"uiTheme\":\"invalid\"}"))
        {
            var body = await ProblemAssert.IsAsync(badTheme, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("uiTheme", out _));
            Assert.False(body.GetProperty("errors").TryGetProperty("displayName", out _));
        }

        await using (var db = _database.CreateContext())
        {
            var unchanged = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal(secretUpdatedName, unchanged.DisplayName);
            Assert.Equal(UiLanguage.En, unchanged.UiLanguage);
            Assert.Equal(UiTheme.Light, unchanged.UiTheme);
            Assert.Equal(BaseTime.AddMinutes(2), unchanged.UpdatedAt);
        }

        // Không ghi displayName vào log.
        var newLogs = _host.Logs.Lines.Skip(logsBefore).ToArray();
        Assert.Contains(newLogs, line => line.Contains("GET /api/me ", StringComparison.Ordinal));
        Assert.Contains(newLogs, line => line.Contains("PATCH /api/me/preferences ", StringComparison.Ordinal));
        foreach (var line in newLogs)
        {
            Assert.DoesNotContain(secretUpdatedName, line, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task TC205_Hai_request_dong_thoi_mot_doi_ten_mot_doi_giao_dien_giu_ca_hai_thay_doi()
    {
        var user = await SeedUserAsync(NewEmail(), UiLanguage.En, UiTheme.System, BaseTime.AddDays(-1), "An");
        var interceptor = new TwoUpdateBarrierInterceptor();
        await using var customHost = CreateCustomHost(_database.ApiConnectionString, interceptor);

        using var client = CreateBffClient(customHost);
        var session = await LoginWithClientAsync(client, user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        interceptor.Armed = true;

        var taskName = PatchPreferencesWithClientAsync(client, session.AccessToken, "{\"displayName\":\"Bình\"}");
        var taskTheme = PatchPreferencesWithClientAsync(client, session.AccessToken, "{\"uiTheme\":\"dark\"}");
        var responses = await Task.WhenAll(taskName, taskTheme);
        using var resName = responses[0];
        using var resTheme = responses[1];

        Assert.True(interceptor.ObservedConcurrentUpdates);
        Assert.Equal(HttpStatusCode.NoContent, resName.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, resTheme.StatusCode);

        var sqls = interceptor.RecordedSql.ToArray();
        Assert.Equal(2, sqls.Length);
        Assert.Contains(sqls, sql =>
        {
            var setClause = ExtractSetClause(sql);
            return setClause.Contains("display_name", StringComparison.OrdinalIgnoreCase)
                && !setClause.Contains("ui_theme", StringComparison.OrdinalIgnoreCase)
                && !setClause.Contains("ui_language", StringComparison.OrdinalIgnoreCase);
        });
        Assert.Contains(sqls, sql =>
        {
            var setClause = ExtractSetClause(sql);
            return setClause.Contains("ui_theme", StringComparison.OrdinalIgnoreCase)
                && !setClause.Contains("display_name", StringComparison.OrdinalIgnoreCase)
                && !setClause.Contains("ui_language", StringComparison.OrdinalIgnoreCase);
        });

        await using (var db = _database.CreateContext())
        {
            var after = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal("Bình", after.DisplayName);
            Assert.Equal(UiTheme.Dark, after.UiTheme);
            Assert.Equal(UiLanguage.En, after.UiLanguage);
            Assert.Equal(BaseTime.AddMinutes(1), after.UpdatedAt);
        }

        using var me = await GetMeWithClientAsync(client, session.AccessToken);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var body = await me.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("Bình", body.GetProperty("displayName").GetString());
        Assert.Equal("dark", body.GetProperty("uiTheme").GetString());
        Assert.Equal("en", body.GetProperty("uiLanguage").GetString());
    }

    [Fact]
    public async Task TC205_Moc_bien_do_dai_ten_hien_thi_0_1_2_49_50_51_dau_to_hop_emoji_va_loi_vi_en()
    {
        var initialUpdatedAt = BaseTime.AddDays(-1);
        var user = await SeedUserAsync(NewEmail(), UiLanguage.Vi, UiTheme.Dark, initialUpdatedAt, "Ban đầu");
        var session = await LoginAsync(user.Email);

        _host.Clock.SetUtcNow(BaseTime.AddMinutes(1));
        using (var emptyVi = await PatchPreferencesAsync(session.AccessToken, "{\"displayName\":\"\"}", "vi"))
        {
            var body = await ProblemAssert.IsAsync(emptyVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Dữ liệu không hợp lệ", body.GetProperty("title").GetString());
            Assert.Equal(
                "Tên hiển thị từ 1 đến 50 ký tự.",
                Assert.Single(body.GetProperty("errors").GetProperty("displayName").EnumerateArray()).GetString());
        }

        using (var emptyEn = await PatchPreferencesAsync(session.AccessToken, "{\"displayName\":\"\"}", "en"))
        {
            var body = await ProblemAssert.IsAsync(emptyEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal("Invalid data", body.GetProperty("title").GetString());
            Assert.Equal(
                "Display name must be between 1 and 50 characters.",
                Assert.Single(body.GetProperty("errors").GetProperty("displayName").EnumerateArray()).GetString());
        }

        var name51 = new string('x', 51);
        using (var longVi = await PatchPreferencesAsync(session.AccessToken, JsonSerializer.Serialize(new { displayName = name51 }), "vi"))
        {
            var body = await ProblemAssert.IsAsync(longVi, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal(
                "Tên hiển thị từ 1 đến 50 ký tự.",
                Assert.Single(body.GetProperty("errors").GetProperty("displayName").EnumerateArray()).GetString());
        }

        using (var longEn = await PatchPreferencesAsync(session.AccessToken, JsonSerializer.Serialize(new { displayName = name51 }), "en"))
        {
            var body = await ProblemAssert.IsAsync(longEn, HttpStatusCode.BadRequest, "validation_failed");
            Assert.Equal(
                "Display name must be between 1 and 50 characters.",
                Assert.Single(body.GetProperty("errors").GetProperty("displayName").EnumerateArray()).GetString());
        }

        var emoji52 = string.Concat(Enumerable.Repeat("😀", 26));
        foreach (var bad in new[] { "   \t  ", "\u0000", "  \u0000  ", emoji52 })
        {
            var payload = JsonSerializer.Serialize(new { displayName = bad });
            using var res = await PatchPreferencesAsync(session.AccessToken, payload);
            var body = await ProblemAssert.IsAsync(res, HttpStatusCode.BadRequest, "validation_failed");
            Assert.True(body.GetProperty("errors").TryGetProperty("displayName", out _));
        }

        await using (var db = _database.CreateContext())
        {
            var still = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
            Assert.Equal("Ban đầu", still.DisplayName);
            Assert.Equal(initialUpdatedAt, still.UpdatedAt);
        }

        var name49 = new string('b', 49);
        var name50 = new string('ệ', 50);
        var combining50 = string.Concat(Enumerable.Repeat("e\u0302\u0323", 16)) + "a\u0301";
        var emoji50 = string.Concat(Enumerable.Repeat("😀", 25));

        var validCases = new (string Input, string Expected)[]
        {
            ("A", "A"),
            ("An", "An"),
            (name49, name49),
            ($"  {name50}  ", name50),
            (combining50, combining50),
            (emoji50, emoji50),
        };

        foreach (var (input, expected) in validCases)
        {
            using (var res = await PatchPreferencesAsync(session.AccessToken, JsonSerializer.Serialize(new { displayName = input })))
            {
                Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            }

            await using (var db = _database.CreateContext())
            {
                var saved = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Ct);
                Assert.Equal(expected, saved.DisplayName);
            }

            using var me = await GetMeAsync(session.AccessToken);
            Assert.Equal(HttpStatusCode.OK, me.StatusCode);
            Assert.Equal(expected, (await me.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("displayName").GetString());
        }
    }

    private async Task<User> SeedUserAsync(
        string email,
        UiLanguage language,
        UiTheme theme,
        DateTimeOffset createdAt,
        string displayName = "An")
    {
        var hasher = new PasswordHasher<User>();
        var user = new User
        {
            Email = email,
            EmailVerifiedAt = createdAt,
            DisplayName = displayName,
            SecurityStamp = SignupCrypto.GenerateSecurityStamp(),
            UiLanguage = language,
            UiTheme = theme,
            AiEnabled = true,
            Status = AccountStatus.Active,
            CreatedAt = createdAt,
            UpdatedAt = createdAt,
        };
        user.PasswordHash = hasher.HashPassword(user, Password);

        await using var db = _database.CreateContext();
        db.Users.Add(user);
        await db.SaveChangesAsync(Ct);
        return user;
    }

    private async Task<(string AccessToken, string RefreshToken)> LoginAsync(string email)
    {
        using var res = await PostLoginAsync(email);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        return (body.GetProperty("accessToken").GetString()!, body.GetProperty("refreshToken").GetString()!);
    }

    private async Task<HttpResponseMessage> PostLoginAsync(string email)
    {
        using var client = CreateBffClient(_host.Api);
        return await client.PostAsJsonAsync("/api/auth/login", new { email, password = Password }, Ct);
    }

    private static async Task<(string AccessToken, string RefreshToken)> LoginWithClientAsync(HttpClient client, string email)
    {
        using var res = await client.PostAsJsonAsync("/api/auth/login", new { email, password = Password }, Ct);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Ct);
        return (body.GetProperty("accessToken").GetString()!, body.GetProperty("refreshToken").GetString()!);
    }

    private async Task<HttpResponseMessage> GetMeAsync(string? accessToken)
    {
        using var client = CreateBffClient(_host.Api, accessToken);
        return await client.GetAsync("/api/me", Ct);
    }

    private static Task<HttpResponseMessage> GetMeWithClientAsync(HttpClient client, string accessToken)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, "/api/me");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return client.SendAsync(req, Ct);
    }

    private async Task<HttpResponseMessage> PatchPreferencesAsync(string? accessToken, string rawJson, string? acceptLanguage = null)
    {
        using var client = CreateBffClient(_host.Api, accessToken, acceptLanguage);
        return await client.PatchAsync("/api/me/preferences", new StringContent(rawJson, Encoding.UTF8, "application/json"), Ct);
    }

    private static Task<HttpResponseMessage> PatchPreferencesWithClientAsync(HttpClient client, string accessToken, string rawJson)
    {
        var req = new HttpRequestMessage(HttpMethod.Patch, "/api/me/preferences")
        {
            Content = new StringContent(rawJson, Encoding.UTF8, "application/json"),
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return client.SendAsync(req, Ct);
    }

    private static HttpClient CreateBffClient(WebApplicationFactory<Program> api, string? accessToken = null, string? acceptLanguage = null)
    {
        var client = api.CreateClient();
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.KeyHeader, ApiFactory.CurrentKey);
        client.DefaultRequestHeaders.Add(InternalKeyMiddleware.ClientIpHeader, TestIpGenerator.NextIpv4());
        if (accessToken is not null)
        {
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        }

        if (acceptLanguage is not null)
        {
            client.DefaultRequestHeaders.Add("Accept-Language", acceptLanguage);
        }

        return client;
    }

    private WebApplicationFactory<Program> CreateCustomHost(string connectionString, IInterceptor interceptor) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
            builder.UseSetting("Auth:JwtSigningKey", _host.SigningKeyPem);
            builder.UseSetting("Auth:CodeHmacKey", _host.HmacKey);
            builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
            builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
            builder.UseSetting("ConnectionStrings:Api", connectionString);
            // Host phụ dùng DB chung nên phải nới trần tài khoản giống host chính.
            builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
            builder.UseSetting("EMAIL_PROVIDER", "smtp");
            builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
            builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
            builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
            builder.UseSetting("SMTP_HOST", "127.0.0.1");
            builder.UseSetting("SMTP_PORT", "1");
            builder.UseSetting("SMTP_SECURITY", "none");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(_host.Clock);
                services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                services.ConfigureDbContext<LearnOpsDbContext>(o => o.AddInterceptors(interceptor));
            });
        });

    private static string ExtractSetClause(string sql)
    {
        var setIndex = sql.IndexOf(" SET ", StringComparison.OrdinalIgnoreCase);
        var whereIndex = sql.IndexOf(" WHERE ", StringComparison.OrdinalIgnoreCase);
        if (setIndex < 0)
        {
            return sql;
        }

        return whereIndex > setIndex ? sql[(setIndex + 5)..whereIndex] : sql[(setIndex + 5)..];
    }

    private static string NewEmail() => $"me-{Guid.NewGuid():N}@learnops.test";

    public sealed class MeHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public LogCollector Logs { get; } = new();

        public string SigningKeyPem { get; } = ApiFactory.GenerateTestSigningKeyPem();

        public string HmacKey { get; } = ApiFactory.GenerateTestCodeHmacKey();

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public ValueTask InitializeAsync()
        {
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", SigningKeyPem);
                builder.UseSetting("Auth:CodeHmacKey", HmacKey);
                builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
                builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
                builder.UseSetting("ConnectionStrings:Api", database.ApiConnectionString);
                // DB chung tích lũy user từ nhiều class test nên phải nới trần BR-37.
                builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
                builder.UseSetting("EMAIL_PROVIDER", "smtp");
                builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
                builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
                builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
                builder.UseSetting("SMTP_HOST", "127.0.0.1");
                builder.UseSetting("SMTP_PORT", "1");
                builder.UseSetting("SMTP_SECURITY", "none");
                builder.ConfigureLogging(logging => logging.AddProvider(Logs));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(Clock);
                    services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                });
            });

            Api.CreateClient().Dispose();
            return ValueTask.CompletedTask;
        }

        public async ValueTask DisposeAsync() => await Api.DisposeAsync();
    }

    private sealed class TwoUpdateBarrierInterceptor : DbCommandInterceptor
    {
        private readonly TaskCompletionSource _bothEntered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _enteredCount;

        public bool Armed { get; set; }

        public bool ObservedConcurrentUpdates { get; private set; }

        public ConcurrentQueue<string> RecordedSql { get; } = new();

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (Armed && command.CommandText.Contains("UPDATE users", StringComparison.OrdinalIgnoreCase))
            {
                RecordedSql.Enqueue(command.CommandText);
                if (Interlocked.Increment(ref _enteredCount) >= 2)
                {
                    ObservedConcurrentUpdates = true;
                    _bothEntered.TrySetResult();
                }
                else
                {
                    await _bothEntered.Task.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
                }
            }

            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private sealed class DeleteUserBeforeUsersQueryInterceptor(string connectionString) : DbCommandInterceptor
    {
        private readonly Lock _gate = new();
        private Guid? _targetUserId;
        private int _deletedCount;

        public int DeletedCount => _deletedCount;

        public void Arm(Guid userId)
        {
            lock (_gate)
            {
                _targetUserId = userId;
            }
        }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("FROM users", StringComparison.OrdinalIgnoreCase))
            {
                await DeleteTargetIfArmedAsync(cancellationToken);
            }

            return await base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
        }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (command.CommandText.Contains("UPDATE users", StringComparison.OrdinalIgnoreCase))
            {
                await DeleteTargetIfArmedAsync(cancellationToken);
            }

            return await base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }

        private async Task DeleteTargetIfArmedAsync(CancellationToken cancellationToken)
        {
            Guid id;
            lock (_gate)
            {
                if (_targetUserId is not { } armed)
                {
                    return;
                }

                id = armed;
                _targetUserId = null;
            }

            await using var conn = new NpgsqlConnection(connectionString);
            await conn.OpenAsync(cancellationToken);
            await using var cmd = new NpgsqlCommand("DELETE FROM users WHERE id = @id", conn);
            cmd.Parameters.AddWithValue("id", id);
            var rows = await cmd.ExecuteNonQueryAsync(cancellationToken);
            if (rows == 1)
            {
                Interlocked.Increment(ref _deletedCount);
            }
        }
    }
}
