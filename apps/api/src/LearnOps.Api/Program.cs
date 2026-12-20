var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHealthChecks();

var app = builder.Build();

// Render gọi /health để biết API đã sẵn sàng (ADR-0006); không cần khóa nội bộ (ADR-0004).
app.MapHealthChecks("/health");

app.Run();
