using System.Globalization;
using Microsoft.AspNetCore.Localization;

namespace LearnOps.Api.Common.Errors;

public static class ApiErrorsSetup
{
    public static void AddApiErrors(this IServiceCollection services)
    {
        services.AddLocalization();
        services.Configure<RequestLocalizationOptions>(options =>
        {
            // Chỉ đổi ngôn ngữ chữ; số và ngày giữ định dạng bất biến. BFF gửi ngôn ngữ của người dùng qua Accept-Language.
            options.DefaultRequestCulture = new RequestCulture(CultureInfo.InvariantCulture, new CultureInfo("vi"));
            options.SupportedCultures = [CultureInfo.InvariantCulture];
            options.SupportedUICultures = [new CultureInfo("vi"), new CultureInfo("en")];
            options.RequestCultureProviders = [new AcceptLanguageHeaderRequestCultureProvider()];
        });

        // Đăng ký trước AddProblemDetails để được chọn trước writer mặc định.
        services.AddSingleton<IProblemDetailsWriter, ApiProblemWriter>();
        services.AddProblemDetails();
        services.AddExceptionHandler(options => options.StatusCodeSelector = exception =>
            exception is BadHttpRequestException bad ? bad.StatusCode : StatusCodes.Status500InternalServerError);
    }
}
