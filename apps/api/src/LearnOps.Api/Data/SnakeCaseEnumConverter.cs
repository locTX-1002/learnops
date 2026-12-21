using System.Text.Json;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace LearnOps.Api.Data;

/// <summary>Lưu enum vào cột varchar dạng snake_case như ERD ghi, ví dụ TokenReuse thành "token_reuse".</summary>
public sealed class SnakeCaseEnumConverter<T>() : ValueConverter<T, string>(value => ToText(value), text => FromText(text))
    where T : struct, Enum
{
    private static readonly Dictionary<T, string> Texts =
        Enum.GetValues<T>().ToDictionary(value => value, value => JsonNamingPolicy.SnakeCaseLower.ConvertName(value.ToString()));

    private static readonly Dictionary<string, T> Values = Texts.ToDictionary(pair => pair.Value, pair => pair.Key);

    private static string ToText(T value) => Texts[value];

    private static T FromText(string text) => Values[text];
}
