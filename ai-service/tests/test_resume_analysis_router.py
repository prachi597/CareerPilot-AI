import json

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

import app.routers.resume_analysis as resume_analysis_router
from app.routers.resume_analysis import MAX_REQUEST_BODY_BYTES
from app.services.llm_client import (
    LlmAuthenticationError,
    LlmConfigurationError,
    LlmConnectionError,
    LlmRateLimitError,
    LlmResponseError,
    LlmTimeoutError,
)
from app.services.resume_analyzer import (
    MAX_RESUME_TEXT_LENGTH,
    MAX_TARGET_ROLE_LENGTH,
    ExtractedProfile,
    InvalidAnalysisOutputError,
    InvalidResumeInputError,
    ResumeAnalysisOutput,
    ResumeAnalysisResult,
    ResumeSuggestion,
)

TEST_SECRET = "dummy-ai-service-secret"
SECRET_HEADER = "X-AI-Service-Secret"
ENDPOINT = "/resumes/analyze"
SAMPLE_RESUME_TEXT = (
    "Priya Student\n"
    "B.Tech Computer Science\n"
    "Skills: Python, FastAPI, PostgreSQL\n"
    "Projects: CareerPilot AI"
)
SAMPLE_MODEL_NAME = "dummy-groq-model"


def _create_test_client() -> TestClient:
    app = FastAPI()
    app.include_router(resume_analysis_router.router)
    return TestClient(app)


def _make_mock_result() -> ResumeAnalysisResult:
    analysis = ResumeAnalysisOutput(
        overall_score=84,
        summary="Strong backend foundation with relevant API and database projects.",
        strengths=["Hands-on FastAPI and PostgreSQL project experience"],
        weaknesses=["Missing measurable impact metrics in project descriptions"],
        suggestions=[
            ResumeSuggestion(
                area="Impact",
                priority="high",
                action="Add concrete metrics describing latency, coverage, or scale.",
            )
        ],
        extracted_profile=ExtractedProfile(
            skills=["Python", "FastAPI", "PostgreSQL"],
            education=["B.Tech Computer Science"],
            experience_years=0,
            projects=["CareerPilot AI"],
        ),
    )
    return ResumeAnalysisResult(analysis=analysis, model_name=SAMPLE_MODEL_NAME)


def _fail_if_analyze_called(monkeypatch: pytest.MonkeyPatch) -> None:
    async def should_not_be_called(resume_text: str, target_role: str | None = None):
        raise AssertionError("analyze_resume should not be called")

    monkeypatch.setattr(
        resume_analysis_router,
        "analyze_resume",
        should_not_be_called,
    )


def _auth_headers(secret: str | None = TEST_SECRET, content_type: str = "application/json") -> dict[str, str]:
    headers = {"Content-Type": content_type}
    if secret is not None:
        headers[SECRET_HEADER] = secret
    return headers


def test_analyze_resume_success(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    captured: dict = {}
    mock_result = _make_mock_result()

    async def fake_analyze(resume_text: str, target_role: str | None = None):
        captured["resume_text"] = resume_text
        captured["target_role"] = target_role
        return mock_result

    monkeypatch.setattr(resume_analysis_router, "analyze_resume", fake_analyze)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={
            "resume_text": SAMPLE_RESUME_TEXT,
            "target_role": "Backend Developer",
        },
        headers=_auth_headers(),
    )

    assert response.status_code == 200
    body = response.json()
    assert body == {
        "overall_score": 84,
        "summary": mock_result.analysis.summary,
        "strengths": mock_result.analysis.strengths,
        "weaknesses": mock_result.analysis.weaknesses,
        "suggestions": [
            {
                "area": "Impact",
                "priority": "high",
                "action": "Add concrete metrics describing latency, coverage, or scale.",
            }
        ],
        "extracted_profile": {
            "skills": ["Python", "FastAPI", "PostgreSQL"],
            "education": ["B.Tech Computer Science"],
            "experience_years": 0,
            "projects": ["CareerPilot AI"],
        },
        "model_name": SAMPLE_MODEL_NAME,
    }
    assert captured["resume_text"] == SAMPLE_RESUME_TEXT
    assert captured["target_role"] == "Backend Developer"
    assert TEST_SECRET not in response.text
    assert SAMPLE_RESUME_TEXT not in response.text


def test_rejects_missing_server_secret_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AI_SERVICE_SECRET", raising=False)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={"resume_text": SAMPLE_RESUME_TEXT},
        headers=_auth_headers(),
    )

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "service_not_configured"
    assert TEST_SECRET not in response.text


def test_rejects_missing_request_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={"resume_text": SAMPLE_RESUME_TEXT},
        headers=_auth_headers(secret=None),
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"
    assert TEST_SECRET not in response.text


def test_rejects_incorrect_request_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={"resume_text": SAMPLE_RESUME_TEXT},
        headers=_auth_headers(secret="wrong-secret"),
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"
    assert TEST_SECRET not in response.text


def test_auth_rejected_before_json_parsing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        content=b"{not valid json",
        headers=_auth_headers(secret="wrong-secret"),
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


def test_rejects_unsupported_content_type(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        content=json.dumps({"resume_text": SAMPLE_RESUME_TEXT}).encode("utf-8"),
        headers=_auth_headers(content_type="text/plain"),
    )

    assert response.status_code == 415
    assert response.json()["error"]["code"] == "unsupported_media_type"


@pytest.mark.parametrize(
    "raw_body,expected_code",
    [
        (b"", "invalid_json"),
        (b"{malformed", "invalid_json"),
        (b"[]", "invalid_request"),
    ],
)
def test_rejects_empty_malformed_and_non_object_json(
    monkeypatch: pytest.MonkeyPatch,
    raw_body: bytes,
    expected_code: str,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        content=raw_body,
        headers=_auth_headers(),
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == expected_code


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"resume_text": ""},
        {"resume_text": "   \n\t  "},
        {"resume_text": "x" * (MAX_RESUME_TEXT_LENGTH + 1)},
        {"resume_text": SAMPLE_RESUME_TEXT, "target_role": "r" * (MAX_TARGET_ROLE_LENGTH + 1)},
        {"resume_text": SAMPLE_RESUME_TEXT, "target_role": ""},
        {"resume_text": SAMPLE_RESUME_TEXT, "extra_field": "not-allowed"},
    ],
)
def test_rejects_invalid_request_payloads(
    monkeypatch: pytest.MonkeyPatch,
    payload: dict,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json=payload,
        headers=_auth_headers(),
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"
    assert SAMPLE_RESUME_TEXT not in response.text


def test_rejects_oversized_request_body(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_analyze_called(monkeypatch)
    client = _create_test_client()
    oversized_body = b"{" + (b" " * MAX_REQUEST_BODY_BYTES) + b"}"

    response = client.post(
        ENDPOINT,
        content=oversized_body,
        headers=_auth_headers(),
    )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


@pytest.mark.parametrize(
    "error,expected_status,expected_code",
    [
        (InvalidResumeInputError("raw-input-detail"), 400, "invalid_resume_input"),
        (LlmConfigurationError("raw-config-secret-detail"), 503, "llm_not_configured"),
        (LlmAuthenticationError("raw-api-key-detail"), 502, "llm_auth_error"),
        (LlmRateLimitError("raw-rate-limit-detail"), 429, "ai_rate_limited"),
        (LlmTimeoutError("raw-timeout-detail"), 504, "ai_service_timeout"),
        (LlmConnectionError("raw-connection-detail"), 502, "ai_service_unavailable"),
        (LlmResponseError("raw-provider-response-detail"), 502, "ai_invalid_response"),
        (InvalidAnalysisOutputError("raw-invalid-output-detail"), 502, "ai_invalid_response"),
    ],
)
def test_maps_known_errors_safely(
    monkeypatch: pytest.MonkeyPatch,
    error: Exception,
    expected_status: int,
    expected_code: str,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)

    async def failing_analyze(resume_text: str, target_role: str | None = None):
        raise error

    monkeypatch.setattr(resume_analysis_router, "analyze_resume", failing_analyze)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={"resume_text": SAMPLE_RESUME_TEXT},
        headers=_auth_headers(),
    )

    assert response.status_code == expected_status
    assert response.json()["error"]["code"] == expected_code
    assert str(error) not in response.text
    assert TEST_SECRET not in response.text
    assert SAMPLE_RESUME_TEXT not in response.text


def test_unexpected_exception_returns_safe_500(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    secret_exception_detail = "internal-db-or-api-key-leak"

    async def crashing_analyze(resume_text: str, target_role: str | None = None):
        raise RuntimeError(secret_exception_detail)

    monkeypatch.setattr(resume_analysis_router, "analyze_resume", crashing_analyze)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={"resume_text": SAMPLE_RESUME_TEXT},
        headers=_auth_headers(),
    )

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "resume_analysis_failed"
    assert secret_exception_detail not in response.text
    assert TEST_SECRET not in response.text
    assert SAMPLE_RESUME_TEXT not in response.text


def test_maps_inherited_exception_subclass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)

    class CustomLlmTimeoutError(LlmTimeoutError):
        pass

    raw_detail = "internal-timeout-subclass-detail"

    async def failing_analyze(resume_text: str, target_role: str | None = None):
        raise CustomLlmTimeoutError(raw_detail)

    monkeypatch.setattr(resume_analysis_router, "analyze_resume", failing_analyze)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={"resume_text": SAMPLE_RESUME_TEXT},
        headers=_auth_headers(),
    )

    assert response.status_code == 504
    assert response.json()["error"]["code"] == "ai_service_timeout"
    assert raw_detail not in response.text
    assert TEST_SECRET not in response.text
    assert SAMPLE_RESUME_TEXT not in response.text


def test_accepts_max_length_unicode_escaped_request_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    unicode_resume = "漢" * MAX_RESUME_TEXT_LENGTH
    raw_body = json.dumps({"resume_text": unicode_resume}, ensure_ascii=True).encode(
        "utf-8"
    )
    captured: dict = {}
    mock_result = _make_mock_result()

    async def fake_analyze(resume_text: str, target_role: str | None = None):
        captured["resume_text"] = resume_text
        return mock_result

    monkeypatch.setattr(resume_analysis_router, "analyze_resume", fake_analyze)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        content=raw_body,
        headers=_auth_headers(),
    )

    assert response.status_code == 200
    assert captured["resume_text"] == unicode_resume
    assert len(captured["resume_text"]) == MAX_RESUME_TEXT_LENGTH
