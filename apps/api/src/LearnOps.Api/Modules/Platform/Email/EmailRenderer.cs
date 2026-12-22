using System.Text.Encodings.Web;
using System.Text.Unicode;
using LearnOps.Api.Modules.Platform.Contracts;

namespace LearnOps.Api.Modules.Platform.Email;

/// <summary>Dựng bản chữ và bản HTML từ cùng nội dung. Mọi chữ đều mã hóa HTML vì có phần do người dùng gửi lên.</summary>
public static class EmailRenderer
{
    private static readonly HtmlEncoder Html = HtmlEncoder.Create(UnicodeRanges.All);

    public static EmailMessage Render(string to, EmailContent content)
    {
        var paragraphs = RenderParagraphs(content.Paragraphs);
        var hasAction = !string.IsNullOrWhiteSpace(content.ActionUrl)
            && !string.IsNullOrWhiteSpace(content.ActionLabel)
            && IsHttpUrl(content.ActionUrl);
        var actionHtml = hasAction
            ? $"<p style=\"margin:0 0 16px\"><a href=\"{Html.Encode(content.ActionUrl!)}\" style=\"display:inline-block;padding:12px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold\">{Html.Encode(content.ActionLabel!)}</a></p>"
            : "";
        var footerHtml = content.FooterParagraphs is { Count: > 0 } ? RenderParagraphs(content.FooterParagraphs) : "";

        var html = $"""
            <!doctype html>
            <html><head><meta charset="utf-8"><title>{Html.Encode(content.Subject)}</title></head>
            <body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2933">
            <div style="max-width:560px;margin:0 auto">
            <p style="margin:0 0 24px;font-size:18px;font-weight:bold">LearnOps</p>
            {paragraphs}{actionHtml}{footerHtml}
            </div></body></html>
            """;

        var textParts = new List<string>(content.Paragraphs);
        if (hasAction)
        {
            textParts.Add($"{content.ActionLabel}: {content.ActionUrl}");
        }

        if (content.FooterParagraphs is { Count: > 0 })
        {
            textParts.AddRange(content.FooterParagraphs);
        }

        return new EmailMessage(to, content.Subject, string.Join("\n\n", textParts) + "\n", html);
    }

    private static string RenderParagraphs(IReadOnlyList<string> paragraphs) =>
        string.Concat(paragraphs.Select(text => $"<p style=\"margin:0 0 16px\">{Html.Encode(text)}</p>"));

    private static bool IsHttpUrl(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
}
