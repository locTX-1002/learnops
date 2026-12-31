namespace LearnOps.Api.Common.Time;

public sealed record StudyDayWindow(
    DateOnly StudyDate,
    string Timezone,
    DateTimeOffset StartUtc,
    DateTimeOffset EndUtc);

/// <summary>Quy tắc ngày học mới bắt đầu lúc 4:00 sáng theo múi giờ IANA của người học (BR-65, BR-71). Ôn tập và thẻ Hôm nay dùng chung.</summary>
public static class StudyDay
{
    public const int DayStartHour = 4;
    public const int MaxTimezoneLength = 64;
    public const string DefaultTimezone = "Asia/Ho_Chi_Minh";

    public static bool TryParseIanaTimeZone(string? raw, out TimeZoneInfo zone, out string normalized)
    {
        zone = TimeZoneInfo.Utc;
        normalized = "";

        if (string.IsNullOrWhiteSpace(raw)
            || raw.Length > MaxTimezoneLength
            || raw.Trim().Length != raw.Length
            || raw.Any(char.IsControl))
        {
            return false;
        }

        // Chỉ nhận mã IANA chuẩn (chặn mã Windows như "SE Asia Standard Time" và chuỗi tự chế như "UTC+7").
        if (!TimeZoneInfo.TryConvertIanaIdToWindowsId(raw, out _))
        {
            return false;
        }

        if (!TimeZoneInfo.TryFindSystemTimeZoneById(raw, out var found))
        {
            return false;
        }

        zone = found;
        normalized = raw;
        return true;
    }

    public static DateOnly GetStudyDate(DateTimeOffset utc, TimeZoneInfo zone)
    {
        var localNow = TimeZoneInfo.ConvertTime(utc.ToUniversalTime(), zone);
        var localDate = DateOnly.FromDateTime(localNow.DateTime);
        return localNow.TimeOfDay < TimeSpan.FromHours(DayStartHour)
            ? localDate.AddDays(-1)
            : localDate;
    }

    public static StudyDayWindow GetStudyDayWindow(DateTimeOffset utcNow, TimeZoneInfo zone, string ianaId)
    {
        var studyDate = GetStudyDate(utcNow, zone);
        var startUtc = ResolveLocalDayStartUtc(studyDate, zone);
        var endUtc = ResolveLocalDayStartUtc(studyDate.AddDays(1), zone);

        return new StudyDayWindow(studyDate, ianaId, startUtc, endUtc);
    }

    public static DateTimeOffset ResolveLocalDayStartUtc(DateOnly date, TimeZoneInfo zone)
    {
        var local = new DateTime(date.Year, date.Month, date.Day, DayStartHour, 0, 0, DateTimeKind.Unspecified);

        // Nếu 4:00 sáng rơi vào khoảng nhảy qua của đổi giờ mùa hè thì tiến tới phút hợp lệ đầu tiên.
        while (zone.IsInvalidTime(local))
        {
            local = local.AddMinutes(1);
        }

        // Nếu 4:00 sáng lặp lại hai lần do lùi giờ mùa hè thì lấy lần xuất hiện sớm hơn (offset lớn hơn).
        var offset = zone.IsAmbiguousTime(local)
            ? zone.GetAmbiguousTimeOffsets(local).Max()
            : zone.GetUtcOffset(local);

        return new DateTimeOffset(local, offset).ToUniversalTime();
    }
}
