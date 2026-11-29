import json

from app.ai.engine import _parse
from app.ai.language import detect_language, is_opt_out, wants_human
from app.ai.retrieval import chunk_text
from app.security import normalize_phone, origin_allowed, redact, sign_token, verify_token


def test_language_detection():
    assert detect_language("What is the fee for Python?") == "en"
    assert detect_language("Python course ki fees kitni hai?") == "hinglish"
    assert detect_language("ami python course e bhorti hote chai, koto taka?") == "banglish"
    assert detect_language("পাইথন কোর্সের ফি কত?") == "bn"
    assert detect_language("फीस कितनी है?") == "hi"


def test_intent_rules():
    assert is_opt_out("STOP") and is_opt_out("please do not message me") and is_opt_out("message mat bhejo")
    assert not is_opt_out("when does the batch stop?")
    assert wants_human("I want to talk to a counsellor") and wants_human("kono manush er sathe kotha bolte chai")
    assert not wants_human("fees for tally")


def test_phone_and_origin_and_redaction():
    assert normalize_phone("098765 43210") == "+919876543210"
    assert normalize_phone("+44 20 7946 0958") == "+442079460958"
    assert normalize_phone("abc") is None and normalize_phone("12") is None
    assert origin_allowed("https://www.abc.in", ["abc.in"])
    assert not origin_allowed("https://evilabc.in", ["abc.in"]) and not origin_allowed(None, ["abc.in"])
    assert redact("call +91 98765 43210 or a@b.com") == "call [phone] or [email]"


def test_session_tokens():
    t = sign_token("abc")
    assert verify_token(t) == "abc"
    assert verify_token(t[:-1] + ("0" if t[-1] != "0" else "1")) is None


def test_chunking():
    assert len(chunk_text("a" * 2000)) == 3
    assert chunk_text("one\n\ntwo") == ["one\n\ntwo"]


def test_model_output_is_constrained():
    """Injected/unknown fields and actions in model output are ignored or clamped."""
    out = _parse("noise " + json.dumps({"reply": "Hi", "action": "delete_all_leads", "confidence": 7,
                                         "language": "klingon", "lead": {"name": "X"}, "sql": "drop table"}))
    assert out["action"] == "none" and out["confidence"] == 1.0 and out["language"] is None
    assert set(out) == {"reply", "language", "action", "confidence", "intent", "lead"}
