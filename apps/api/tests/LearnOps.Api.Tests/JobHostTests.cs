using LearnOps.Api.Modules.Platform.Cleanup;
using LearnOps.Api.Modules.Platform.Contracts;
using LearnOps.Job;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace LearnOps.Api.Tests;

// ADR-0006: kiểm DI của JobHost dựng đủ bước dọn và nguồn thùng rác mà không cần Docker.
public sealed class JobHostTests
{
    [Fact]
    public void JobHost_dung_du_dich_vu_cho_buoc_don_va_nguon_thung_rac()
    {
        using var host = JobHost.Build([], builder =>
            builder.Configuration.AddInMemoryCollection(JobSettings.For("Host=127.0.0.1;Port=1;Database=khong-dung")));

        Assert.NotNull(host.Services.GetRequiredService<JobRunner>());
        Assert.NotNull(host.Services.GetRequiredService<CleanupRunner>());

        using var scope = host.Services.CreateScope();
        var steps = scope.ServiceProvider.GetServices<ICleanupStep>().ToList();
        var sources = scope.ServiceProvider.GetServices<ITrashSource>().ToList();

        Assert.NotEmpty(steps);
        Assert.All(
            [
                ActivityEntityType.ErrorLog,
                ActivityEntityType.Note,
                ActivityEntityType.Roadmap,
                ActivityEntityType.Week,
                ActivityEntityType.Item,
                ActivityEntityType.Homework,
            ],
            type => Assert.Contains(sources, source => source.Handles(type)));
    }
}
