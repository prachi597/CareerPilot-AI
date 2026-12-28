import hmac
import logging
import os

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.services.pdf_extractor import (
    EmptyPdfError,
    EncryptedPdfError,
    InvalidPdfError,
    NoExtractableTextError,
    PdfExtractionError,
    extract_text_from_pdf_bytes,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/documents", tags=["documents"])

MAX_PDF_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_MEDIA_TYPES = {"", "application/pdf", "application/octet-stream"}

ERROR_STATUS_CODES: dict[type[PdfExtractionError], int] = {
    EmptyPdfError: 400,
    InvalidPdfError: 400,
    EncryptedPdfError: 422,
    NoExtractableTextError: 422,
}


class ExtractTextResponse(BaseModel):
    text: str
    page_count: int


def _error_response(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
            }
        },
    )


def _verify_service_secret(provided_secret: str | None) -> JSONResponse | None:
    expected_secret = os.environ.get("AI_SERVICE_SECRET")

    if not expected_secret or not expected_secret.strip():
        return _error_response(
            500,
            "service_not_configured",
            "AI service authentication is not configured.",
        )

    if not provided_secret:
        return _error_response(
            401,
            "unauthorized",
            "Missing or invalid AI service secret.",
        )

    is_valid = hmac.compare_digest(
        provided_secret.encode("utf-8"),
        expected_secret.encode("utf-8"),
    )
    if not is_valid:
        return _error_response(
            401,
            "unauthorized",
            "Missing or invalid AI service secret.",
        )

    return None


@router.post("/extract-text", response_model=ExtractTextResponse)
async def extract_text(
    request: Request,
    x_ai_service_secret: str | None = Header(
        default=None, alias="X-AI-Service-Secret"
    ),
):
    # Verify authentication before touching the request body.
    auth_error = _verify_service_secret(x_ai_service_secret)
    if auth_error is not None:
        return auth_error

    content_type_header = request.headers.get("content-type", "")
    media_type = content_type_header.split(";", 1)[0].strip().lower()
    if media_type not in ALLOWED_MEDIA_TYPES:
        return _error_response(
            415,
            "unsupported_media_type",
            "Send raw PDF bytes in the request body, not multipart form data.",
        )

    content_length_header = request.headers.get("content-length")
    if content_length_header is not None:
        try:
            content_length = int(content_length_header)
        except ValueError:
            return _error_response(
                400,
                "invalid_content_length",
                "Content-Length header must be a valid integer.",
            )

        if content_length < 0:
            return _error_response(
                400,
                "invalid_content_length",
                "Content-Length header must be a non-negative integer.",
            )

        if content_length > MAX_PDF_SIZE_BYTES:
            return _error_response(
                413,
                "file_too_large",
                "PDF payload must not exceed 5 MB.",
            )

    chunks: list[bytes] = []
    total_bytes = 0

    async for chunk in request.stream():
        if not chunk:
            continue
        total_bytes += len(chunk)
        if total_bytes > MAX_PDF_SIZE_BYTES:
            return _error_response(
                413,
                "file_too_large",
                "PDF payload must not exceed 5 MB.",
            )
        chunks.append(chunk)

    pdf_bytes = b"".join(chunks)

    try:
        result = extract_text_from_pdf_bytes(pdf_bytes)
    except PdfExtractionError as exc:
        status_code = ERROR_STATUS_CODES.get(type(exc), 400)
        return _error_response(status_code, exc.code, exc.message)
    except Exception as exc:
        logger.error("Unexpected PDF extraction error (%s)", type(exc).__name__)
        return _error_response(
            500,
            "extraction_failed",
            "Unable to extract text from the PDF document.",
        )

    return ExtractTextResponse(text=result.text, page_count=result.page_count)
