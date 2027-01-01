using System.Data;
using System.Data.Common;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Notes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace LearnOps.Api.Tests;

public sealed class NoteTitleQueryTests
{
    // Hàng đợi ôn thẻ đọc tiêu đề mọi ghi chú (tới 200 KB mỗi cái) nên phải cắt ngay trong SQL.
    [Fact]
    public async Task Lay_tieu_de_chi_tai_phan_dau_cua_noi_dung()
    {
        var recorder = new Recorder();
        await using var db = new LearnOpsDbContext(new DbContextOptionsBuilder<LearnOpsDbContext>()
            .UseNpgsql("Host=unused")
            .UseSnakeCaseNamingConvention()
            .AddInterceptors(recorder, new NoConnection())
            .Options);

        await new NoteContentReader(db).GetActiveNoteTitlesAsync(Guid.NewGuid(), cancellationToken: TestContext.Current.CancellationToken);

        Assert.Matches(@"substring\(ltrim\(n\.content_md", recorder.Sql);
    }

    // Chặn mở kết nối và chạy lệnh để soi câu SQL mà không cần Postgres.
    private sealed class NoConnection : DbConnectionInterceptor
    {
        public override ValueTask<InterceptionResult> ConnectionOpeningAsync(
            DbConnection connection, ConnectionEventData eventData, InterceptionResult result,
            CancellationToken cancellationToken = default) => ValueTask.FromResult(InterceptionResult.Suppress());
    }

    private sealed class Recorder : DbCommandInterceptor
    {
        public string Sql { get; private set; } = "";

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            Sql = command.CommandText;
            return ValueTask.FromResult(InterceptionResult<DbDataReader>.SuppressWithResult(new DataTable().CreateDataReader()));
        }
    }
}
