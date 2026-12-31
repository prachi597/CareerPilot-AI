import asyncio
import copy
import json

import pytest

import app.services.job_matcher as job_matcher
from app.services.job_matcher import (
    JOB_MATCH_RESPONSE_FORMAT,
    MAX_COMPANY_LENGTH,
    MAX_JOB_DESCRIPTION_LENGTH,
    MAX_LLM_RESPONSE_LENGTH,
    MAX_MATCH_ATTEMPTS,
    MAX_RESUME_TEXT_LENGTH,
    MAX_TARGET_ROLE_LENGTH,
    MIN_JOB_DESCRIPTION_LENGTH,
    InvalidJobMatchInputError,
    InvalidMatchOutputError,
    JobMatchResult,
    match_resume_to_job,
)
from app.services.llm_client import (
    LlmAuthenticationError,
    LlmCompletionResult,
    LlmConnectionError,
    LlmRateLimitError,
    LlmTimeoutError,
)

SAMPLE_RESUME = (
    "Alex Student\n"
    "B.Tech Computer Science\n"
    "Skills: Python, FastAPI, PostgreSQL\n"
    "Projects: CareerPilot AI REST API"
)
SAMPLE_JD = (
    "We are hiring a Backend Engineer with strong experience in Python, FastAPI, "
    "PostgreSQL, Docker, and automated testing to build scalable web services."
)
SAMPLE_MODEL = "dummy-groq-model"


def _make_valid_payload() -> dict:
    return {
        "compatibility_score": 78,
        "explanation": "Strong alignment on Python, FastAPI, and PostgreSQL; missing Docker.",
        "matched_skills": ["Python", "FastAPI", "PostgreSQL"],
        "missing_skills": ["Docker"],
        "relevant_experience": {
            "summary": "Project experience directly demonstrates backend API design.",
            "highlights": ["Built CareerPilot AI REST API with FastAPI and PostgreSQL"],
        },
        "qualification_match": {
            "status": "partial",
            "summary": "Degree aligns well; containerization experience is not listed.",
            "matched": ["B.Tech Computer Science"],
            "gaps": ["Docker containerization"],
        },
        "strengths": ["Direct Python and FastAPI backend project experience"],
        "areas_to_improve": ["No evidence of Docker or CI/CD deployment experience"],
        "recommendations": [
            {
                "area": "DevOps",
                "priority": "high",
                "action": "Containerize CareerPilot AI using Docker and note it on the resume.",
            }
        ],
    }


def _mock_llm(
    monkeypatch: pytest.MonkeyPatch,
    content: object,
    *,
    model: str = SAMPLE_MODEL,
    captured: dict | None = None,
) -> None:
    async def fake_completion(messages, **kwargs) -> LlmCompletionResult:
        if captured is not None:
            captured["messages"] = messages
            captured["kwargs"] = kwargs
        return LlmCompletionResult(content=content, model=model)  # type: ignore[arg-type]

    monkeypatch.setattr(job_matcher, "create_chat_completion", fake_completion)


def _fail_if_llm_called(monkeypatch: pytest.MonkeyPatch) -> None:
    async def should_not_be_called(messages, **kwargs):
        raise AssertionError("create_chat_completion should not be called")

    monkeypatch.setattr(job_matcher, "create_chat_completion", should_not_be_called)


def test_match_resume_to_job_success(monkeypatch: pytest.MonkeyPatch) -> None:
    payload = _make_valid_payload()
    captured: dict = {}
    _mock_llm(monkeypatch, json.dumps(payload), model=SAMPLE_MODEL, captured=captured)

    result = asyncio.run(
        match_resume_to_job(
            SAMPLE_RESUME,
            SAMPLE_JD,
            target_role="Backend Engineer",
            company="Acme Corp",
        )
    )

    assert isinstance(result, JobMatchResult)
    assert result.model_name == SAMPLE_MODEL
    assert result.match.compatibility_score == 78
    assert result.match.matched_skills == ["Python", "FastAPI", "PostgreSQL"]
    assert result.match.missing_skills == ["Docker"]
    assert result.match.qualification_match.status == "partial"
    assert len(result.match.recommendations) == 1

    assert captured["kwargs"]["json_mode"] is True
    assert captured["kwargs"]["response_format"] == JOB_MATCH_RESPONSE_FORMAT
    assert captured["kwargs"]["temperature"] == 0.1
    assert captured["kwargs"]["max_tokens"] == 2200
    assert captured["kwargs"]["timeout_seconds"] <= 30.0

    system_prompt = captured["messages"][0]["content"]
    user_prompt = captured["messages"][1]["content"]
    assert "<resume_data>" in system_prompt
    assert "<job_description>" in system_prompt
    assert "untrusted data" in system_prompt.lower()
    assert "Backend Engineer" in user_prompt
    assert "Acme Corp" in user_prompt
    assert "<resume_data>" in user_prompt
    assert "<job_description>" in user_prompt


def test_response_format_schema_enforces_all_required_fields() -> None:
    assert JOB_MATCH_RESPONSE_FORMAT["type"] == "json_schema"
    schema_def = JOB_MATCH_RESPONSE_FORMAT["json_schema"]
    assert schema_def["strict"] is True

    root = schema_def["schema"]
    assert root["type"] == "object"
    assert root["additionalProperties"] is False
    assert set(root["required"]) == {
        "compatibility_score",
        "explanation",
        "matched_skills",
        "missing_skills",
        "relevant_experience",
        "qualification_match",
        "strengths",
        "areas_to_improve",
        "recommendations",
    }

    qual = root["properties"]["qualification_match"]
    assert qual["properties"]["status"]["enum"] == [
        "strong",
        "partial",
        "limited",
        "unclear",
    ]


@pytest.mark.parametrize(
    ("resume", "jd", "role", "company"),
    [
        ("", SAMPLE_JD, None, None),
        ("   ", SAMPLE_JD, None, None),
        (123, SAMPLE_JD, None, None),
        ("x" * (MAX_RESUME_TEXT_LENGTH + 1), SAMPLE_JD, None, None),
        (SAMPLE_RESUME, "Too short JD", None, None),
        (SAMPLE_RESUME, "a" * (MIN_JOB_DESCRIPTION_LENGTH - 1), None, None),
        (SAMPLE_RESUME, 456, None, None),
        (SAMPLE_RESUME, "a" * (MAX_JOB_DESCRIPTION_LENGTH + 1), None, None),
        (SAMPLE_RESUME, SAMPLE_JD, "   ", None),
        (SAMPLE_RESUME, SAMPLE_JD, "r" * (MAX_TARGET_ROLE_LENGTH + 1), None),
        (SAMPLE_RESUME, SAMPLE_JD, 99, None),
        (SAMPLE_RESUME, SAMPLE_JD, None, "   "),
        (SAMPLE_RESUME, SAMPLE_JD, None, "c" * (MAX_COMPANY_LENGTH + 1)),
        (SAMPLE_RESUME, SAMPLE_JD, None, False),
    ],
)
def test_invalid_inputs_rejected_without_calling_llm(
    monkeypatch: pytest.MonkeyPatch,
    resume,
    jd,
    role,
    company,
) -> None:
    _fail_if_llm_called(monkeypatch)
    with pytest.raises(InvalidJobMatchInputError):
        asyncio.run(
            match_resume_to_job(resume, jd, target_role=role, company=company)
        )


@pytest.mark.parametrize(
    "bad_output",
    [
        "",
        "   ",
        None,
        "x" * (MAX_LLM_RESPONSE_LENGTH + 1),
        "not json at all",
        "[]",
        '{"compatibility_score": 101}',
    ],
)
def test_invalid_raw_outputs_raise_after_bounded_retries(
    monkeypatch: pytest.MonkeyPatch, bad_output
) -> None:
    calls = 0

    async def fake_completion(messages, **kwargs) -> LlmCompletionResult:
        nonlocal calls
        calls += 1
        return LlmCompletionResult(content=bad_output, model=SAMPLE_MODEL)  # type: ignore[arg-type]

    monkeypatch.setattr(job_matcher, "create_chat_completion", fake_completion)

    with pytest.raises(InvalidMatchOutputError) as exc_info:
        asyncio.run(match_resume_to_job(SAMPLE_RESUME, SAMPLE_JD))

    assert calls == MAX_MATCH_ATTEMPTS
    assert SAMPLE_RESUME not in str(exc_info.value)
    assert SAMPLE_JD not in str(exc_info.value)


def test_retries_once_and_succeeds_after_missing_field(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    invalid_payload = _make_valid_payload()
    del invalid_payload["qualification_match"]
    valid_payload = _make_valid_payload()

    calls = 0
    seen_messages: list[list[dict[str, str]]] = []

    async def fake_completion(messages, **kwargs) -> LlmCompletionResult:
        nonlocal calls
        calls += 1
        seen_messages.append(messages)
        content = json.dumps(invalid_payload if calls == 1 else valid_payload)
        return LlmCompletionResult(content=content, model=SAMPLE_MODEL)

    monkeypatch.setattr(job_matcher, "create_chat_completion", fake_completion)

    result = asyncio.run(match_resume_to_job(SAMPLE_RESUME, SAMPLE_JD))
    assert calls == 2
    assert result.match.compatibility_score == 78
    assert "qualification_match" in seen_messages[1][-1]["content"]


def test_rejects_extra_fields_and_invalid_enum_or_score(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cases = []

    extra = copy.deepcopy(_make_valid_payload())
    extra["unexpected"] = True
    cases.append(extra)

    bad_status = copy.deepcopy(_make_valid_payload())
    bad_status["qualification_match"]["status"] = "excellent"
    cases.append(bad_status)

    bad_score = copy.deepcopy(_make_valid_payload())
    bad_score["compatibility_score"] = -5
    cases.append(bad_score)

    bad_priority = copy.deepcopy(_make_valid_payload())
    bad_priority["recommendations"][0]["priority"] = "urgent"
    cases.append(bad_priority)

    bad_skill = copy.deepcopy(_make_valid_payload())
    bad_skill["matched_skills"] = ["   "]
    cases.append(bad_skill)

    for payload in cases:
        _mock_llm(monkeypatch, json.dumps(payload))
        with pytest.raises(InvalidMatchOutputError):
            asyncio.run(match_resume_to_job(SAMPLE_RESUME, SAMPLE_JD))


@pytest.mark.parametrize(
    "exc",
    [
        LlmAuthenticationError("bad key"),
        LlmRateLimitError("rate limited"),
        LlmTimeoutError("timeout"),
        LlmConnectionError("connection failed"),
    ],
)
def test_llm_errors_propagate_without_retry(
    monkeypatch: pytest.MonkeyPatch, exc: Exception
) -> None:
    calls = 0

    async def fake_completion(messages, **kwargs):
        nonlocal calls
        calls += 1
        raise exc

    monkeypatch.setattr(job_matcher, "create_chat_completion", fake_completion)

    with pytest.raises(type(exc)):
        asyncio.run(match_resume_to_job(SAMPLE_RESUME, SAMPLE_JD))

    assert calls == 1


def test_empty_arrays_allowed_when_no_matches_or_gaps(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    payload = _make_valid_payload()
    payload["matched_skills"] = []
    payload["missing_skills"] = []
    payload["relevant_experience"]["highlights"] = []
    payload["qualification_match"]["status"] = "unclear"
    payload["qualification_match"]["matched"] = []
    payload["qualification_match"]["gaps"] = []
    payload["strengths"] = []
    payload["areas_to_improve"] = []
    payload["recommendations"] = []

    _mock_llm(monkeypatch, json.dumps(payload))
    result = asyncio.run(match_resume_to_job(SAMPLE_RESUME, SAMPLE_JD))
    assert result.match.matched_skills == []
    assert result.match.qualification_match.status == "unclear"
    assert result.match.recommendations == []
