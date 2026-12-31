from __future__ import annotations

import asyncio
import io

from pypdf import PdfReader
from pypdf.errors import PdfReadError

MAX_PDF_BYTES = 15 * 1024 * 1024
MAX_PDF_PAGES = 30
MAX_EXTRACTED_CHARS = 80_000
MIN_EXTRACTED_CHARS = 100
PDF_EXTRACT_TIMEOUT_SECONDS = 10.0


class PdfExtractError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


def extract_pdf_text(raw: bytes) -> tuple[str, int, list[str]]:
    """
    Trích xuất text thuần từ PDF trong RAM (không ghi đĩa, không chạy JS/render ảnh).
    Trả về (text_with_page_markers, total_pages, warnings).
    """
    if len(raw) == 0:
        raise PdfExtractError(400, "pdf_empty", "Uploaded PDF file is empty.")
    if len(raw) > MAX_PDF_BYTES:
        raise PdfExtractError(413, "pdf_too_large", "PDF file exceeds the 15 MB limit.")
    if not raw.startswith(b"%PDF-"):
        raise PdfExtractError(400, "pdf_invalid_file", "File does not appear to be a valid PDF.")

    warnings: list[str] = []
    try:
        reader = PdfReader(io.BytesIO(raw), strict=False)
        if reader.is_encrypted:
            raise PdfExtractError(422, "pdf_encrypted", "Password-protected PDFs are not supported.")
        total_pages = len(reader.pages)
    except PdfExtractError:
        raise
    except (PdfReadError, ValueError, OSError, KeyError) as exc:
        raise PdfExtractError(422, "pdf_invalid_file", "Could not read the PDF structure.") from exc

    if total_pages == 0:
        raise PdfExtractError(422, "pdf_empty", "PDF contains no pages.")

    pages_to_read = min(total_pages, MAX_PDF_PAGES)
    if total_pages > MAX_PDF_PAGES:
        warnings.append(f"Document has {total_pages} pages; only the first {MAX_PDF_PAGES} pages were read.")

    chunks: list[str] = []
    total_chars = 0
    truncated = False
    for idx in range(pages_to_read):
        try:
            page_text = (reader.pages[idx].extract_text() or "").replace("\x00", "").strip()
        except Exception:
            continue
        if not page_text:
            continue
        section = f"--- [PAGE {idx + 1}] ---\n{page_text}"
        if total_chars + len(section) > MAX_EXTRACTED_CHARS:
            remaining = MAX_EXTRACTED_CHARS - total_chars
            if remaining > 0:
                chunks.append(section[:remaining])
            truncated = True
            break
        chunks.append(section)
        total_chars += len(section) + 2

    if truncated:
        warnings.append(f"Extracted text exceeded {MAX_EXTRACTED_CHARS} characters and was truncated.")

    combined = "\n\n".join(chunks).strip()
    meaningful_len = len("".join(combined.split()))
    if meaningful_len < MIN_EXTRACTED_CHARS:
        raise PdfExtractError(
            422,
            "pdf_no_text_layer",
            "PDF has too little selectable text. Scanned image-only PDFs are not supported yet.",
        )

    return combined, total_pages, warnings


async def extract_pdf_text_async(raw: bytes) -> tuple[str, int, list[str]]:
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(extract_pdf_text, raw),
            timeout=PDF_EXTRACT_TIMEOUT_SECONDS,
        )
    except TimeoutError as exc:
        raise PdfExtractError(422, "pdf_extract_timeout", "PDF parsing timed out.") from exc
