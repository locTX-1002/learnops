using System.Text.Encodings.Web;
using System.Text.Json;
using LearnOps.Api.Data;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Email;

public sealed class EmailOutbox(LearnOpsDbContext db, TimeProvider time) : IEmailOutbox
{
    private static readonly JsonSerializerOptions Json =
        new(JsonSerializerDefaults.Web) { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public void Enqueue(EmailRequest request)
    {
        var now = time.GetUtcNow();
        db.EmailOutbox.Add(new OutboxEmail
        {
            Kind = request.Kind,
            ToEmail = request.ToEmail,
            Language = request.Language,
            UserId = request.UserId,
            RequestIp = request.RequestIp,
            Payload = request.Payload is null ? null : JsonSerializer.Serialize(request.Payload, Json),
            Priority = EmailPolicy.Priority(request.Kind),
            Status = EmailStatus.Queued,
            ScheduledFor = now,
            ExpiresAt = now + EmailPolicy.Lifetime(request.Kind),
            CreatedAt = now,
        });
    }
}
