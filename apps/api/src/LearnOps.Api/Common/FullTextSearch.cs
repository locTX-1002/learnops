namespace LearnOps.Api.Common;

/// <summary>Chuẩn hóa từ khóa và dựng điều kiện tìm toàn văn khớp đầu từ trong PostgreSQL (BR-25).</summary>
public static class FullTextSearch
{
    public static string? NormalizeQuery(string? query)
    {
        if (query is null)
        {
            return null;
        }

        var cleaned = query.Replace("\0", "", StringComparison.Ordinal).Trim();
        return cleaned.Length == 0 ? null : cleaned;
    }

    // Ghép tsquery trong PostgreSQL từ lexeme đã tách và escape nháy đơn/backslash; từ 1 ký tự khớp nguyên.
    public static string PrefixMatchCondition(string tableAlias, string queryParamName = "q") =>
        $"""
        {tableAlias}.search_vector @@ (
            SELECT string_agg(
                '''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || ''''
                || CASE WHEN char_length(lexeme) >= 2 THEN ':*' ELSE '' END,
                ' & '
            )::tsquery
            FROM unnest(to_tsvector('simple', immutable_unaccent(@{queryParamName}))) AS t(lexeme, positions, weights)
        )
        """;
}
