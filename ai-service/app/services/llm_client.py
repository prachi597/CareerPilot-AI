from dataclasses import dataclass
import logging
import os
from typing import Any
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT_SECONDS = 45.0
ALLOWED_URL_SCHEMES = {"http", "https"}
CHAT_COMPLETIONS_SUFFIX = "/chat/completions"


class LlmError(Exception):
    """Base error raised when an LLM provider request fails."""

    code = "llm_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class LlmConfigurationError(LlmError):
    """Raised when required LLM environment variables are missing or invalid."""

    code = "llm_not_configured"


class LlmAuthenticationError(LlmError):
    """Raised when the LLM provider rejects the configured API credentials."""

    code = "llm_auth_error"


class LlmRateLimitError(LlmError):
    """Raised when the LLM provider enforces a rate limit."""

    code = "llm_rate_limited"


class LlmTimeoutError(LlmError):
    """Raised when a request to the LLM provider times out."""

    code = "llm_timeout"


class LlmConnectionError(LlmError):
    """Raised when the AI service cannot connect to the LLM provider."""

    code = "llm_connection_error"


class LlmResponseError(LlmError):
    """Raised when the LLM provider returns an error or an unexpected payload."""

    code = "llm_invalid_response"


@dataclass(frozen=True)
class LlmConfig:
    """Validated runtime configuration for an OpenAI-compatible LLM API."""

    api_key: str
    base_url: str
    model: str


@dataclass(frozen=True)
class LlmCompletionResult:
    """Structured result returned from a successful chat-completion call."""

    content: str
    model: str
    finish_reason: str | None = None


def _build_chat_completions_url(base_url: str) -> str:
    """Build a normalized chat-completions URL without duplicate slashes or suffixes."""
    cleaned = base_url.strip().rstrip("/")
    parsed = urlparse(cleaned)

    if parsed.scheme.lower() not in ALLOWED_URL_SCHEMES or not parsed.netloc:
        raise LlmConfigurationError(
            "LLM_BASE_URL must be a valid http or https URL."
        )

    if parsed.username or parsed.password:
        raise LlmConfigurationError(
            "LLM_BASE_URL must not contain embedded credentials."
        )

    if parsed.query or parsed.fragment or "?" in cleaned or "#" in cleaned:
        raise LlmConfigurationError(
            "LLM_BASE_URL must not contain query parameters or fragments."
        )

    if cleaned.lower().endswith(CHAT_COMPLETIONS_SUFFIX):
        return cleaned

    return f"{cleaned}{CHAT_COMPLETIONS_SUFFIX}"


def load_llm_config() -> LlmConfig:
    """Load and validate LLM configuration from environment variables."""
    api_key = (os.environ.get("LLM_API_KEY") or "").strip()
    base_url = (os.environ.get("LLM_BASE_URL") or "").strip()
    model = (os.environ.get("LLM_MODEL") or "").strip()

    if not api_key:
        raise LlmConfigurationError("LLM_API_KEY is not configured.")

    if not base_url:
        raise LlmConfigurationError("LLM_BASE_URL is not configured.")

    if not model:
        raise LlmConfigurationError("LLM_MODEL is not configured.")

    endpoint_url = _build_chat_completions_url(base_url)

    return LlmConfig(
        api_key=api_key,
        base_url=endpoint_url,
        model=model,
    )


def _validate_messages(messages: list[dict[str, str]]) -> None:
    if not isinstance(messages, list) or len(messages) == 0:
        raise ValueError("messages must be a non-empty list of role/content mappings.")

    for message in messages:
        if not isinstance(message, dict):
            raise ValueError("Each message must be a dictionary with role and content.")
        role = message.get("role")
        content = message.get("content")
        if (
            not isinstance(role, str)
            or not role.strip()
            or not isinstance(content, str)
            or not content.strip()
        ):
            raise ValueError(
                "Each message must contain non-empty string 'role' and 'content' fields."
            )


def _extract_completion_result(
    payload: Any, fallback_model: str
) -> LlmCompletionResult:
    if not isinstance(payload, dict):
        raise LlmResponseError("LLM provider returned an unexpected response format.")

    choices = payload.get("choices")
    if not isinstance(choices, list) or len(choices) == 0:
        raise LlmResponseError("LLM provider response did not include any choices.")

    first_choice = choices[0]
    if not isinstance(first_choice, dict):
        raise LlmResponseError("LLM provider returned an invalid choice entry.")

    message = first_choice.get("message")
    if not isinstance(message, dict):
        raise LlmResponseError("LLM provider response did not include a message object.")

    content = message.get("content")
    if not isinstance(content, str) or not content.strip():
        raise LlmResponseError("LLM provider returned empty message content.")

    response_model = payload.get("model")
    actual_model = (
        response_model.strip()
        if isinstance(response_model, str) and response_model.strip()
        else fallback_model
    )

    raw_finish_reason = first_choice.get("finish_reason")
    finish_reason = (
        raw_finish_reason
        if isinstance(raw_finish_reason, str) and raw_finish_reason
        else None
    )
    if finish_reason == "length":
        logger.warning(
            "LLM provider stopped due to token limit (finish_reason=length)"
        )

    return LlmCompletionResult(
        content=content,
        model=actual_model,
        finish_reason=finish_reason,
    )


async def create_chat_completion(
    messages: list[dict[str, str]],
    *,
    json_mode: bool = True,
    response_format: dict[str, Any] | None = None,
    temperature: float | None = 0.2,
    max_tokens: int | None = None,
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    client: httpx.AsyncClient | None = None,
) -> LlmCompletionResult:
    """Send a chat-completion request to the configured OpenAI-compatible LLM API.

    Reads LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL from environment variables.
    Never logs or exposes API keys, message contents, or raw provider payloads.

    Args:
        messages: Non-empty list of chat message dictionaries with 'role' and 'content'.
        json_mode: When True and response_format is None, requests JSON object output.
        response_format: Optional explicit OpenAI-compatible response_format object
            (for example, strict json_schema structured output). Overrides json_mode.
        temperature: Sampling temperature passed to the provider when not None.
        max_tokens: Optional upper bound on generated tokens.
        timeout_seconds: HTTP request timeout in seconds when creating a client.
        client: Optional httpx.AsyncClient instance (useful for testing or reuse).

    Returns:
        LlmCompletionResult containing the generated content, actual model name,
        and optional finish_reason.

    Raises:
        LlmConfigurationError: If required environment variables are missing or invalid.
        LlmAuthenticationError: If the provider rejects the API key (HTTP 401/403).
        LlmRateLimitError: If the provider rate-limits the request (HTTP 429).
        LlmTimeoutError: If the provider request times out.
        LlmConnectionError: If the service cannot reach the provider.
        LlmResponseError: If the provider returns an error status or invalid payload.
    """
    _validate_messages(messages)
    if response_format is not None and not isinstance(response_format, dict):
        raise ValueError("response_format must be a dictionary when provided.")

    config = load_llm_config()

    payload: dict[str, Any] = {
        "model": config.model,
        "messages": messages,
    }

    if response_format is not None:
        payload["response_format"] = response_format
    elif json_mode:
        payload["response_format"] = {"type": "json_object"}

    if temperature is not None:
        payload["temperature"] = temperature

    if max_tokens is not None:
        payload["max_tokens"] = max_tokens

    headers = {
        "Authorization": f"Bearer {config.api_key}",
        "Content-Type": "application/json",
    }

    async def _send(active_client: httpx.AsyncClient) -> httpx.Response:
        return await active_client.post(
            config.base_url,
            headers=headers,
            json=payload,
        )

    try:
        if client is not None:
            response = await _send(client)
        else:
            timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
            async with httpx.AsyncClient(timeout=timeout) as http_client:
                response = await _send(http_client)
    except httpx.TimeoutException as exc:
        logger.warning("LLM provider request timed out (%s)", type(exc).__name__)
        raise LlmTimeoutError(
            "The AI provider request timed out. Please try again."
        ) from None
    except httpx.RequestError as exc:
        logger.warning("LLM provider connection failed (%s)", type(exc).__name__)
        raise LlmConnectionError(
            "Unable to connect to the AI provider."
        ) from None

    if response.status_code in (401, 403):
        logger.warning("LLM provider authentication failed (HTTP %d)", response.status_code)
        raise LlmAuthenticationError(
            "AI provider authentication failed. Please check service configuration."
        )

    if response.status_code == 429:
        logger.warning("LLM provider rate limit reached (HTTP 429)")
        raise LlmRateLimitError(
            "AI provider rate limit exceeded. Please try again later."
        )

    if response.status_code < 200 or response.status_code >= 300:
        logger.warning("LLM provider returned HTTP %d", response.status_code)
        raise LlmResponseError(
            "AI provider failed to process the request."
        )

    try:
        data = response.json()
    except ValueError:
        logger.warning("LLM provider returned non-JSON response")
        raise LlmResponseError(
            "AI provider returned an invalid JSON response."
        ) from None

    return _extract_completion_result(data, fallback_model=config.model)
