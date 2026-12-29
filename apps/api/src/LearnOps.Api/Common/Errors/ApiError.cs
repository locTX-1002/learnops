namespace LearnOps.Api.Common.Errors;

/// <summary>
/// Mã lỗi cố định cho BFF, theo bảng trong docs/api/README.md. Chữ hiển thị nằm ở ErrorTexts*.resx.
/// Mã riêng của từng tính năng được thêm khi làm tính năng đó.
/// </summary>
public sealed record ApiError(int Status, string Code)
{
    public static readonly ApiError ValidationFailed = new(StatusCodes.Status400BadRequest, "validation_failed");
    public static readonly ApiError PasswordPwned = new(StatusCodes.Status400BadRequest, "password_pwned");
    public static readonly ApiError InvalidCode = new(StatusCodes.Status400BadRequest, "invalid_code");
    public static readonly ApiError Unauthenticated = new(StatusCodes.Status401Unauthorized, "unauthenticated");
    public static readonly ApiError InvalidCredentials = new(StatusCodes.Status401Unauthorized, "invalid_credentials");
    public static readonly ApiError InternalKeyInvalid = new(StatusCodes.Status401Unauthorized, "internal_key_invalid");
    public static readonly ApiError TurnstileRequired = new(StatusCodes.Status403Forbidden, "turnstile_required");
    public static readonly ApiError ReauthRequired = new(StatusCodes.Status403Forbidden, "reauth_required");
    public static readonly ApiError SignupClosed = new(StatusCodes.Status403Forbidden, "signup_closed");
    public static readonly ApiError AccountPendingDeletion = new(StatusCodes.Status403Forbidden, "account_pending_deletion");
    public static readonly ApiError NotFound = new(StatusCodes.Status404NotFound, "not_found");
    public static readonly ApiError VersionConflict = new(StatusCodes.Status409Conflict, "version_conflict");
    public static readonly ApiError AlreadyRegistered = new(StatusCodes.Status409Conflict, "already_registered");
    public static readonly ApiError ParentInTrash = new(StatusCodes.Status409Conflict, "parent_in_trash");
    public static readonly ApiError WeekRequired = new(StatusCodes.Status409Conflict, "week_required");
    public static readonly ApiError WeekLocked = new(StatusCodes.Status409Conflict, "week_locked");
    public static readonly ApiError HomeworkExists = new(StatusCodes.Status409Conflict, "homework_exists");
    public static readonly ApiError UndoConflict = new(StatusCodes.Status409Conflict, "undo_conflict");
    public static readonly ApiError UndoExpired = new(StatusCodes.Status410Gone, "undo_expired");
    public static readonly ApiError LinkExpired = new(StatusCodes.Status410Gone, "link_expired");
    public static readonly ApiError PayloadTooLarge = new(StatusCodes.Status413PayloadTooLarge, "payload_too_large");
    public static readonly ApiError Locked = new(StatusCodes.Status423Locked, "locked");
    public static readonly ApiError RateLimited = new(StatusCodes.Status429TooManyRequests, "rate_limited");
    public static readonly ApiError EmailQuotaExhausted = new(StatusCodes.Status429TooManyRequests, "email_quota_exhausted");
    public static readonly ApiError AiConsentRequired = new(StatusCodes.Status403Forbidden, "ai_consent_required");
    public static readonly ApiError AiDisabled = new(StatusCodes.Status403Forbidden, "ai_disabled");
    public static readonly ApiError AiRegionBlocked = new(StatusCodes.Status403Forbidden, "ai_region_blocked");
    public static readonly ApiError AiGenerationInProgress = new(StatusCodes.Status409Conflict, "ai_generation_in_progress");
    public static readonly ApiError AiQuotaExceeded = new(StatusCodes.Status429TooManyRequests, "ai_quota_exceeded");
    public static readonly ApiError AiPaused = new(StatusCodes.Status429TooManyRequests, "ai_paused");
    public static readonly ApiError AiUnavailable = new(StatusCodes.Status424FailedDependency, "ai_unavailable");
    public static readonly ApiError InternalError = new(StatusCodes.Status500InternalServerError, "internal_error");

    public static IReadOnlyList<ApiError> All { get; } =
    [
        ValidationFailed,
        PasswordPwned,
        InvalidCode,
        Unauthenticated,
        InvalidCredentials,
        InternalKeyInvalid,
        TurnstileRequired,
        ReauthRequired,
        SignupClosed,
        AccountPendingDeletion,
        NotFound,
        VersionConflict,
        AlreadyRegistered,
        ParentInTrash,
        WeekRequired,
        WeekLocked,
        HomeworkExists,
        UndoConflict,
        UndoExpired,
        LinkExpired,
        PayloadTooLarge,
        Locked,
        RateLimited,
        EmailQuotaExhausted,
        AiConsentRequired,
        AiDisabled,
        AiRegionBlocked,
        AiGenerationInProgress,
        AiQuotaExceeded,
        AiPaused,
        AiUnavailable,
        InternalError,
    ];

    /// <summary>Mã cho lỗi do framework trả mà chưa gắn mã riêng.</summary>
    public static ApiError FromStatus(int status) => status switch
    {
        StatusCodes.Status401Unauthorized => Unauthenticated,
        StatusCodes.Status404NotFound => NotFound,
        StatusCodes.Status413PayloadTooLarge => PayloadTooLarge,
        StatusCodes.Status429TooManyRequests => RateLimited,
        >= 400 and < 500 => ValidationFailed,
        _ => InternalError,
    };
}
