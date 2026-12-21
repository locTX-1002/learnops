namespace LearnOps.Api.Common;

/// <summary>Đọc file .env ở gốc repo, chỉ dùng khi dev. Bản deploy đặt biến môi trường thật (ADR-0006).</summary>
public static class EnvFile
{
    public static void AddEnvFile(this ConfigurationManager configuration, string startDirectory)
    {
        for (var directory = new DirectoryInfo(startDirectory); directory is not null; directory = directory.Parent)
        {
            var path = Path.Combine(directory.FullName, ".env");
            if (File.Exists(path))
            {
                configuration.AddInMemoryCollection(Parse(File.ReadLines(path)));

                // Biến môi trường thật vẫn thắng giá trị trong file.
                configuration.AddEnvironmentVariables();
                return;
            }
        }
    }

    public static Dictionary<string, string?> Parse(IEnumerable<string> lines)
    {
        var values = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        foreach (var line in lines)
        {
            var separator = line.IndexOf('=', StringComparison.Ordinal);
            if (separator > 0 && !line.StartsWith('#'))
            {
                values[line[..separator].Trim().Replace("__", ":", StringComparison.Ordinal)] = line[(separator + 1)..].Trim();
            }
        }

        return values;
    }
}
