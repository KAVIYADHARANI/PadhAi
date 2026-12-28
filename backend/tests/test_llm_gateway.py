"""Tests for LLMGateway: provider failover, retries, timeouts, circuit breaking, and rate limits."""

import json

import httpx
import pytest

from app.ai.harness import gateway as gateway_module
from app.ai.harness.exceptions import (
    ProviderUnavailableError,
    RateLimitExceededError,
)
from app.ai.harness.fake import FakeLLM
from app.ai.harness.gateway import CircuitBreaker, LLMGateway, parse_model_slugs
from app.ai.harness.models import ChatMessage, LLMRequest, LLMResponse, ModelRole
from app.core.config import settings


@pytest.fixture
def fake_llm():
    return FakeLLM(default_response="Mock gateway reply")


@pytest.mark.asyncio
async def test_gateway_successful_completion(fake_llm):
    gateway = LLMGateway(caller=fake_llm.complete, base_backoff_s=0.0)
    request = LLMRequest(
        messages=[ChatMessage(role="user", content="Hello")],
        role=ModelRole.FAST,
    )

    response = await gateway.complete(request)
    assert response.content == "Mock gateway reply"
    assert response.status == "success"
    assert fake_llm.call_count == 1


@pytest.mark.asyncio
async def test_gateway_provider_failover_on_429(fake_llm):
    gateway = LLMGateway(caller=fake_llm.complete, base_backoff_s=0.0)
    # Configure first provider in chain (openrouter) to fail with rate limit
    fake_llm.add_rate_limit_failure(provider="openrouter")
    # Second provider (groq) will succeed with default response

    request = LLMRequest(
        messages=[ChatMessage(role="user", content="Testing 429 failover")],
        role=ModelRole.FAST,
    )

    response = await gateway.complete(request)
    # Successful response came from failover provider
    assert response.provider == "groq"
    assert response.content == "Mock gateway reply"


@pytest.mark.asyncio
async def test_gateway_provider_failover_on_timeout(fake_llm):
    gateway = LLMGateway(caller=fake_llm.complete, base_backoff_s=0.0)
    # First provider openrouter times out on all retries
    fake_llm.add_timeout_failure(provider="openrouter")
    fake_llm.add_timeout_failure(provider="openrouter")
    fake_llm.add_timeout_failure(provider="openrouter")

    request = LLMRequest(
        messages=[ChatMessage(role="user", content="Testing timeout failover")],
        role=ModelRole.FAST,
    )

    response = await gateway.complete(request)
    assert response.provider == "groq"
    assert response.content == "Mock gateway reply"


@pytest.mark.asyncio
async def test_gateway_all_providers_exhausted(fake_llm):
    gateway = LLMGateway(caller=fake_llm.complete, base_backoff_s=0.0)
    # Make all providers fail with server error
    for provider in gateway.chain:
        for _ in range(3):
            fake_llm.add_provider_failure(provider, ProviderUnavailableError(f"{provider} down"))

    request = LLMRequest(
        messages=[ChatMessage(role="user", content="Testing exhaustion")],
        role=ModelRole.FAST,
    )

    with pytest.raises(ProviderUnavailableError, match="All providers in chain"):
        await gateway.complete(request)


def test_circuit_breaker_state_transitions():
    cb = CircuitBreaker(failure_threshold=2, recovery_time_s=0.1)
    assert cb.is_available() is True
    assert cb.state == "CLOSED"

    cb.record_failure()
    assert cb.state == "CLOSED"
    assert cb.is_available() is True

    # Reaching threshold trips breaker to OPEN
    cb.record_failure()
    assert cb.state == "OPEN"
    assert cb.is_available() is False

    # Simulate waiting past recovery time
    cb.last_failure_time -= 0.2
    assert cb.is_available() is True
    assert cb.state == "HALF_OPEN"

    # Success in HALF_OPEN resets breaker
    cb.record_success()
    assert cb.state == "CLOSED"
    assert cb.failure_count == 0


@pytest.mark.asyncio
async def test_gateway_skips_open_circuit_breaker(fake_llm):
    gateway = LLMGateway(caller=fake_llm.complete, base_backoff_s=0.0)
    # Trip openrouter's circuit breaker
    cb = gateway.circuit_breakers["openrouter"]
    cb.state = "OPEN"
    cb.last_failure_time = 9999999999.0  # Far in future

    request = LLMRequest(
        messages=[ChatMessage(role="user", content="Test breaker skip")],
        role=ModelRole.FAST,
    )

    response = await gateway.complete(request)
    # Should have skipped openrouter and called groq directly
    assert response.provider == "groq"
    assert fake_llm.history[0]["provider"] == "groq"


def test_parse_model_slugs():
    config_val = "openrouter:anthropic/claude-3-haiku|groq:llama3-70b-8192"
    parsed = parse_model_slugs(config_val)
    assert parsed["openrouter"] == "anthropic/claude-3-haiku"
    assert parsed["groq"] == "llama3-70b-8192"
    assert parse_model_slugs(None) == {}


@pytest.mark.asyncio
async def test_empty_reply_is_retried_and_groq_gpt_oss_gets_low_reasoning(monkeypatch):
    """gpt-oss can spend its whole output limit on thinking: HTTP 200 with no text."""
    sent: list[dict] = []
    replies = [("", "length"), ("The answer", "stop")]

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        content, reason = replies[min(len(sent), len(replies)) - 1]
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}, "finish_reason": reason}]}
        )

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw),
    )
    monkeypatch.setattr(settings, "GROQ_API_KEY", "test-key")
    monkeypatch.setattr(settings, "MODEL_SMART", "groq:openai/gpt-oss-120b")
    monkeypatch.setattr(settings, "MODEL_FAST", "groq:some-other-model")
    monkeypatch.setattr(settings, "GPT_OSS_REASONING_EFFORT", "low")
    monkeypatch.setattr(settings, "LLM_CHAIN", "groq")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 1)
    messages = [{"role": "user", "content": "hi"}]

    gateway = LLMGateway(base_backoff_s=0.0)
    response = await gateway.chat_completion(messages=messages, role="smart")
    assert (response.text, response.retries) == ("The answer", 1)
    assert sent[0]["reasoning_effort"] == "low"

    assert "max_tokens" not in sent[0]  # Groq counts it against the limit per minute

    # A model without the setting must not get it: Groq rejects it with HTTP 400.
    await gateway.chat_completion(messages=messages, role="fast")
    assert "reasoning_effort" not in sent[-1]

    replies[:] = [("", "length")]
    with pytest.raises(ProviderUnavailableError, match="empty reply.*length"):
        await gateway.chat_completion(messages=messages, role="smart")


@pytest.mark.asyncio
async def test_openrouter_requests_limit_the_reply(monkeypatch):
    """Without a limit OpenRouter reserves credit for the longest reply and returns 402."""
    sent: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw),
    )
    monkeypatch.setattr(settings, "OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(settings, "LLM_CHAIN", "openrouter")
    messages = [{"role": "user", "content": "hi"}]
    await LLMGateway().chat_completion(messages=messages)
    await LLMGateway().chat_completion(messages=messages, max_tokens=50)
    assert [body["max_tokens"] for body in sent] == [settings.OPENROUTER_MAX_TOKENS, 50]


@pytest.fixture
def provider_http(monkeypatch):
    """Two providers over a fake HTTP layer. Set ``status[host]``; read ``sent`` [(host, key)]."""
    for shared in ("_circuit_breakers", "_rate_limiters", "_key_indices"):
        monkeypatch.setattr(gateway_module, shared, {})
    monkeypatch.setattr(settings, "LLM_CHAIN", "groq,openrouter")
    monkeypatch.setattr(settings, "GROQ_API_KEY", "k1,k2")
    monkeypatch.setattr(settings, "OPENROUTER_API_KEY", "o1")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)
    status: dict[str, int] = {}
    sent: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        host = "groq" if "groq" in request.url.host else "openrouter"
        sent.append((host, request.headers["Authorization"].removeprefix("Bearer ")))
        code_name = "json_validate_failed" if status.get(host) == 400 else "too_long"
        error = {"error": {"code": code_name, "failed_generation": "SECRET REPLY"}}
        ok = {"choices": [{"message": {"content": "hi"}}]}
        code = status.get(host, 200)
        return httpx.Response(code, json=ok if code == 200 else error)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw),
    )
    return status, sent


async def ask_new_gateway():
    """One request as the app makes it: with a gateway of its own."""
    return await LLMGateway(base_backoff_s=0.0).chat_completion(
        messages=[{"role": "user", "content": "hi"}]
    )


@pytest.mark.asyncio
async def test_failing_provider_is_tried_last_by_later_requests(provider_http):
    status, sent = provider_http
    status["groq"] = 429
    for _ in range(5):
        assert (await ask_new_gateway()).provider == "openrouter"
    assert [host for host, _ in sent].count("groq") == 3  # threshold reached, then left alone

    # Last, not never: groq still answers when the other provider cannot.
    status.update(groq=200, openrouter=500)
    assert (await ask_new_gateway()).provider == "groq"


@pytest.mark.asyncio
async def test_rejected_request_does_not_rest_the_provider_or_log_its_text(provider_http, caplog):
    status, sent = provider_http
    status["groq"] = 400
    for _ in range(4):
        await ask_new_gateway()
    assert [host for host, _ in sent].count("groq") == 4
    assert "json_validate_failed" in caplog.text
    assert "SECRET REPLY" not in caplog.text


@pytest.mark.asyncio
async def test_keys_take_turns_across_requests(provider_http):
    _, sent = provider_http
    for _ in range(4):
        await ask_new_gateway()
    assert [key for _, key in sent] == ["k1", "k2", "k1", "k2"]


@pytest.mark.asyncio
async def test_smart_request_uses_the_fast_model_when_every_smart_model_fails(monkeypatch):
    monkeypatch.setattr(settings, "LLM_CHAIN", "groq")
    monkeypatch.setattr(settings, "MODEL_SMART", "groq:big")
    monkeypatch.setattr(settings, "MODEL_FAST", "groq:small")
    asked: list[str] = []

    async def caller(request, provider, model):
        asked.append(model)
        if model == "big":
            raise RateLimitExceededError("429")
        return LLMResponse("ok", provider, model, str(request.role), 1, 1, 1.0)

    messages = [{"role": "user", "content": "hi"}]
    response = await LLMGateway(caller=caller).chat_completion(messages=messages, role="smart")
    assert (response.text, response.model, asked) == ("ok", "small", ["big", "small"])

    monkeypatch.setattr(settings, "LLM_SMART_FALLS_BACK_TO_FAST", False)
    with pytest.raises(ProviderUnavailableError):
        await LLMGateway(caller=caller).chat_completion(messages=messages, role="smart")
    assert asked == ["big", "small", "big"]


@pytest.mark.asyncio
async def test_provider_without_credit_is_not_asked_again(provider_http, monkeypatch):
    status, sent = provider_http
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 2)
    status.update(groq=500, openrouter=402)
    with pytest.raises(ProviderUnavailableError):
        await ask_new_gateway()
    assert [host for host, _ in sent].count("openrouter") == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(("code", "groq_calls"), [(413, 1), (422, 1), (400, 3)])
async def test_refused_request_moves_on_at_once_but_a_bad_reply_is_asked_again(
    provider_http, monkeypatch, code, groq_calls
):
    """Too long for this model stays too long; broken JSON (400 here) can work the next time."""
    status, sent = provider_http
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 2)
    status["groq"] = code
    assert (await ask_new_gateway()).provider == "openrouter"
    assert [host for host, _ in sent].count("groq") == groq_calls
