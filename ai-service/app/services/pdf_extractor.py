from dataclasses import dataclass
import io

from pypdf import PdfReader
from pypdf.errors import FileNotDecryptedError, PdfReadError


class PdfExtractionError(Exception):
    """Base error raised when text cannot be extracted from a PDF."""

    code = "pdf_extraction_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class EmptyPdfError(PdfExtractionError):
    """Raised when the provided PDF input is empty or not bytes."""

    code = "empty_pdf"


class InvalidPdfError(PdfExtractionError):
    """Raised when the provided bytes cannot be parsed as a valid PDF."""

    code = "invalid_pdf"


class EncryptedPdfError(PdfExtractionError):
    """Raised when the PDF is password-protected or encrypted."""

    code = "encrypted_pdf"


class NoExtractableTextError(PdfExtractionError):
    """Raised when a PDF contains no extractable text (for example, a scanned PDF)."""

    code = "no_extractable_text"


@dataclass(frozen=True)
class PdfExtractionResult:
    """Structured result returned after extracting text from a PDF."""

    text: str
    page_count: int


def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> PdfExtractionResult:
    """Extract text in reading order from all pages of a PDF byte payload.

    This function never logs or prints PDF contents.
    """
    if not isinstance(pdf_bytes, (bytes, bytearray)) or len(pdf_bytes) == 0:
        raise EmptyPdfError("PDF input is empty. Please provide a non-empty PDF file.")

    try:
        reader = PdfReader(io.BytesIO(bytes(pdf_bytes)))
    except FileNotDecryptedError as exc:
        raise EncryptedPdfError(
            "This PDF is encrypted or password-protected. Please upload an unlocked PDF."
        ) from exc
    except (PdfReadError, Exception) as exc:
        raise InvalidPdfError(
            "The uploaded file is corrupted or not a valid PDF document."
        ) from exc

    if reader.is_encrypted:
        raise EncryptedPdfError(
            "This PDF is encrypted or password-protected. Please upload an unlocked PDF."
        )

    try:
        pages = reader.pages
        page_count = len(pages)
    except FileNotDecryptedError as exc:
        raise EncryptedPdfError(
            "This PDF is encrypted or password-protected. Please upload an unlocked PDF."
        ) from exc
    except (PdfReadError, Exception) as exc:
        raise InvalidPdfError(
            "The uploaded file is corrupted or not a valid PDF document."
        ) from exc

    if page_count == 0:
        raise NoExtractableTextError(
            "This PDF has no extractable text. OCR is needed for scanned or image-based PDFs."
        )

    extracted_pages: list[str] = []

    for page in pages:
        try:
            page_text = (page.extract_text() or "").strip()
        except FileNotDecryptedError as exc:
            raise EncryptedPdfError(
                "This PDF is encrypted or password-protected. Please upload an unlocked PDF."
            ) from exc
        except (PdfReadError, Exception) as exc:
            raise InvalidPdfError(
                "The uploaded file is corrupted or not a valid PDF document."
            ) from exc

        if page_text:
            extracted_pages.append(page_text)

    combined_text = "\n\n".join(extracted_pages).strip()

    if not combined_text:
        raise NoExtractableTextError(
            "No extractable text was found in this PDF. OCR is needed for scanned or image-based PDFs."
        )

    return PdfExtractionResult(text=combined_text, page_count=page_count)
