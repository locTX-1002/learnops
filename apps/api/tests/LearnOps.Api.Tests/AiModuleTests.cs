using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Accounts;
using LearnOps.Api.Modules.Accounts.Sessions;
using LearnOps.Api.Modules.Accounts.Signup;
using LearnOps.Api.Modules.Ai;
using LearnOps.Api.Modules.Notes;
using LearnOps.Api.Modules.Platform.Email;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LearnOps.Api.Tests;

// FR-08, BR-10, BR-11, BR-12, BR-32.
public sealed class AiModuleTests(AiModuleTests.AiHost host) : IClassFixture<AiModuleTests.AiHost>
{
    private static readonly DateTimeOffset BaseTime = new(2026, 12, 28, 3, 0, 0, TimeSpan.Zero); // 10:00 +07:00
    private readonly DatabaseFixture database = host.Db;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Consent_disabled_region_block_va_IDOR_ghi_chu()
    {
        host.Clock.SetUtcNow(BaseTime);
        host.FakeClient.Reset();
        var userA = await database.AddUserAsync(Ct);
        var userB = await database.AddUserAsync(Ct);
        var tokenA = await CreateAccessTokenAsync(userA.Id);
        var noteB = await SeedNoteAsync(userB.Id, "Ghi chú B", "Nội dung riêng của B");
        var noteA = await SeedNoteAsync(userA.Id, "Ghi chú A", "LINQ Where Select FirstOrDefault");

        using var clientA = NewClient(tokenA);

        // Chưa đồng ý điều khoản AI -> 403 ai_consent_required.
        using (var res = await clientA.PostAsync($"/api/notes/{noteA}/ai-questions", null, Ct))
        {
            await ProblemAssert.IsAsync(res, HttpStatusCode.Forbidden, "ai_consent_required");
        }

        // Khu vực bị chặn (EEA/UK/CH) -> 403 ai_region_blocked.
        using (var euClient = NewClient(tokenA, country: "DE"))
        {
            using var res = await euClient.PostAsync($"/api/notes/{noteA}/ai-questions", null, Ct);
            await ProblemAssert.IsAsync(res, HttpStatusCode.Forbidden, "ai_region_blocked");
        }

        // Đồng ý điều khoản AI rồi tắt AI -> 403 ai_disabled.
        using (var patch = await clientA.PatchAsJsonAsync("/api/ai/settings", new { acceptConsent = true, enabled = false }, Ct))
        {
            Assert.Equal(HttpStatusCode.NoContent, patch.StatusCode);
        }

        using (var disabledRes = await clientA.PostAsync($"/api/notes/{noteA}/ai-questions", null, Ct))
        {
            await ProblemAssert.IsAsync(disabledRes, HttpStatusCode.Forbidden, "ai_disabled");
        }

        // Bật lại AI; gọi note của B -> 404 not_found (chống IDOR).
        using (var enable = await clientA.PatchAsJsonAsync("/api/ai/settings", new { enabled = true }, Ct))
        {
            Assert.Equal(HttpStatusCode.NoContent, enable.StatusCode);
        }

        using (var idorGet = await clientA.GetAsync($"/api/notes/{noteB}/ai-questions", Ct))
        {
            await ProblemAssert.IsAsync(idorGet, HttpStatusCode.NotFound, "not_found");
        }

        using (var idorPost = await clientA.PostAsync($"/api/notes/{noteB}/ai-questions", null, Ct))
        {
            await ProblemAssert.IsAsync(idorPost, HttpStatusCode.NotFound, "not_found");
        }
    }

    [Fact]
    public async Task Sinh_cau_hoi_luu_tru_token_that_stale_badge_va_phuc_hoi_pending_treo()
    {
        host.Clock.SetUtcNow(BaseTime);
        host.FakeClient.Reset();
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteId = await SeedNoteAsync(user.Id, "C# Async", "async await Task ConfigureAwait deadlock");

        await using (var db = database.CreateContext())
        {
            await db.Users.Where(u => u.Id == user.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.AiConsentAt, BaseTime), Ct);

            // Seed một lần sinh treo > 10 phút -> phải được đánh dấu failed và KHÔNG chặn 409.
            db.AiQuestionSets.Add(new AiQuestionSet
            {
                UserId = user.Id,
                NoteId = noteId,
                NoteRowVersion = 0,
                Provider = "gemini",
                Model = "pending",
                PromptVersion = "v1",
                Language = "vi",
                Status = "pending",
                CreatedAt = BaseTime.AddMinutes(-15),
            });
            await db.SaveChangesAsync(Ct);
        }

        using var client = NewClient(token);
        using (var gen = await client.PostAsync($"/api/notes/{noteId}/ai-questions", null, Ct))
        {
            Assert.Equal(HttpStatusCode.OK, gen.StatusCode);
            var body = await gen.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("done", body.GetProperty("status").GetString());
            Assert.Equal(3, body.GetProperty("questions").GetArrayLength());
            Assert.False(body.GetProperty("isNoteModified").GetBoolean());
        }

        // Hạn mức đã trừ đúng token thật (120 + 280 = 400).
        using (var statusRes = await client.GetAsync("/api/ai/status", Ct))
        {
            Assert.Equal(HttpStatusCode.OK, statusRes.StatusCode);
            var status = await statusRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(400, status.GetProperty("tokensUsedToday").GetInt32());
        }

        // Sửa ghi chú -> bộ cũ phải hiện isNoteModified = true.
        await using (var db = database.CreateContext())
        {
            await db.Notes.Where(n => n.Id == noteId)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.RowVersion, 1), Ct);
        }

        using (var listRes = await client.GetAsync($"/api/notes/{noteId}/ai-questions", Ct))
        {
            Assert.Equal(HttpStatusCode.OK, listRes.StatusCode);
            var items = (await listRes.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("items");
            Assert.True(items[0].GetProperty("isNoteModified").GetBoolean());
            Assert.Equal("failed", items[1].GetProperty("status").GetString());
        }

        // Nếu đang có pending mới (< 10 phút) -> 409 ai_generation_in_progress.
        await using (var db = database.CreateContext())
        {
            db.AiQuestionSets.Add(new AiQuestionSet
            {
                UserId = user.Id,
                NoteId = noteId,
                NoteRowVersion = 1,
                Provider = "gemini",
                Model = "pending",
                PromptVersion = "v1",
                Language = "vi",
                Status = "pending",
                CreatedAt = BaseTime.AddMinutes(-2),
            });
            await db.SaveChangesAsync(Ct);
        }

        using (var conflictRes = await client.PostAsync($"/api/notes/{noteId}/ai-questions", null, Ct))
        {
            await ProblemAssert.IsAsync(conflictRes, HttpStatusCode.Conflict, "ai_generation_in_progress");
        }
    }

    [Fact]
    public async Task Upstream_429_tam_ngung_toan_he_thong_va_stream_chat_hoat_dong()
    {
        host.Clock.SetUtcNow(BaseTime);
        host.FakeClient.Reset();
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteId = await SeedNoteAsync(user.Id, "SQL Index", "B-tree composite index covering");

        await using (var db = database.CreateContext())
        {
            await db.Users.Where(u => u.Id == user.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.AiConsentAt, BaseTime), Ct);
        }

        using var client = NewClient(token);

        // Stream chat trả SSE bình thường.
        using (var chatRes = await client.PostAsJsonAsync("/api/ai/chat/stream", new { message = "Giải thích index", mode = "explain" }, Ct))
        {
            Assert.Equal(HttpStatusCode.OK, chatRes.StatusCode);
            Assert.Equal("text/event-stream", chatRes.Content.Headers.ContentType?.MediaType);
            var text = await chatRes.Content.ReadAsStringAsync(Ct);
            Assert.Contains("Xin chào", text);
            Assert.DoesNotContain("usage", text);
        }

        // BR-12: trừ đúng số nhà cung cấp báo (30 + 12).
        using (var statusRes = await client.GetAsync("/api/ai/status", Ct))
        {
            var status = await statusRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(42, status.GetProperty("tokensUsedToday").GetInt32());
        }

        // Upstream trả 429 -> ghi cờ system_flags ai_paused_until và trả 429 ai_paused.
        host.FakeClient.ThrowRateLimited = true;
        using (var pauseRes = await client.PostAsync($"/api/notes/{noteId}/ai-questions", null, Ct))
        {
            await ProblemAssert.IsAsync(pauseRes, HttpStatusCode.TooManyRequests, "ai_paused");
            Assert.True(pauseRes.Headers.RetryAfter?.Delta is { TotalSeconds: > 0 });
        }

        host.FakeClient.ThrowRateLimited = false;
        using (var blockedWhilePaused = await client.PostAsync($"/api/notes/{noteId}/ai-questions", null, Ct))
        {
            await ProblemAssert.IsAsync(blockedWhilePaused, HttpStatusCode.TooManyRequests, "ai_paused");
        }

        // Xóa cờ tạm ngưng để không ảnh hưởng test khác nếu chạy lại.
        await using (var db = database.CreateContext())
        {
            await db.SystemFlags.Where(f => f.Key == AiQuotaService.PausedUntilFlagKey).ExecuteDeleteAsync(Ct);
        }
    }

    [Fact]
    public async Task AI_roadmap_from_pdf_validates_magic_bytes_and_saves_draft_atomically()
    {
        host.Clock.SetUtcNow(BaseTime);
        host.FakeClient.Reset();
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        await using (var db = database.CreateContext())
        {
            await db.Users.Where(u => u.Id == user.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.AiConsentAt, BaseTime), Ct);
        }

        using var client = NewClient(token);

        using (var fakeForm = new MultipartFormDataContent())
        {
            fakeForm.Add(new ByteArrayContent(Encoding.ASCII.GetBytes("not-a-pdf")), "file", "bad.pdf");
            using var badRes = await client.PostAsync("/api/ai/roadmap/from-pdf", fakeForm, Ct);
            await ProblemAssert.IsAsync(badRes, HttpStatusCode.BadRequest, "validation_failed");
        }

        using (var pdfForm = new MultipartFormDataContent())
        {
            pdfForm.Add(new ByteArrayContent(Encoding.ASCII.GetBytes("%PDF-1.4 sample syllabus")), "file", "syllabus.pdf");
            pdfForm.Add(new StringContent("2"), "targetWeeks");
            pdfForm.Add(new StringContent("vi"), "locale");
            using var draftRes = await client.PostAsync("/api/ai/roadmap/from-pdf", pdfForm, Ct);
            Assert.Equal(HttpStatusCode.OK, draftRes.StatusCode);
            var draft = await draftRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal("Sample Draft", draft.GetProperty("title").GetString());
        }

        var saveBody = new
        {
            title = "Edited PDF Roadmap",
            weeks = new[]
            {
                new
                {
                    title = "Week 1",
                    items = new[] { new { title = "Read chapter 1", descriptionMd = "Summarize key points." } },
                },
            },
        };
        using var saveRes = await client.PostAsJsonAsync("/api/roadmaps/from-draft", saveBody, Ct);
        Assert.Equal(HttpStatusCode.Created, saveRes.StatusCode);
        var created = await saveRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        var roadmapId = created.GetProperty("id").GetGuid();

        using var detailRes = await client.GetAsync($"/api/roadmaps/{roadmapId}", Ct);
        Assert.Equal(HttpStatusCode.OK, detailRes.StatusCode);
        var detail = await detailRes.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("Edited PDF Roadmap", detail.GetProperty("title").GetString());
        Assert.Equal(1, detail.GetProperty("totalCount").GetInt32());
    }

    [Theory]
    [InlineData("week-too-long")]
    [InlineData("week-null")]
    [InlineData("item-null")]
    [InlineData("week-nul-byte")]
    [InlineData("item-nul-byte")]
    [InlineData("description-nul-byte")]
    public async Task Luu_ban_nhap_lo_trinh_sai_thi_bao_loi_nhap_chu_khong_loi_may_chu(string scenario)
    {
        host.Clock.SetUtcNow(BaseTime);
        var user = await database.AddUserAsync(Ct);
        using var client = NewClient(await CreateAccessTokenAsync(user.Id));

        object? item = scenario switch
        {
            "item-null" => null,
            "item-nul-byte" => new { title = "Bài\0 1", descriptionMd = "Mô tả" },
            "description-nul-byte" => new { title = "Bài 1", descriptionMd = "Mô\0 tả" },
            _ => new { title = "Bài 1", descriptionMd = "Mô tả" },
        };
        object? week = scenario switch
        {
            "week-null" => null,
            "week-too-long" => new { title = new string('a', 101), items = new[] { item } },
            "week-nul-byte" => new { title = "Tuần\0 1", items = new[] { item } },
            _ => new { title = "Tuần 1", items = new[] { item } },
        };

        using var response = await client.PostAsJsonAsync(
            "/api/roadmaps/from-draft", new { title = "Lộ trình", weeks = new[] { week } }, Ct);

        await ProblemAssert.IsAsync(response, HttpStatusCode.BadRequest, "validation_failed");
    }

    [Fact]
    public async Task FR08_bam_hai_lan_cung_luc_chi_mot_lan_duoc_sinh_va_tru_han_muc_mot_lan()
    {
        host.Clock.SetUtcNow(BaseTime);
        host.FakeClient.Reset();
        var user = await database.AddUserAsync(Ct);
        var token = await CreateAccessTokenAsync(user.Id);
        var noteId = await SeedNoteAsync(user.Id, "Docker", "image layer cache");
        await using (var db = database.CreateContext())
        {
            await db.Users.Where(u => u.Id == user.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(u => u.AiConsentAt, BaseTime), Ct);
        }

        // Giữ lần sinh đầu tiên chưa xong tới khi mọi lần khác đã có câu trả lời.
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        host.FakeClient.Gate = gate.Task;
        using var client = NewClient(token);
        var calls = Enumerable.Range(0, 5).Select(_ => client.PostAsync($"/api/notes/{noteId}/ai-questions", null, Ct)).ToList();
        var refused = new List<HttpStatusCode>();
        while (calls.Count > 1)
        {
            var done = await Task.WhenAny(calls);
            calls.Remove(done);
            using var res = await done;
            refused.Add(res.StatusCode);
        }

        gate.SetResult();
        using (var winner = await calls[0])
        {
            Assert.Equal(HttpStatusCode.OK, winner.StatusCode);
        }

        Assert.All(refused, code => Assert.Equal(HttpStatusCode.Conflict, code));
        await using var check = database.CreateContext();
        Assert.Equal(1, await check.AiQuestionSets.CountAsync(s => s.NoteId == noteId, Ct));
        Assert.Equal(400, await check.AiUsageDaily.Where(u => u.UserId == user.Id).SumAsync(u => u.TokensUsed, Ct));
    }

    private async Task<string> CreateAccessTokenAsync(Guid userId)
    {
        using var scope = host.Api.Services.CreateScope();
        var sessions = scope.ServiceProvider.GetRequiredService<SessionService>();
        var tokens = await sessions.CreateAsync(userId, "AiTestBrowser", IPAddress.Parse("10.30.0.1"), Ct);
        return tokens.AccessToken;
    }

    private async Task<Guid> SeedNoteAsync(Guid userId, string title, string content)
    {
        await using var db = database.CreateContext();
        var note = new Note { UserId = userId, Title = title, ContentMd = content, CreatedAt = BaseTime, UpdatedAt = BaseTime };
        db.Notes.Add(note);
        await db.SaveChangesAsync(Ct);
        return note.Id;
    }

    private HttpClient NewClient(string token, string? country = null)
    {
        var client = host.Api.CreateBffClient(clientIp: "10.30.0.2");
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (country is not null)
        {
            client.DefaultRequestHeaders.Add("X-LearnOps-Country", country);
        }

        return client;
    }

    public sealed class FakeAiServiceClient : IAiServiceClient
    {
        public bool ThrowRateLimited { get; set; }

        public Task Gate { get; set; } = Task.CompletedTask;

        public void Reset() => (ThrowRateLimited, Gate) = (false, Task.CompletedTask);

        public async Task<AiQuizResult> GenerateQuizAsync(
            string noteText, int questionCount, string? correlationId, CancellationToken cancellationToken = default)
        {
            if (ThrowRateLimited)
            {
                throw new AiUpstreamException(HttpStatusCode.TooManyRequests, "ai_paused", "rate limited");
            }

            await Gate;
            return new AiQuizResult(
                [
                    new AiQuestionItem("Câu 1?", "Đáp án 1", "Trích 1"),
                    new AiQuestionItem("Câu 2?", "Đáp án 2", "Trích 2"),
                    new AiQuestionItem("Câu 3?", "Đáp án 3", "Trích 3"),
                ],
                new AiTokenUsage(120, 280),
                "gemini-2.0-flash");
        }

        public Task<HttpResponseMessage> OpenChatStreamAsync(
            string message, string? contextText, string mode, string? correlationId, CancellationToken cancellationToken = default)
        {
            if (ThrowRateLimited)
            {
                throw new AiUpstreamException(HttpStatusCode.TooManyRequests, "ai_paused", "rate limited");
            }

            var sse = "data: {\"delta\":\"Xin chào\"}\n\nevent: usage\ndata: {\"input_tokens\":30,\"output_tokens\":12}\n\ndata: [DONE]\n\n";
            var response = new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(sse, Encoding.UTF8, "text/event-stream"),
            };
            return Task.FromResult(response);
        }

        public Task<AiRoadmapDraftResult> GenerateRoadmapFromTextAsync(
            string text, int? targetWeeks, string locale, string? goalNote, string? correlationId, CancellationToken cancellationToken = default)
        {
            if (ThrowRateLimited)
            {
                throw new AiUpstreamException(HttpStatusCode.TooManyRequests, "ai_paused", "rate limited");
            }

            return Task.FromResult(new AiRoadmapDraftResult(
                "Sample Draft",
                "Two-week study roadmap",
                [],
                [new AiRoadmapDraftWeek(1, "Week 1", [new AiRoadmapDraftItem("Core", "Read and summarize", 1, 45)])],
                new AiTokenUsage(400, 150),
                "gemini-2.0-flash"));
        }

        public Task<AiRoadmapDraftResult> GenerateRoadmapFromPdfAsync(
            byte[] pdfBytes, string fileName, int? targetWeeks, string locale, string? goalNote, string? correlationId, CancellationToken cancellationToken = default) =>
            GenerateRoadmapFromTextAsync("pdf", targetWeeks, locale, goalNote, correlationId, cancellationToken);
    }

    public sealed class AiHost(DatabaseFixture database) : IAsyncLifetime
    {
        public FakeTimeProvider Clock { get; } = new(BaseTime);

        public FakeAiServiceClient FakeClient { get; } = new();

        public DatabaseFixture Db { get; } = database;

        public WebApplicationFactory<Program> Api { get; private set; } = null!;

        public ValueTask InitializeAsync()
        {
            var signingKey = ApiFactory.GenerateTestSigningKeyPem();
            var hmacKey = ApiFactory.GenerateTestCodeHmacKey();
            Api = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Testing");
                builder.UseSetting("INTERNAL_API_KEY", ApiFactory.CurrentKey);
                builder.UseSetting("Auth:JwtSigningKey", signingKey);
                builder.UseSetting("Auth:CodeHmacKey", hmacKey);
                builder.UseSetting("App:PublicUrl", ApiFactory.TestPublicUrl);
                builder.UseSetting("Turnstile:SecretKey", ApiFactory.TestTurnstileSecret);
                builder.UseSetting("ConnectionStrings:Api", Db.ApiConnectionString);
                builder.UseSetting(SignupOptions.MaxAccountsName, ApiFactory.SharedDbMaxAccounts);
                builder.UseSetting("EMAIL_PROVIDER", "smtp");
                builder.UseSetting("EMAIL_FROM", "LearnOps <no-reply@learnops.test>");
                builder.UseSetting("OPS_ALERT_EMAIL", "van-hanh@learnops.test");
                builder.UseSetting("EMAIL_CONTENT_KEY", ApiFactory.GenerateTestEmailContentKey());
                builder.UseSetting("SMTP_HOST", "127.0.0.1");
                builder.UseSetting("SMTP_PORT", "1");
                builder.UseSetting("SMTP_SECURITY", "none");
                builder.ConfigureTestServices(services =>
                {
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(Clock);
                    services.RemoveAll<IAiServiceClient>();
                    services.AddSingleton<IAiServiceClient>(FakeClient);
                    services.Remove(services.Single(s => s.ImplementationType == typeof(EmailWorker)));
                });
            });
            Api.CreateClient().Dispose();
            return ValueTask.CompletedTask;
        }

        public async ValueTask DisposeAsync() => await Api.DisposeAsync();
    }
}
