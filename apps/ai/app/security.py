from __future__ import annotations

import hmac
import re

INTERNAL_KEY_HEADER = "x-learnops-internal-key"
CORRELATION_ID_HEADER = "x-correlation-id"
VERSION_HEADER = "X-LearnOps-Version"
SAFE_CORRELATION_ID = re.compile(r"^[A-Za-z0-9\-_.:]{1,128}$")


def verify_internal_key(provided: str | None, expected: str) -> bool:
    """So sánh khóa nội bộ theo hằng thời gian; khóa cấu hình rỗng luôn từ chối."""
    if not expected or not provided:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))


def sanitize_correlation_id(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip()
    return cleaned if SAFE_CORRELATION_ID.match(cleaned) else None
