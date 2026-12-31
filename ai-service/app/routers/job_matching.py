import hmac
import json
import logging
import os

from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.services.job_matcher import (
    MAX_COMPANY_LENGTH,
    MAX_JOB_DESCRIPTION_LENGTH,
    MAX_RESUME_TEXT_LENGTH,
    MAX_TARGET_ROLE_LENGTH,
    MIN_JOB_DESCRIPTION_LENGTH,
    InvalidJobMatchInputError,
    InvalidMatchOutputError,
    MatchRecommendation,
    QualificationMatch,
    RelevantExperience,
    match_resume_to_job,
)
from app.services.llm_client import (
    LlmAuthenticationError,
    LlmConfigurationError,
    LlmConnectionError,
    LlmRateLimitError,
    LlmResponseError,
    LlmTimeoutError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/jobs", tags=["job-matching"])

# Allows large Unicode-escaped resume + job description JSON payloads.
MAX_REQUEST_BODY_BYTES = 1024 * 1024  # 1 MB

ERROR_MAP: dict[type[Exception], tuple[int, str, str]] = {
    InvalidJobMatchInputError: (
        400,
        "invalid_match_input",
        "Resume text, job description, role, or company is invalid.",
    ),
    LlmConfigurationError: (
        503,
        "llm_not_configured",
        "AI job matching service is not properly configured.",
    ),
    LlmAuthenticationError: (
        502,
        "llm_auth_error",
        "AI provider authentication failed.",
    ),
    LlmRateLimitError: (
        429,
        "ai_rate_limited",
        "AI provider rate limit exceeded. Please try again later.",
    ),
    LlmTimeoutError: (
        504,
        "ai_service_timeout",
        "AI job matching request timed out. Please try again.",
    ),
    LlmConnectionError: (
        502,
        "ai_service_unavailable",
        "Unable to connect to the AI provider.",
    ),
    LlmResponseError: (
        502,
        "ai_invalid_response",
        "AI provider returned an invalid response.",
    ),
    InvalidMatchOutputError: (
        502,
        "ai_invalid_response",
        "AI service returned job matching data that failed validation.",
    ),
}


class MatchJobRequest(BaseModel):
    """Strict JSON payload accepted by POST /jobs/match."""

    model_config = ConfigDict(extra="forbid", strict=True)

    resume_text: str = Field(min_length=1, max_length=MAX_RESUME_TEXT_LENGTH)
    job_description: str = Field(
        min_length=MIN_JOB_DESCRIPTION_LENGTH,
        max_length=MAX_JOB_DESCRIPTION_LENGTH,
    )
    target_role: str | None = Field(
        default=None,
        min_length=1,
        max_length=MAX_TARGET_ROLE_LENGTH,
    )
    company: str | None = Field(
        default=None,
        min_length=1,
        max_length=MAX_COMPANY_LENGTH,
    )

    @field_validator("resume_text")
    @classmethod
    def validate_resume_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("resume_text must not be empty.")
        return cleaned

    @field_validator("job_description")
    @classmethod
    def validate_job_description(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < MIN_JOB_DESCRIPTION_LENGTH:
            raise ValueError(
                f"job_description must be at least {MIN_JOB_DESCRIPTION_LENGTH} characters."
            )
        return cleaned

    @field_validator("target_role")
    @classmethod
    def validate_target_role(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("target_role must not be empty when provided.")
        return cleaned

    @field_validator("company")
    @classmethod
    def validate_company(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("company must not be empty when provided.")
        return cleaned


class MatchJobResponse(BaseModel):
    """Validated job match payload returned to the Express backend."""

    compatibility_score: int
    explanation: str
    matched_skills: list[str]
    missing_skills: list[str]
    relevant_experience: RelevantExperience
    qualification_match: QualificationMatch
    strengths: list[str]
    areas_to_improve: list[str]
    recommendations: list[MatchRecommendation]
    model_name: str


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


def _reject_invalid_json_constant(token: str) -> None:
    raise ValueError(f"Unsupported JSON constant: {token}")


async def _read_bounded_body(request: Request) -> tuple[bytes | None, JSONResponse | None]:
    content_length_header = request.headers.get("content-length")
    if content_length_header is not None:
        try:
            content_length = int(content_length_header)
        except ValueError:
            return None, _error_response(
                400,
                "invalid_content_length",
                "Content-Length header must be a valid integer.",
            )

        if content_length < 0:
            return None, _error_response(
                400,
                "invalid_content_length",
                "Content-Length header must be a non-negative integer.",
            )

        if content_length > MAX_REQUEST_BODY_BYTES:
            return None, _error_response(
                413,
                "payload_too_large",
                "Request body exceeds the maximum allowed size.",
            )

    chunks: list[bytes] = []
    total_bytes = 0

    async for chunk in request.stream():
        if not chunk:
            continue
        total_bytes += len(chunk)
        if total_bytes > MAX_REQUEST_BODY_BYTES:
            return None, _error_response(
                413,
                "payload_too_large",
                "Request body exceeds the maximum allowed size.",
            )
        chunks.append(chunk)

    return b"".join(chunks), None


@router.post("/match", response_model=MatchJobResponse)
async def match_job_endpoint(
    request: Request,
    x_ai_service_secret: str | None = Header(
        default=None, alias="X-AI-Service-Secret"
    ),
):
    # Verify authentication before reading or parsing the request body.
    auth_error = _verify_service_secret(x_ai_service_secret)
    if auth_error is not None:
        return auth_error

    content_type_header = request.headers.get("content-type", "")
    media_type = content_type_header.split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        return _error_response(
            415,
            "unsupported_media_type",
            "Content-Type must be application/json.",
        )

    raw_body, body_error = await _read_bounded_body(request)
    if body_error is not None:
        return body_error

    if not raw_body:
        return _error_response(
            400,
            "invalid_json",
            "Request body must be valid JSON.",
        )

    try:
        decoded_body = raw_body.decode("utf-8")
        parsed_body = json.loads(
            decoded_body,
            parse_constant=_reject_invalid_json_constant,
        )
    except (UnicodeDecodeError, ValueError):
        return _error_response(
            400,
            "invalid_json",
            "Request body must be valid JSON.",
        )

    if not isinstance(parsed_body, dict):
        return _error_response(
            400,
            "invalid_request",
            "Request body must be a JSON object.",
        )

    try:
        payload = MatchJobRequest.model_validate(parsed_body, strict=True)
    except ValidationError:
        return _error_response(
            400,
            "invalid_request",
            "Invalid job matching request payload.",
        )

    try:
        result = await match_resume_to_job(
            resume_text=payload.resume_text,
            job_description=payload.job_description,
            target_role=payload.target_role,
            company=payload.company,
        )
    except Exception as exc:
        for error_type, (status_code, code, message) in ERROR_MAP.items():
            if isinstance(exc, error_type):
                logger.warning("Job matching failed (%s)", type(exc).__name__)
                return _error_response(status_code, code, message)

        logger.error("Unexpected job matching error (%s)", type(exc).__name__)
        return _error_response(
            500,
            "job_matching_failed",
            "Unable to match the resume to the job description right now.",
        )

    return MatchJobResponse(
        compatibility_score=result.match.compatibility_score,
        explanation=result.match.explanation,
        matched_skills=result.match.matched_skills,
        missing_skills=result.match.missing_skills,
        relevant_experience=result.match.relevant_experience,
        qualification_match=result.match.qualification_match,
        strengths=result.match.strengths,
        areas_to_improve=result.match.areas_to_improve,
        recommendations=result.match.recommendations,
        model_name=result.model_name,
    )
