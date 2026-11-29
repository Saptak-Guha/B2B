"""Subscription plans. Limits are copied onto each subscription row so the super admin
can override them per institute without code changes."""

PLANS: dict[str, dict] = {
    "starter": {
        "name": "Starter", "monthly_price": 2499, "setup_fee": 2999,
        "monthly_ai_reply_limit": 1500, "monthly_wa_message_limit": 0,
        "features": ["website_chatbot", "lead_capture", "basic_dashboard"],
    },
    "growth": {
        "name": "Growth", "monthly_price": 4999, "setup_fee": 4999,
        "monthly_ai_reply_limit": 5000, "monthly_wa_message_limit": 3000,
        "features": ["website_chatbot", "lead_capture", "basic_dashboard", "whatsapp", "multilingual",
                     "followups", "appointments", "advanced_analytics"],
    },
    "premium": {
        "name": "Premium", "monthly_price": 9999, "setup_fee": 9999,
        "monthly_ai_reply_limit": 15000, "monthly_wa_message_limit": 10000,
        "features": ["website_chatbot", "lead_capture", "basic_dashboard", "whatsapp", "multilingual",
                     "followups", "appointments", "advanced_analytics", "multi_branch",
                     "custom_integrations", "advanced_reporting", "priority_support"],
    },
}

TRIAL_DAYS = 14
TRIAL_PLAN = "growth"  # trial gets Growth features so owners can evaluate WhatsApp/booking


def has_feature(plan: str, feature: str) -> bool:
    return feature in PLANS.get(plan, {}).get("features", [])
