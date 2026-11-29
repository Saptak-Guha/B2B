"""Provider-independent LLM calls over plain HTTPS (no vendor SDKs).

generate() always asks for a JSON object and returns the raw text + token usage.
"""
import json
import re
from dataclasses import dataclass

import httpx

from ..config import get_settings


@dataclass
class AIResult:
    text: str
    input_tokens: int
    output_tokens: int
    provider: str
    model: str


class AIError(RuntimeError):
    pass


def generate(system: str, history: list[dict], model: str | None = None) -> AIResult:
    """history: [{"role": "user"|"assistant", "content": str}, ...] ending with the user turn."""
    s = get_settings()
    model = model or s.ai_model
    provider = s.ai_provider
    try:
        if provider == "gemini":
            return _gemini(system, history, model)
        if provider == "openai":
            return _openai(system, history, model)
        if provider == "mock":
            if s.is_production:
                raise AIError("Mock AI provider is not allowed in production")
            return _mock(system, history)
    except httpx.HTTPError as e:
        raise AIError(f"{provider} request failed: {type(e).__name__}") from e
    raise AIError(f"Unknown AI provider {provider!r}")


def _gemini(system: str, history: list[dict], model: str) -> AIResult:
    s = get_settings()
    r = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": s.gemini_api_key},
        timeout=s.ai_timeout_seconds,
        json={
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                         for m in history],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3,
                                 "maxOutputTokens": s.ai_max_output_tokens},
        },
    )
    r.raise_for_status()
    data = r.json()
    try:
        text = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
    except (KeyError, IndexError) as e:
        raise AIError("Gemini returned no content (possibly blocked by safety filters)") from e
    u = data.get("usageMetadata", {})
    return AIResult(text, u.get("promptTokenCount", 0), u.get("candidatesTokenCount", 0), "gemini", model)


def _openai(system: str, history: list[dict], model: str) -> AIResult:
    s = get_settings()
    r = httpx.post(
        "https://api.openai.com/v1/chat/completions",
        headers={"Authorization": f"Bearer {s.openai_api_key}"},
        timeout=s.ai_timeout_seconds,
        json={"model": model, "temperature": 0.3, "max_tokens": s.ai_max_output_tokens,
              "response_format": {"type": "json_object"},
              "messages": [{"role": "system", "content": system}, *history]},
    )
    r.raise_for_status()
    data = r.json()
    u = data.get("usage", {})
    return AIResult(data["choices"][0]["message"]["content"], u.get("prompt_tokens", 0),
                    u.get("completion_tokens", 0), "openai", model)


def _mock(system: str, history: list[dict]) -> AIResult:
    """MOCK PROVIDER — deterministic, for tests and offline development only.
    Answers by quoting the catalogue line / knowledge chunk with the most words in common with the question."""
    q = history[-1]["content"].lower()
    words = {w for w in re.findall(r"\w+", q) if len(w) > 3}
    ctx = system[system.find("<courses>"):system.find("</knowledge>")] if "<courses>" in system else ""
    # candidate passages: each catalogue line and each knowledge chunk; pick the best word overlap
    ctx = re.sub(r"</?(courses|knowledge)>", "\n---\n", ctx)
    passages = [p.strip() for p in re.split(r"\n---\n|\n(?=Course: )", ctx)
                if p.strip() and not p.strip().startswith("(no ")]
    scored = sorted(((len(words & set(re.findall(r"\w+", p.lower()))), p) for p in passages), reverse=True)
    hit = re.sub(r"\s+", " ", re.sub(r"</?\w+>", "", scored[0][1])).strip()[:400] if scored and scored[0][0] else None
    human = any(k in q for k in ("human", "counsellor", "counselor"))
    out = {
        "reply": f"[MOCK AI] {hit}" if hit else "[MOCK AI] I don't have verified information on that. "
                                                   "Shall I connect you with a counsellor?",
        "language": "en", "intent": "course_enquiry" if hit else "other",
        "lead": {}, "action": "handover" if human else ("offer_booking" if hit else "none"),
        "confidence": 0.9 if hit else 0.3,
    }
    return AIResult(json.dumps(out), len(system) // 4, 40, "mock", "mock")


def embed(text: str) -> list[float]:
    """768-dim embedding for pgvector retrieval (only used when AI_EMBEDDINGS=true)."""
    s = get_settings()
    if s.ai_provider == "gemini":
        r = httpx.post(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent",
            headers={"x-goog-api-key": s.gemini_api_key}, timeout=s.ai_timeout_seconds,
            json={"content": {"parts": [{"text": text[:8000]}]}, "outputDimensionality": 768},
        )
        r.raise_for_status()
        return r.json()["embedding"]["values"]
    if s.ai_provider == "openai":
        r = httpx.post(
            "https://api.openai.com/v1/embeddings", headers={"Authorization": f"Bearer {s.openai_api_key}"},
            timeout=s.ai_timeout_seconds,
            json={"model": "text-embedding-3-small", "input": text[:8000], "dimensions": 768},
        )
        r.raise_for_status()
        return r.json()["data"][0]["embedding"]
    raise AIError("Embeddings require the gemini or openai provider")
