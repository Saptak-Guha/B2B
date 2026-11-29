# Infrastructure cost estimate

All figures are in INR per month, rounded. They were last checked in November 2026. **Check current vendor pricing before you commit.**

## Assumptions

| Item | Assumption |
|---|---|
| Exchange rate | $1 ≈ ₹85, €1 ≈ ₹92 |
| Usage per institute | 1,500 AI replies a month (about 50 enquiries a day, about 1 reply per enquiry) |
| Tokens per AI reply | About 2,500 input (prompt, catalogue, retrieved knowledge, last 10 messages) and about 150 output |
| AI model | `gemini-2.5-flash-lite` on the paid tier, about $0.10 per million input tokens and $0.40 per million output tokens, which is about **₹0.026 per reply**, or about ₹40 per institute per month. Using `gpt-4o-mini` costs about 1.5× as much. |
| WhatsApp | Each institute connects its own WhatsApp Business Account, and **Meta bills the institute directly** for template messages. Replies within the 24-hour service window are free. AdmitFlow pays nothing here, but the plan's message limits and overage price cover the support burden. |
| Database | Each institute generates about 20–40 MB a year (leads, messages, chunks). The Supabase free tier (500 MB) holds about 10–15 institutes for a year. |
| Email | Resend free tier, 3,000 emails a month |
| Domain | About ₹900 a year, i.e. about ₹75 a month |
| Monitoring | UptimeRobot free tier, plus logs on the VPS |

## Monthly estimate

| Paying institutes | VPS | Supabase | AI (LLM) | Domain + misc | **Total / month** | Revenue at ₹4,000 average | Infra as % of revenue |
|---|---|---|---|---|---|---|---|
| 5 | ₹450 (2 vCPU / 4 GB) | ₹0 (Free) | ₹200 | ₹100 | **≈ ₹750** | ₹20,000 | 4% |
| 10 | ₹450 | ₹0 (Free)* | ₹400 | ₹100 | **≈ ₹950** | ₹40,000 | 2% |
| 25 | ₹900 (4 vCPU / 8 GB) | ₹2,150 (Pro) | ₹1,000 | ₹150 | **≈ ₹4,200** | ₹1,00,000 | 4% |
| 50 | ₹900 | ₹2,150 (Pro, about 8 GB disk included) | ₹2,000 | ₹200 | **≈ ₹5,250** | ₹2,00,000 | 3% |
| 100 | ₹1,800 (2 × 4 vCPU / 8 GB) | ₹3,000 (Pro + small compute add-on) | ₹4,000 | ₹300 | **≈ ₹9,100** | ₹4,00,000 | 2% |

\* Move to Supabase Pro by about 10–15 paying institutes anyway. You get daily backups, and the project won't pause if it goes quiet.

**Break-even for the ₹1,00,000/month operating-profit target:** about **28 paying institutes** at an average of ₹4,000 a month (a Starter/Growth mix). That leaves ₹1,12,000 − ₹4,300 infra − about ₹5,000 for tools and marketing. Setup fees (₹2,999–₹9,999) are one-off cash. Use them to pay for customer acquisition.

## Launch budget (under ₹10,000)

| Item | One-off / first 3 months |
|---|---|
| Domain (1 year) | ₹900 |
| VPS for 3 months | ₹1,400 |
| Gemini API credit (prepaid, with a budget alert) | ₹1,000 |
| Supabase | ₹0 (Free while piloting) |
| Meta business verification and WhatsApp sandbox | ₹0 |
| GitHub, CI, Resend, UptimeRobot | ₹0 (free tiers) |
| Printed one-pagers for walk-in sales in Kolkata | ₹1,500 |
| Buffer | ₹2,000 |
| **Total** | **≈ ₹6,800** |

## Cost controls built into the product

- Rules-first engine: opt-out, human requests, duplicates and quota checks never reach the LLM.
- A small default model, history capped at 10 messages, output capped at 500 tokens, retrieval capped at 6 chunks.
- A monthly AI-reply cap per subscription, which hands the chat to a human when exceeded.
- `usage_logs` records tokens and estimated ₹ cost per reply. The super admin **Usage** page ranks institutes by cost.
- Embeddings are off by default. Postgres full-text search costs nothing.
- One VPS and one database for all tenants: no Kubernetes, no separate vector database.
