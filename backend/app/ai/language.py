"""Deterministic language + intent signals. Cheap, testable, and runs before any LLM call."""
import re

_BENGALI = re.compile(r"[ঀ-৿]")
_DEVANAGARI = re.compile(r"[ऀ-ॿ]")

_HINGLISH = {"hai", "kya", "kitna", "kitni", "kitne", "nahi", "nahin", "mujhe", "chahiye", "kab", "kaise",
             "aap", "haan", "karna", "karni", "batao", "bataiye", "milega", "hoga", "kaun", "kahan", "kyun",
             "mera", "meri", "accha", "acha", "theek", "sakta", "sakti", "hain", "wala", "wali", "bhi"}
_BANGLISH = {"ami", "tumi", "apni", "apnar", "koto", "kobe", "ache", "achhe", "korbo", "korte", "chai",
             "bolun", "bolo", "kemon", "hobe", "amar", "tomar", "kothay", "keno", "kintu", "ekta", "jante",
             "parbo", "lagbe", "dao", "din", "bhalo", "thik", "achha", "hoy", "naki"}

LANGUAGES = ("en", "bn", "hi", "hinglish", "banglish")
LANGUAGE_NAMES = {"en": "English", "bn": "Bengali", "hi": "Hindi", "hinglish": "Hinglish", "banglish": "Banglish"}


def detect_language(text: str) -> str:
    if _BENGALI.search(text):
        return "bn"
    if _DEVANAGARI.search(text):
        return "hi"
    words = set(re.findall(r"[a-z]+", text.lower()))
    hi, bn = len(words & _HINGLISH), len(words & _BANGLISH)
    if bn and bn >= hi:
        return "banglish"
    if hi:
        return "hinglish"
    return "en"


_OPT_OUT = re.compile(
    r"^\s*(stop|unsubscribe|opt[\s-]?out|cancel)\s*[.!]*\s*$"
    r"|\b(do\s*n[o']?t|never)\s+(message|contact|text|call|send)\b"
    r"|\bstop\s+(messag|send|contact|text)"
    r"|\b(band\s+karo|mat\s+bhejo|message\s+mat|pathabe\s+na|pathio\s+na|pathiyo\s+na)\b"
    r"|বন্ধ\s*কর|পাঠাবেন\s*না|बंद\s*करो|मत\s*भेजो",
    re.IGNORECASE,
)
_OPT_IN = re.compile(r"^\s*(start|subscribe|yes,?\s*send|opt[\s-]?in)\s*[.!]*\s*$", re.IGNORECASE)
_HUMAN = re.compile(
    r"\b(human|real\s+person|counsel+or|agent|representative|talk\s+to\s+(someone|a\s+person)|call\s+me"
    r"|baat\s+kar\w*|kotha\s+bol\w*|manush)\b|মানুষ|কাউন্সেলর|काउंसलर|इंसान",
    re.IGNORECASE,
)


def is_opt_out(text: str) -> bool:
    return bool(_OPT_OUT.search(text))


def is_opt_in(text: str) -> bool:
    return bool(_OPT_IN.search(text))


def wants_human(text: str) -> bool:
    return bool(_HUMAN.search(text))


OPT_OUT_REPLY = {
    "en": "You've been unsubscribed and won't receive automated messages from us. Reply START anytime to opt back in.",
    "hinglish": "Aapko unsubscribe kar diya gaya hai. Ab automated messages nahi aayenge. Wapas judne ke liye START likhein.",
    "hi": "आपको अनसब्सक्राइब कर दिया गया है। अब कोई स्वचालित संदेश नहीं आएगा। दोबारा जुड़ने के लिए START लिखें।",
    "banglish": "Apnake unsubscribe kora hoyeche. Ar kono automated message pathano hobe na. Abar judte START likhun.",
    "bn": "আপনাকে আনসাবস্ক্রাইব করা হয়েছে। আর কোনো স্বয়ংক্রিয় বার্তা পাঠানো হবে না। আবার যুক্ত হতে START লিখুন।",
}
HANDOVER_REPLY = {
    "en": "Sure — I've asked a counsellor to join this chat. They'll reply here shortly.",
    "hinglish": "Bilkul — maine ek counsellor ko is chat mein bula liya hai. Woh jaldi reply karenge.",
    "hi": "ज़रूर — मैंने एक काउंसलर को इस चैट में बुला लिया है। वे जल्द ही जवाब देंगे।",
    "banglish": "Obosshoi — ami ekjon counsellor ke ei chat e dekechi. Unni shiggiri reply korben.",
    "bn": "অবশ্যই — আমি একজন কাউন্সেলরকে এই চ্যাটে ডেকেছি। উনি শীঘ্রই উত্তর দেবেন।",
}
FALLBACK_REPLY = {
    "en": "Sorry, I couldn't process that right now. A counsellor will get back to you shortly.",
    "hinglish": "Maaf kijiye, abhi jawab nahi de pa raha. Ek counsellor jaldi aapse sampark karenge.",
    "hi": "क्षमा करें, अभी उत्तर नहीं दे पा रहा। एक काउंसलर जल्द ही आपसे संपर्क करेंगे।",
    "banglish": "Dukkhito, ekhon uttor dite parchi na. Ekjon counsellor shiggiri jogajog korben.",
    "bn": "দুঃখিত, এখন উত্তর দিতে পারছি না। একজন কাউন্সেলর শীঘ্রই যোগাযোগ করবেন।",
}
