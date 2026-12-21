using System.Data.Common;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Đánh thức worker khi có email mới, thay cho hỏi DB định kỳ (hỏi định kỳ thì Neon không bao giờ ngủ).</summary>
public sealed class EmailSignal
{
    private readonly Channel<bool> _channel =
        Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });

    public void Notify() => _channel.Writer.TryWrite(true);

    /// <summary>Chờ tới khi có tín hiệu hoặc hết thời gian; không có thời gian thì chờ mãi.</summary>
    public async Task WaitAsync(TimeSpan? timeout, TimeProvider time, CancellationToken cancellationToken)
    {
        using var timer = new CancellationTokenSource(timeout ?? Timeout.InfiniteTimeSpan, time);
        using var either = CancellationTokenSource.CreateLinkedTokenSource(timer.Token, cancellationToken);
        try
        {
            await _channel.Reader.ReadAsync(either.Token);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            // Hết thời gian chờ: tới giờ kiểm hàng đợi.
        }
    }
}

/// <summary>
/// Báo cho worker sau mỗi lần lưu hoặc commit có email mới, để bên gọi không phải nhớ tự báo.
/// Lưu trong transaction thì báo hai lần: lần đầu worker chưa thấy gì, lần sau commit mới thấy.
/// </summary>
public sealed class EmailSignalInterceptor(EmailSignal signal) : DbTransactionInterceptor, ISaveChangesInterceptor
{
    public ValueTask<int> SavedChangesAsync(
        SaveChangesCompletedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        NotifyIfQueued(eventData.Context);
        return ValueTask.FromResult(result);
    }

    public int SavedChanges(SaveChangesCompletedEventData eventData, int result)
    {
        NotifyIfQueued(eventData.Context);
        return result;
    }

    public override Task TransactionCommittedAsync(
        DbTransaction transaction, TransactionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        NotifyIfQueued(eventData.Context);
        return Task.CompletedTask;
    }

    public override void TransactionCommitted(DbTransaction transaction, TransactionEndEventData eventData) =>
        NotifyIfQueued(eventData.Context);

    private void NotifyIfQueued(DbContext? context)
    {
        if (context is not null && context.ChangeTracker.Entries<OutboxEmail>().Any())
        {
            signal.Notify();
        }
    }
}
