using System.Text.Json;
using System.Text.Json.Serialization;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Phân biệt trường bị bỏ qua khỏi JSON với trường được gửi tường minh là null khi PATCH.</summary>
[JsonConverter(typeof(PatchValueJsonConverterFactory))]
public readonly record struct PatchValue<T>(bool HasValue, T? Value)
{
    public static PatchValue<T> Unset => default;

    public static PatchValue<T> From(T? value) => new(true, value);
}

public sealed class PatchValueJsonConverterFactory : JsonConverterFactory
{
    public override bool CanConvert(Type typeToConvert) =>
        typeToConvert.IsGenericType && typeToConvert.GetGenericTypeDefinition() == typeof(PatchValue<>);

    public override JsonConverter CreateConverter(Type typeToConvert, JsonSerializerOptions options)
    {
        var valueType = typeToConvert.GetGenericArguments()[0];
        var converterType = typeof(PatchValueJsonConverter<>).MakeGenericType(valueType);
        return (JsonConverter)Activator.CreateInstance(converterType)!;
    }
}

public sealed class PatchValueJsonConverter<T> : JsonConverter<PatchValue<T>>
{
    // Phải bật HandleNull để System.Text.Json gọi Read() thay vì bỏ qua khi client gửi null.
    public override bool HandleNull => true;

    public override PatchValue<T> Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Null)
        {
            return PatchValue<T>.From(default);
        }

        var value = JsonSerializer.Deserialize<T>(ref reader, options);
        return PatchValue<T>.From(value);
    }

    public override void Write(Utf8JsonWriter writer, PatchValue<T> value, JsonSerializerOptions options)
    {
        if (!value.HasValue || value.Value is null)
        {
            writer.WriteNullValue();
            return;
        }

        JsonSerializer.Serialize(writer, value.Value, options);
    }
}

public sealed record CreateWeekRequest(string? Name, int? Position, int? StructureVersion);

public sealed record CreateWeekResponse(
    Guid Id,
    int Position,
    string? Name,
    int Version,
    int StructureVersion);

public sealed class RenameWeekRequest
{
    public PatchValue<string?> Name { get; init; }

    public int? Version { get; init; }
}

public sealed record RenameWeekResponse(
    Guid Id,
    string? Name,
    int Version);

public sealed record CreateItemRequest(
    string? Title,
    string? DescriptionMd,
    string? ResourceUrl);

public sealed record CreateItemResponse(
    Guid Id,
    int Position,
    string Title,
    string Status,
    int Version,
    int NoteCount,
    int ErrorLogCount,
    int WeekPercent,
    int RoadmapPercent);

public sealed class UpdateItemRequest
{
    public PatchValue<string> Title { get; init; }

    public PatchValue<string?> DescriptionMd { get; init; }

    public PatchValue<string?> ResourceUrl { get; init; }

    public PatchValue<string> Status { get; init; }

    public int? Version { get; init; }
}

public sealed record UpdateItemResponse(
    Guid Id,
    string Status,
    int Version,
    int WeekPercent,
    int RoadmapPercent);

public sealed record UpdateItemPatch(
    PatchValue<string> Title,
    PatchValue<string?> DescriptionMd,
    PatchValue<string?> ResourceUrl,
    PatchValue<ItemStatus> Status);

public enum MutationStatus
{
    Ok,
    NotFound,
    Conflict,
    PositionOutOfRange,
}

public sealed record CreateWeekResult(
    MutationStatus Status,
    CreateWeekResponse? Week = null,
    int? CurrentVersion = null)
{
    public static CreateWeekResult Ok(CreateWeekResponse week) => new(MutationStatus.Ok, Week: week);

    public static CreateWeekResult NotFound() => new(MutationStatus.NotFound);

    public static CreateWeekResult Conflict(int currentVersion) => new(MutationStatus.Conflict, CurrentVersion: currentVersion);

    public static CreateWeekResult PositionOutOfRange() => new(MutationStatus.PositionOutOfRange);
}

public sealed record RenameWeekResult(
    MutationStatus Status,
    RenameWeekResponse? Week = null,
    int? CurrentVersion = null)
{
    public static RenameWeekResult Ok(RenameWeekResponse week) => new(MutationStatus.Ok, Week: week);

    public static RenameWeekResult NotFound() => new(MutationStatus.NotFound);

    public static RenameWeekResult Conflict(int currentVersion) => new(MutationStatus.Conflict, CurrentVersion: currentVersion);
}

public sealed record UpdateItemResult(
    MutationStatus Status,
    UpdateItemResponse? Item = null,
    int? CurrentVersion = null)
{
    public static UpdateItemResult Ok(UpdateItemResponse item) => new(MutationStatus.Ok, Item: item);

    public static UpdateItemResult NotFound() => new(MutationStatus.NotFound);

    public static UpdateItemResult Conflict(int currentVersion) => new(MutationStatus.Conflict, CurrentVersion: currentVersion);
}

internal sealed record WeekCreatedSnapshot(int Position, string? Name);

internal sealed record WeekNameSnapshot(string? Name);

internal sealed record ItemCreatedSnapshot(
    Guid WeekId,
    int Position,
    string Title,
    string Status,
    string? ResourceUrl,
    bool HasDescription);

internal sealed record ItemStatusSnapshot(string Status);
