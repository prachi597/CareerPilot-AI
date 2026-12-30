import asyncio
import json

import httpx
import pytest

from app.services.llm_client import (
    LlmAuthenticationError,
    LlmCompletionResult,
    LlmConfigurationError,
    LlmConnectionError,
    LlmRateLimitError,
    LlmResponseError,
    LlmTimeoutError,
    create_chat_completion,
    load_llm_config,
)

DUMMY_API_KEY = "dummy-test-api-key"
DUMMY_BASE_URL = "https://api.groq.com/openai/v1"
DUMMY_MODEL = "dummy-test-model"
SAMPLE_MESSAGES = [
    {"role": "system", "content": "Return structured JSON."},
    {"role": "user", "content": "Sample resume summary request."},
]


def _set_valid_env(
    monkeypatch: pytest.MonkeyPatch,
    *,
    api_key: str = DUMMY_API_KEY,
    base_url: str = DUMMY_BASE_URL,
    model: str = DUMMY_MODEL,
) -> None:
    monkeypatch.setenv("LLM_API_KEY", api_key)
    monkeypatch.setenv("LLM_BASE_URL", base_url)
    monkeypatch.setenv("LLM_MODEL", model)


def _call_with_transport(
    messages: list[dict[str, str]],
    handler,
    **kwargs,
) -> LlmCompletionResult:
    async def _execute() -> LlmCompletionResult:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as client:
            return await create_chat_completion(messages, client=client, **kwargs)

    return asyncio.run(_execute())


def test_create_chat_completion_success(monkeypatch: pytest.MonkeyPatch) -> None:
    _set_valid_env(monkeypatch)
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["method"] = request.method
        captured["url"] = str(request.url)
        captured["auth"] = request.headers.get("Authorization")
        captured["content_type"] = request.headers.get("Content-Type")
        captured["body"] = json.loads(request.content.decode("utf-8"))

        return httpx.Response(
            200,
            json={
                "model": "provider-actual-model",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": '{"status":"ok"}',
                        }
                    }
                ],
            },
        )

    result = _call_with_transport(SAMPLE_MESSAGES, handler)

    assert isinstance(result, LlmCompletionResult)
    assert result.content == '{"status":"ok"}'
    assert result.model == "provider-actual-model"
    assert captured["method"] == "POST"
    assert captured["url"] == f"{DUMMY_BASE_URL}/chat/completions"
    assert captured["auth"] == f"Bearer {DUMMY_API_KEY}"
    assert captured["content_type"] == "application/json"
    assert captured["body"]["model"] == DUMMY_MODEL
    assert captured["body"]["messages"] == SAMPLE_MESSAGES
    assert captured["body"]["response_format"] == {"type": "json_object"}


def test_create_chat_completion_falls_back_to_configured_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"status":"ok"}'}}]},
        )

    result = _call_with_transport(SAMPLE_MESSAGES, handler)

    assert result.model == DUMMY_MODEL
    assert result.content == '{"status":"ok"}'


@pytest.mark.parametrize(
    "missing_var",
    ["LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL"],
)
def test_load_llm_config_rejects_missing_env_vars(
    monkeypatch: pytest.MonkeyPatch,
    missing_var: str,
) -> None:
    _set_valid_env(monkeypatch)
    monkeypatch.delenv(missing_var, raising=False)

    with pytest.raises(LlmConfigurationError) as exc_info:
        load_llm_config()

    assert exc_info.value.code == "llm_not_configured"


def test_load_llm_config_accepts_valid_groq_base_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch, base_url="https://api.groq.com/openai/v1/")

    config = load_llm_config()

    assert config.base_url == "https://api.groq.com/openai/v1/chat/completions"
    assert config.model == DUMMY_MODEL


def test_load_llm_config_preserves_chat_completions_suffix(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(
        monkeypatch,
        base_url="https://api.groq.com/openai/v1/chat/completions/",
    )

    config = load_llm_config()

    assert config.base_url == "https://api.groq.com/openai/v1/chat/completions"


def test_load_llm_config_rejects_embedded_credentials(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(
        monkeypatch,
        base_url="https://user:pass@api.groq.com/openai/v1",
    )

    with pytest.raises(LlmConfigurationError):
        load_llm_config()


@pytest.mark.parametrize(
    "bad_url",
    [
        "https://api.groq.com/openai/v1?foo=bar",
        "https://api.groq.com/openai/v1?",
        "https://api.groq.com/openai/v1#section",
        "https://api.groq.com/openai/v1#",
    ],
)
def test_load_llm_config_rejects_query_parameters_and_fragments(
    monkeypatch: pytest.MonkeyPatch,
    bad_url: str,
) -> None:
    _set_valid_env(monkeypatch, base_url=bad_url)

    with pytest.raises(LlmConfigurationError):
        load_llm_config()


@pytest.mark.parametrize("status_code", [401, 403])
def test_create_chat_completion_auth_errors(
    monkeypatch: pytest.MonkeyPatch,
    status_code: int,
) -> None:
    _set_valid_env(monkeypatch)
    sensitive_marker = "sensitive-provider-auth-detail"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, text=sensitive_marker)

    with pytest.raises(LlmAuthenticationError) as exc_info:
        _call_with_transport(SAMPLE_MESSAGES, handler)

    assert exc_info.value.code == "llm_auth_error"
    assert DUMMY_API_KEY not in str(exc_info.value)
    assert sensitive_marker not in str(exc_info.value)


def test_create_chat_completion_rate_limit_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, text="rate limit details")

    with pytest.raises(LlmRateLimitError) as exc_info:
        _call_with_transport(SAMPLE_MESSAGES, handler)

    assert exc_info.value.code == "llm_rate_limited"


@pytest.mark.parametrize("status_code", [400, 500, 502])
def test_create_chat_completion_other_non_2xx_error(
    monkeypatch: pytest.MonkeyPatch,
    status_code: int,
) -> None:
    _set_valid_env(monkeypatch)
    sensitive_marker = "internal-provider-trace"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, text=sensitive_marker)

    with pytest.raises(LlmResponseError) as exc_info:
        _call_with_transport(SAMPLE_MESSAGES, handler)

    assert exc_info.value.code == "llm_invalid_response"
    assert sensitive_marker not in str(exc_info.value)
    assert DUMMY_API_KEY not in str(exc_info.value)


def test_create_chat_completion_non_json_response(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="not-valid-json")

    with pytest.raises(LlmResponseError):
        _call_with_transport(SAMPLE_MESSAGES, handler)


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"choices": []},
        {"choices": ["invalid"]},
        {"choices": [{}]},
        {"choices": [{"message": {}}]},
        {"choices": [{"message": {"content": "   "}}]},
    ],
)
def test_create_chat_completion_missing_choices_or_content(
    monkeypatch: pytest.MonkeyPatch,
    payload: dict,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    with pytest.raises(LlmResponseError):
        _call_with_transport(SAMPLE_MESSAGES, handler)


def test_create_chat_completion_timeout_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)

    with pytest.raises(LlmTimeoutError) as exc_info:
        _call_with_transport(SAMPLE_MESSAGES, handler)

    assert exc_info.value.code == "llm_timeout"


def test_create_chat_completion_connection_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(LlmConnectionError) as exc_info:
        _call_with_transport(SAMPLE_MESSAGES, handler)

    assert exc_info.value.code == "llm_connection_error"


@pytest.mark.parametrize(
    "bad_messages",
    [
        [],
        ["not-a-dict"],
        [{"role": "", "content": "hello"}],
        [{"role": "user", "content": "   "}],
        [{"role": "user"}],
    ],
)
def test_create_chat_completion_rejects_invalid_messages(
    monkeypatch: pytest.MonkeyPatch,
    bad_messages: list,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("HTTP request should not be sent for invalid messages")

    with pytest.raises(ValueError):
        _call_with_transport(bad_messages, handler)


def test_create_chat_completion_forwards_explicit_response_format(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)
    captured: dict = {}
    custom_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "sample_schema",
            "strict": True,
            "schema": {
                "type": "object",
                "additionalProperties": False,
                "required": ["ok"],
                "properties": {"ok": {"type": "boolean"}},
            },
        },
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "model": DUMMY_MODEL,
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"content": '{"ok":true}'},
                    }
                ],
            },
        )

    result = _call_with_transport(
        SAMPLE_MESSAGES,
        handler,
        json_mode=True,
        response_format=custom_format,
    )

    assert result.content == '{"ok":true}'
    assert result.finish_reason == "stop"
    assert captured["body"]["response_format"] == custom_format


def test_create_chat_completion_rejects_invalid_response_format(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_valid_env(monkeypatch)

    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("HTTP request should not be sent for invalid response_format")

    with pytest.raises(ValueError):
        _call_with_transport(SAMPLE_MESSAGES, handler, response_format="json_object")  # type: ignore[arg-type]


def test_create_chat_completion_warns_safely_on_length_finish_reason(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _set_valid_env(monkeypatch)
    sensitive_content = '{"secret":"truncated-content-marker"}'

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "model": DUMMY_MODEL,
                "choices": [
                    {
                        "finish_reason": "length",
                        "message": {"content": sensitive_content},
                    }
                ],
            },
        )

    with caplog.at_level("WARNING", logger="app.services.llm_client"):
        result = _call_with_transport(SAMPLE_MESSAGES, handler)

    assert result.finish_reason == "length"
    assert "finish_reason=length" in caplog.text
    assert sensitive_content not in caplog.text
    assert DUMMY_API_KEY not in caplog.text
