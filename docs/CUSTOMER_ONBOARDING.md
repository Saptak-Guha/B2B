# Customer onboarding guide (for the founders)

Plan for about 60–90 minutes per institute, ideally on-site in the first month.

## Before the visit
- [ ] Collect:
  - the course list with **exact fees**, durations and eligibility
  - batch timings and start dates
  - the admission process, refund policy and instalment rules
  - any current offers, with their expiry dates
  - business hours, address and the counsellors' emails
- [ ] Ask whether they have a website. If so, find out who can edit it (WordPress, Wix or custom).
- [ ] For the Growth or Premium plans, ask whether they have a Meta Business account, and a spare phone number that is not on the WhatsApp app.

## During the visit
1. **Account.** The owner signs up at `https://admitflow.in/register` and confirms their email.
2. **Onboarding wizard:**
   1. Enter the institute profile.
   2. Enter business hours, languages and the website domain. That domain becomes the widget's allow-list.
   3. Add every course, its fees and batches. CSV import works for long lists (see the template in Courses).
   4. Add the knowledge base: admission process, refund policy, instalments, location and FAQs. **Only add what the owner approves.** The AI will only say what is written here.
   5. Invite the counsellors.
3. **Test the AI together.** Open Integrations → widget preview and ask, in each language they use:
   - "Python course er fee koto?"
   - "Weekend batch hai kya?"
   - "Do you guarantee placement?" (the expected answer: it doesn't promise anything that isn't in the knowledge base)
   - "I want to talk to someone" (should hand over to a human)

   Fix any wrong answer by editing courses or knowledge. Use **Knowledge Base → Test what the AI sees** to check what it retrieves.
4. **Appointment slots.** Use bulk generate, e.g. demo classes Mon/Wed/Fri 5–6 PM with capacity 15, and counselling Mon–Sat 11 AM–7 PM in 30-minute slots per counsellor.
5. **Install the widget.** Paste the snippet before `</body>`. In WordPress, use a header/footer plugin (e.g. WPCode).
6. **WhatsApp (Growth or Premium):** follow docs/DEPLOYMENT.md §4. Submit the `course_info` and `appointment_reminder` utility templates. Approval usually takes minutes to 24 hours.
7. **Follow-ups.** Review the Day 0/1/3/7 rules with the owner and edit the wording. Explain that follow-ups only go to students who ticked consent.
8. **Train the counsellors (15 minutes):**
   - the **Conversations** inbox, which shows chats needing a human first
   - taking over a chat, and releasing it back to the AI
   - moving leads through the pipeline, and adding notes after calls
   - recording consent with evidence when a student agrees on the phone

## Billing
1. The owner chooses a plan under Subscription.
2. They pay the setup fee plus the first month by UPI or bank transfer, then submit the UTR or UPI reference on the Subscription page.
3. A founder verifies it in **Admin → Payments**. This activates the plan and sets the renewal date.
4. Send a GST invoice from your accounting tool. Invoicing is not built into AdmitFlow yet.

## After go-live
- **Day 3:** check the AI-handled share and the "needs human" backlog with the owner, and fill any gaps in the knowledge base.
- **Day 14:** first review, comparing enquiries, response time and bookings with the period before AdmitFlow.
- **Monthly:** the usage report. Upsell to Growth when the owner wants WhatsApp or booking.
