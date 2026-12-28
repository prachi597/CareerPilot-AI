import io

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.main import app
from app.routers.documents import MAX_PDF_SIZE_BYTES

TEST_SECRET = "test-ai-service-secret-value"
ENDPOINT = "/documents/extract-text"
SECRET_HEADER = "X-AI-Service-Secret"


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


def test_extract_text_valid_pdf(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    pdf_bytes = _build_pdf_bytes(["CareerPilot AI Resume", "Python and FastAPI"])

    response = client.post(
        ENDPOINT,
        content=pdf_bytes,
        headers={
            SECRET_HEADER: TEST_SECRET,
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["page_count"] == 2
    assert "CareerPilot AI Resume" in body["text"]
    assert "Python and FastAPI" in body["text"]


def test_extract_text_rejects_missing_server_config(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_SECRET", raising=False)
    client = TestClient(app)

    response = client.post(
        ENDPOINT,
        content=b"%PDF-1.4",
        headers={SECRET_HEADER: TEST_SECRET},
    )

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "service_not_configured"


def test_extract_text_rejects_missing_secret(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    pdf_bytes = _build_pdf_bytes(["Should not be read"])

    response = client.post(
        ENDPOINT,
        content=pdf_bytes,
        headers={"Content-Type": "application/pdf"},
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


def test_extract_text_rejects_invalid_secret(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    pdf_bytes = _build_pdf_bytes(["Should not be read"])

    response = client.post(
        ENDPOINT,
        content=pdf_bytes,
        headers={
            SECRET_HEADER: "wrong-secret",
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


def test_extract_text_checks_auth_before_body_size(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    oversized = b"x" * (MAX_PDF_SIZE_BYTES + 1)

    response = client.post(
        ENDPOINT,
        content=oversized,
        headers={
            SECRET_HEADER: "wrong-secret",
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


def test_extract_text_rejects_oversized_body(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    oversized = b"%PDF-" + (b"0" * MAX_PDF_SIZE_BYTES)

    response = client.post(
        ENDPOINT,
        content=oversized,
        headers={
            SECRET_HEADER: TEST_SECRET,
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "file_too_large"


def test_extract_text_rejects_empty_body(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)

    response = client.post(
        ENDPOINT,
        content=b"",
        headers={
            SECRET_HEADER: TEST_SECRET,
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "empty_pdf"


def test_extract_text_rejects_invalid_pdf(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)

    response = client.post(
        ENDPOINT,
        content=b"not a valid pdf document",
        headers={
            SECRET_HEADER: TEST_SECRET,
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_pdf"


def test_extract_text_rejects_encrypted_pdf(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    pdf_bytes = _build_pdf_bytes(["Secret text"], password="pdf-password")

    response = client.post(
        ENDPOINT,
        content=pdf_bytes,
        headers={
            SECRET_HEADER: TEST_SECRET,
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "encrypted_pdf"


def test_extract_text_rejects_pdf_with_no_text(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    pdf_bytes = _build_pdf_bytes([""])

    response = client.post(
        ENDPOINT,
        content=pdf_bytes,
        headers={
            SECRET_HEADER: TEST_SECRET,
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "no_extractable_text"
    assert "OCR" in body["error"]["message"]


def test_extract_text_rejects_multipart_form_data(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    client = TestClient(app)
    pdf_bytes = _build_pdf_bytes(["Should not accept multipart"])

    response = client.post(
        ENDPOINT,
        files={"file": ("resume.pdf", pdf_bytes, "application/pdf")},
        headers={SECRET_HEADER: TEST_SECRET},
    )

    assert response.status_code == 415
    assert response.json()["error"]["code"] == "unsupported_media_type"
