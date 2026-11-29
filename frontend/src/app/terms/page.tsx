import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="28 November 2026">
      <p>These terms govern use of AdmitFlow AI by educational institutes (&quot;Customer&quot;). By creating an account you accept them.</p>
      <h2>1. Service</h2>
      <p>AdmitFlow provides an AI admission assistant, website chatbot, WhatsApp integration, CRM, booking and follow-up tools on a subscription basis.</p>
      <h2>2. Plans, trial and payment</h2>
      <ul>
        <li>Plans are billed monthly in INR, exclusive of applicable GST, plus a one-time setup fee.</li>
        <li>New accounts receive a 14-day trial with usage limits.</li>
        <li>Payments are made by UPI or bank transfer and activated after verification. Usage beyond plan limits (e.g. extra WhatsApp messages) is billed at the published rate.</li>
        <li>Accounts with overdue payments may be suspended; data remains available for export for 30 days.</li>
      </ul>
      <h2>3. Customer responsibilities</h2>
      <ul>
        <li>Provide accurate course, fee and policy information. The AI relies only on the information you approve.</li>
        <li>Obtain and record valid consent before follow-up messaging, including guardian consent for minors.</li>
        <li>Comply with WhatsApp Business and Meta commerce policies, TRAI regulations and applicable law.</li>
        <li>Keep login credentials secure and manage your team&apos;s access.</li>
      </ul>
      <h2>4. AI limitations</h2>
      <p>AI responses may occasionally be incomplete or incorrect. The service is designed to avoid inventing information and to hand over to humans, but Customers remain responsible for admission decisions and commitments made to students.</p>
      <h2>5. Data protection</h2>
      <p>We process student data as your Data Processor under our <a href="/privacy" className="underline">Privacy Policy</a> and a data processing agreement available on request.</p>
      <h2>6. Acceptable use</h2>
      <p>No spam, unsolicited bulk messaging, misleading claims, unlawful content or attempts to access other customers&apos; data.</p>
      <h2>7. Availability and support</h2>
      <p>We aim for high availability but do not guarantee uninterrupted service. WhatsApp availability depends on Meta.</p>
      <h2>8. Liability</h2>
      <p>To the extent permitted by law, our aggregate liability is limited to fees paid in the three months preceding the claim.</p>
      <h2>9. Termination</h2>
      <p>Either party may terminate with 30 days&apos; notice. You can export your data at any time from Settings.</p>
      <h2>10. Governing law</h2>
      <p>These terms are governed by the laws of India, with courts at Kolkata, West Bengal having exclusive jurisdiction.</p>
    </LegalPage>
  );
}
