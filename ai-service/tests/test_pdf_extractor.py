import io

import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.services.pdf_extractor import (
    EmptyPdfError,
    EncryptedPdfError,
    InvalidPdfError,
    NoExtractableTextError,
    PdfExtractionResult,
    extract_text_from_pdf_bytes,
)


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_pdf_bytes(page_texts: list[str], password: str | None = None) -> bytes:
    """Build an in-memory PDF with optional extractable text and encryption."""
    writer = PdfWriter()

    for text in page_texts:
        page = writer.add_blank_page(width=612, height=792)

        if text:
            font = DictionaryObject(
                {
                    NameObject("/Type"): NameObject("/Font"),
                    NameObject("/Subtype"): NameObject("/Type1"),
                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                }
            )
            font_ref = writer._add_object(font)

            page[NameObject("/Resources")] = DictionaryObject(
                {
                    NameObject("/Font"): DictionaryObject(
                        {NameObject("/F1"): font_ref}
                    )
                }
            )

            content = DecodedStreamObject()
            escaped = _escape_pdf_text(text)
            content.set_data(
                f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
            )
            page[NameObject("/Contents")] = writer._add_object(content)

    if password is not None:
        writer.encrypt(password, algorithm="RC4-128")

    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def test_extracts_single_page_pdf():
    pdf_bytes = _build_pdf_bytes(["CareerPilot AI Resume Sample"])

    result = extract_text_from_pdf_bytes(pdf_bytes)

    assert isinstance(result, PdfExtractionResult)
    assert result.page_count == 1
    assert "CareerPilot AI Resume Sample" in result.text


def test_extracts_multipage_pdf_in_reading_order():
    pdf_bytes = _build_pdf_bytes(
        [
            "Page one summary",
            "Page two experience",
            "Page three education",
        ]
    )

    result = extract_text_from_pdf_bytes(pdf_bytes)

    assert result.page_count == 3
    first_pos = result.text.index("Page one summary")
    second_pos = result.text.index("Page two experience")
    third_pos = result.text.index("Page three education")
    assert first_pos < second_pos < third_pos


def test_rejects_empty_input():
    with pytest.raises(EmptyPdfError):
        extract_text_from_pdf_bytes(b"")


def test_rejects_invalid_pdf_bytes():
    with pytest.raises(InvalidPdfError):
        extract_text_from_pdf_bytes(b"not a valid pdf file")


def test_rejects_encrypted_pdf():
    pdf_bytes = _build_pdf_bytes(["Secret resume content"], password="test-password")

    with pytest.raises(EncryptedPdfError):
        extract_text_from_pdf_bytes(pdf_bytes)


def test_rejects_pdf_with_no_extractable_text():
    pdf_bytes = _build_pdf_bytes([""])

    with pytest.raises(NoExtractableTextError) as exc_info:
        extract_text_from_pdf_bytes(pdf_bytes)

    assert "OCR" in str(exc_info.value)
