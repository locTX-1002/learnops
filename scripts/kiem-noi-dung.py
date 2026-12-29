"""Kiểm nội dung khóa mẫu: bản Việt và bản Anh phải khớp nhau, bài soạn đầy đủ phải đủ phần.

Chạy: python scripts/kiem-noi-dung.py [thư mục chứa roadmap-templates.*.json]
Bài có tiêu đề "# ..." là bài soạn đầy đủ. Bài còn ngắn chỉ kiểm phần chung và được đếm lại.
"""
import json
import re
import sys
from pathlib import Path

DEFAULT = Path(__file__).resolve().parent.parent / "apps/api/src/LearnOps.Api/Modules/Roadmaps/Templates"
MAX_LENGTH = 10_000  # RoadmapPolicy.MaxItemDescriptionLength
MIN_WORDS = 400
LABELS = {
    "vi": {"goal": "Xong khi", "steps": "Các bước", "answers": "Đáp án", "more": "Đọc thêm",
           "example": "Ví dụ", "mistakes": "Những chỗ hay sai", "check": "Thử nhanh"},
    "en": {"goal": "Done when", "steps": "Steps", "answers": "Answers", "more": "Read more",
           "example": "Example", "mistakes": "Common mistakes", "check": "Quick check"},
}
FENCE = re.compile(r"^```(\w*)\n.*?^```[ \t]*$", re.S | re.M)


def headings(text):
    return re.findall(r"^# (.+)$", FENCE.sub("", text), re.M)


def section(text, title):
    """Phần chữ từ tiêu đề `title` tới tiêu đề kế tiếp."""
    found = re.search(rf"^# {re.escape(title)}\n(.*?)(?=^# |\Z)", text, re.S | re.M)
    return found[1] if found else ""


def check_lesson(text, locale):
    labels, errors = LABELS[locale], []
    if len(text) > MAX_LENGTH:
        errors.append(f"dài {len(text)} ký tự, tối đa {MAX_LENGTH}")
    if text.count("```") % 2:
        errors.append("khối code chưa đóng")
    goals = [p for p in re.split(r"\n{2,}", text) if p.startswith(f"**{labels['goal']}:** ")]
    if len(goals) != 1:
        errors.append(f'cần đúng một đoạn riêng mở đầu bằng "**{labels["goal"]}:**", đang có {len(goals)}')
    for url in re.findall(r"\]\(([^)]*)\)", text):
        if not url.startswith("https://"):
            errors.append(f"link không phải https: {url}")
    if not headings(text):
        return errors

    prose = FENCE.sub("", text)
    if len(prose.split()) < MIN_WORDS:
        errors.append(f"bài soạn đầy đủ cần ít nhất {MIN_WORDS} từ, đang có {len(prose.split())}")
    if prose.lstrip().startswith("#"):
        errors.append("đoạn đầu phải nói học để làm gì, không mở bằng tiêu đề")
    if not any(h.startswith(labels["example"]) for h in headings(text)):
        errors.append(f'thiếu phần "{labels["example"]}"')
    if not section(text, labels["mistakes"]).strip():
        errors.append(f'thiếu phần "{labels["mistakes"]}"')
    for key in ("steps", "more"):
        if f"**{labels[key]}:**" not in text:
            errors.append(f'thiếu "**{labels[key]}:**"')
    if not re.search(r"^\*\*Video:\*\* \[.+?\]\(https://www\.youtube\.com/watch\?v=[\w-]{11}\)", text, re.M):
        errors.append('thiếu dòng "**Video:**" có link YouTube')
    questions, _, answers = section(text, labels["check"]).partition(f"**{labels['answers']}:**")
    counts = [len(re.findall(r"^\d+\. ", part, re.M)) for part in (questions, answers)]
    if counts != [3, 3]:
        errors.append(f"phần thử nhanh cần 3 câu hỏi và 3 đáp án, đang có {counts[0]} và {counts[1]}")
    return errors


def shape(item):
    """Những gì hai ngôn ngữ phải giống nhau. Video chỉ so chỗ đặt, như RoadmapTemplateCatalog.ComparableLinks, sai thì API không khởi động."""
    text = item.get("descriptionMd") or ""
    links = re.findall(r"\]\(([^)]*)\)", text)
    return {
        "resourceUrl": item.get("resourceUrl"),
        "play": item.get("play"),
        "số tiêu đề": len(headings(text)),
        "khối code": [found[1] for found in FENCE.finditer(text)],
        "link": ["video" if url.startswith("https://www.youtube.com/watch?v=") else url for url in links],
    }


def check(folder):
    data = {locale: json.loads((folder / f"roadmap-templates.{locale}.json").read_text("utf-8-sig"))["items"]
            for locale in LABELS}
    errors, full, total = [], 0, 0
    if [[len(w["items"]) for w in c["weeks"]] for c in data["vi"]] != [[len(w["items"]) for w in c["weeks"]] for c in data["en"]]:
        return ["bản Việt và bản Anh lệch số khóa, số tuần hoặc số bài"], 0, 0
    for vi_course, en_course in zip(data["vi"], data["en"]):
        for w, (vi_week, en_week) in enumerate(zip(vi_course["weeks"], en_course["weeks"]), 1):
            for i, pair in enumerate(zip(vi_week["items"], en_week["items"]), 1):
                where = f"{vi_course['id']} tuần {w} bài {i}"
                total += 1
                full += bool(headings(pair[0].get("descriptionMd") or ""))
                for locale, item in zip(LABELS, pair):
                    errors += [f"{where} ({locale}): {e}" for e in check_lesson(item.get("descriptionMd") or "", locale)]
                vi_shape, en_shape = map(shape, pair)
                errors += [f"{where}: {key} khác nhau giữa bản Việt và bản Anh" for key in vi_shape if vi_shape[key] != en_shape[key]]
    return errors, full, total


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    problems, full_count, total_count = check(Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT)
    for problem in problems:
        print("LỖI", problem)
    print(f"{len(problems)} lỗi. {full_count}/{total_count} bài đã soạn đầy đủ.")
    sys.exit(1 if problems else 0)
