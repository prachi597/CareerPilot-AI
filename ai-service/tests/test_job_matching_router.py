import json

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

import app.routers.job_matching as job_matching_router
from app.routers.job_matching import MAX_REQUEST_BODY_BYTES
from app.services.job_matcher import (
    InvalidJobMatchInputError,
    InvalidMatchOutputError,
    JobMatchOutput,
    JobMatchResult,
    MatchRecommendation,
    QualificationMatch,
    RelevantExperience,
)
from app.services.llm_client import (
    LlmAuthenticationError,
    LlmConfigurationError,
    LlmConnectionError,
    LlmRateLimitError,
    LlmResponseError,
    LlmTimeoutError,
)

TEST_SECRET = "dummy-ai-service-secret"
SECRET_HEADER = "X-AI-Service-Secret"
ENDPOINT = "/jobs/match"
SAMPLE_RESUME_TEXT = (
    "Priya Student\n"
    "B.Tech Computer Science\n"
    "Skills: Python, FastAPI, PostgreSQL\n"
    "Projects: CareerPilot AI"
)
SAMPLE_JD_TEXT = (
    "Looking for a Backend Developer proficient in Python, FastAPI, PostgreSQL, "
    "Docker, and writing reliable automated tests for production APIs."
)
SAMPLE_MODEL_NAME = "dummy-groq-model"


def _create_test_client() -> TestClient:
    app = FastAPI()
    app.include_router(job_matching_router.router)
    return TestClient(app)


def _make_mock_result() -> JobMatchResult:
    match = JobMatchOutput(
        compatibility_score=81,
        explanation="Strong backend alignment with Python and FastAPI; Docker is missing.",
        matched_skills=["Python", "FastAPI", "PostgreSQL"],
        missing_skills=["Docker"],
        relevant_experience=RelevantExperience(
            summary="Built REST APIs closely matching backend duties.",
            highlights=["CareerPilot AI backend using FastAPI and PostgreSQL"],
        ),
        qualification_match=QualificationMatch(
            status="partial",
            summary="Education matches; containerization gap remains.",
            matched=["B.Tech Computer Science"],
            gaps=["Docker deployment"],
        ),
        strengths=["Direct FastAPI and PostgreSQL project delivery"],
        areas_to_improve=["No containerization workflow listed"],
        recommendations=[
            MatchRecommendation(
                area="Deployment",
                priority="high",
                action="Add Docker containerization experience to your project section.",
            )
        ],
    )
    return JobMatchResult(match=match, model_name=SAMPLE_MODEL_NAME)


def _fail_if_match_called(monkeypatch: pytest.MonkeyPatch) -> None:
    async def should_not_be_called(**kwargs):
        raise AssertionError("match_resume_to_job should not be called")

    monkeypatch.setattr(job_matching_router, "match_resume_to_job", should_not_be_called)


def _auth_headers(
    secret: str | None = TEST_SECRET,
    content_type: str = "application/json",
) -> dict[str, str]:
    headers = {"Content-Type": content_type}
    if secret is not None:
        headers[SECRET_HEADER] = secret
    return headers


def test_match_job_success(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    captured: dict = {}
    mock_result = _make_mock_result()

    async def fake_match(
        resume_text: str,
        job_description: str,
        target_role: str | None = None,
        company: str | None = None,
    ):
        captured["resume_text"] = resume_text
        captured["job_description"] = job_description
        captured["target_role"] = target_role
        captured["company"] = company
        return mock_result

    monkeypatch.setattr(job_matching_router, "match_resume_to_job", fake_match)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={
            "resume_text": SAMPLE_RESUME_TEXT,
            "job_description": SAMPLE_JD_TEXT,
            "target_role": "Backend Developer",
            "company": "Acme Corp",
        },
        headers=_auth_headers(),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["compatibility_score"] == 81
    assert body["matched_skills"] == ["Python", "FastAPI", "PostgreSQL"]
    assert body["missing_skills"] == ["Docker"]
    assert body["qualification_match"]["status"] == "partial"
    assert body["model_name"] == SAMPLE_MODEL_NAME
    assert captured["target_role"] == "Backend Developer"
    assert captured["company"] == "Acme Corp"
    assert TEST_SECRET not in response.text
    assert SAMPLE_RESUME_TEXT not in response.text


def test_auth_rejected_before_json_parsing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_match_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        content=b"{malformed-json",
        headers=_auth_headers(secret="wrong-secret"),
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


def test_missing_server_secret_returns_500(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AI_SERVICE_SECRET", raising=False)
    _fail_if_match_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={
            "resume_text": SAMPLE_RESUME_TEXT,
            "job_description": SAMPLE_JD_TEXT,
        },
        headers=_auth_headers(),
    )

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "service_not_configured"


def test_rejects_unsupported_content_type_and_oversized_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_match_called(monkeypatch)
    client = _create_test_client()

    bad_ct = client.post(
        ENDPOINT,
        content=b"resume_text=hi",
        headers=_auth_headers(content_type="text/plain"),
    )
    assert bad_ct.status_code == 415
    assert bad_ct.json()["error"]["code"] == "unsupported_media_type"

    oversized = client.post(
        ENDPOINT,
        content=b" " * (MAX_REQUEST_BODY_BYTES + 1),
        headers=_auth_headers(),
    )
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "payload_too_large"


@pytest.mark.parametrize(
    "raw_body",
    [
        b"",
        b"{not-json",
        b"[]",
        json.dumps({"resume_text": SAMPLE_RESUME_TEXT}).encode("utf-8"),
        json.dumps(
            {
                "resume_text": SAMPLE_RESUME_TEXT,
                "job_description": "Too short",
            }
        ).encode("utf-8"),
        json.dumps(
            {
                "resume_text": SAMPLE_RESUME_TEXT,
                "job_description": SAMPLE_JD_TEXT,
                "extra_field": "nope",
            }
        ).encode("utf-8"),
        json.dumps(
            {
                "resume_text": SAMPLE_RESUME_TEXT,
                "job_description": SAMPLE_JD_TEXT,
                "company": "   ",
            }
        ).encode("utf-8"),
    ],
)
def test_rejects_invalid_request_bodies_with_400(
    monkeypatch: pytest.MonkeyPatch, raw_body: bytes
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)
    _fail_if_match_called(monkeypatch)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        content=raw_body,
        headers=_auth_headers(),
    )
    assert response.status_code == 400


@pytest.mark.parametrize(
    ("exc", "expected_status", "expected_code"),
    [
        (InvalidJobMatchInputError("raw-secret-msg"), 400, "invalid_match_input"),
        (LlmConfigurationError("raw-secret-msg"), 503, "llm_not_configured"),
        (LlmAuthenticationError("raw-secret-msg"), 502, "llm_auth_error"),
        (LlmRateLimitError("raw-secret-msg"), 429, "ai_rate_limited"),
        (LlmTimeoutError("raw-secret-msg"), 504, "ai_service_timeout"),
        (LlmConnectionError("raw-secret-msg"), 502, "ai_service_unavailable"),
        (LlmResponseError("raw-secret-msg"), 502, "ai_invalid_response"),
        (InvalidMatchOutputError("raw-secret-msg"), 502, "ai_invalid_response"),
    ],
)
def test_maps_service_errors_safely(
    monkeypatch: pytest.MonkeyPatch,
    exc: Exception,
    expected_status: int,
    expected_code: str,
) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)

    async def failing_match(**kwargs):
        raise exc

    monkeypatch.setattr(job_matching_router, "match_resume_to_job", failing_match)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={
            "resume_text": SAMPLE_RESUME_TEXT,
            "job_description": SAMPLE_JD_TEXT,
        },
        headers=_auth_headers(),
    )

    assert response.status_code == expected_status
    assert response.json()["error"]["code"] == expected_code
    assert "raw-secret-msg" not in response.text


def test_inherited_timeout_error_mapping(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_SERVICE_SECRET", TEST_SECRET)

    class SubTimeoutError(LlmTimeoutError):
        pass

    async def failing_match(**kwargs):
        raise SubTimeoutError("internal-timeout-detail")

    monkeypatch.setattr(job_matching_router, "match_resume_to_job", failing_match)
    client = _create_test_client()

    response = client.post(
        ENDPOINT,
        json={
            "resume_text": SAMPLE_RESUME_TEXT,
            "job_description": SAMPLE_JD_TEXT,
        },
        headers=_auth_headers(),
    )

    assert response.status_code == 504
    assert response.json()["error"]["code"] == "ai_service_timeout"
    assert "internal-timeout-detail" not in response.text
