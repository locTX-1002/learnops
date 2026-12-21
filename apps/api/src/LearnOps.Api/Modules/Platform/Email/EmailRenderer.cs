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
        var paragraphs = string.Concat(content.Paragraphs.Select(text => $"<p style=\"margin:0 0 16px\">{Html.Encode(text)}</p>"));
        var html = $"""
            <!doctype html>
            <html><head><meta charset="utf-8"><title>{Html.Encode(content.Subject)}</title></head>
            <body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2933">
            <div style="max-width:560px;margin:0 auto">
            <p style="margin:0 0 24px;font-size:18px;font-weight:bold">LearnOps</p>
            {paragraphs}
            </div></body></html>
            """;
        return new EmailMessage(to, content.Subject, string.Join("\n\n", content.Paragraphs) + "\n", html);
    }
}
