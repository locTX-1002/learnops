namespace LearnOps.Api.Common.Http;

/// <summary>
/// Xoay khóa không gián đoạn: đặt khóa mới vào INTERNAL_API_KEY và khóa cũ vào INTERNAL_API_KEY_PREVIOUS,
/// đổi khóa ở BFF, rồi bỏ INTERNAL_API_KEY_PREVIOUS.
/// </summary>
public sealed class InternalKeyOptions
{
    public const string CurrentName = "INTERNAL_API_KEY";
    public const string PreviousName = "INTERNAL_API_KEY_PREVIOUS";
    private const int MinLength = 32;

    public string? Current { get; set; }

    public string? Previous { get; set; }

    public IEnumerable<string> AcceptedKeys => string.IsNullOrEmpty(Previous) ? [Current!] : [Current!, Previous];

    public bool HasValidCurrent => Current is { Length: >= MinLength };

    public bool HasValidPrevious => string.IsNullOrEmpty(Previous) || Previous.Length >= MinLength;
}

public static class InternalKeySetup
{
    public static void AddInternalKey(this IServiceCollection services, IConfiguration configuration) =>
        services.AddOptions<InternalKeyOptions>()
            .Configure(options =>
            {
                options.Current = configuration[InternalKeyOptions.CurrentName];
                options.Previous = configuration[InternalKeyOptions.PreviousName];
            })
            .Validate(options => options.HasValidCurrent, $"{InternalKeyOptions.CurrentName} phải có ít nhất 32 ký tự (xem .env.example).")
            .Validate(options => options.HasValidPrevious, $"{InternalKeyOptions.PreviousName} phải để trống hoặc có ít nhất 32 ký tự.")
            .ValidateOnStart();
}
