namespace LearnOps.Api.Modules.Platform.Contracts;

/// <summary>Kiểm tra mật khẩu có nằm trong dữ liệu bị lộ không (BR-03, k-anonymity).</summary>
public interface IPwnedPasswordChecker
{
    Task<PwnedPasswordResult> CheckAsync(string password, CancellationToken cancellationToken = default);
}

public enum PwnedPasswordResult
{
    NotPwned,
    Pwned,
    Unavailable,
}
