namespace LearnOps.Api.Modules.Platform.Contracts;

/// <summary>Worker không còn giữ quyền xử lý dòng email_outbox (đã quá hạn nhận và bị bên khác nhận lại).</summary>
public sealed class EmailClaimLostException(Guid outboxId)
    : Exception($"Mất quyền giữ email {outboxId} trước khi ghi dữ liệu.")
{
    public Guid OutboxId { get; } = outboxId;
}
