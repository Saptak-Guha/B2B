import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="28 November 2026">
      <p>
        AdmitFlow AI (&quot;we&quot;, &quot;us&quot;) provides admission-management software to educational institutes
        (&quot;Institutes&quot;). This policy explains how personal data is handled in line with India&apos;s Digital Personal
        Data Protection Act, 2023 (&quot;DPDP Act&quot;) and the Information Technology Act, 2000.
      </p>
      <h2>1. Roles</h2>
      <p>
        For student and enquirer data, the Institute is the <b>Data Fiduciary</b> and AdmitFlow acts as its <b>Data Processor</b>,
        processing data only on the Institute&apos;s documented instructions. For Institute account holders and demo requests,
        AdmitFlow is the Data Fiduciary.
      </p>
      <h2>2. Data we process</h2>
      <ul>
        <li>Enquirer data: name, mobile number, optional email, preferred language, course interest, chat messages, appointment and consent records.</li>
        <li>Institute users: name, email, phone, role, and activity/audit logs.</li>
        <li>Technical data: IP address and request metadata for security and abuse prevention.</li>
      </ul>
      <p>We collect only what is necessary to respond to admission enquiries. We do not sell personal data or use it for advertising.</p>
      <h2>3. Purpose and lawful basis</h2>
      <ul>
        <li>Responding to enquiries a student initiates (legitimate use for the specified purpose).</li>
        <li>Follow-up messages only with explicit, recorded consent, which can be withdrawn at any time by replying STOP or using the opt-out option.</li>
        <li>Service operation, security, fraud prevention, billing and legal compliance.</li>
      </ul>
      <h2>4. Children</h2>
      <p>
        Where an enquirer indicates they are under 18, Institutes must obtain verifiable consent from a parent or lawful guardian
        before any marketing follow-up. The platform blocks automated follow-ups for minors until guardian consent is recorded.
        We do not perform tracking, behavioural monitoring or targeted advertising directed at children.
      </p>
      <h2>5. AI processing</h2>
      <p>
        Chat messages are processed by third-party AI model providers (such as Google Gemini or OpenAI) solely to generate replies.
        Only the minimum conversation context is sent. Providers are selected under terms that prohibit using API data to train their models.
      </p>
      <h2>6. Sharing and sub-processors</h2>
      <p>Hosting and database (Supabase), AI providers, Meta (WhatsApp Cloud API), and email delivery providers — each bound by confidentiality and security obligations. Data may be processed outside India where permitted by law.</p>
      <h2>7. Retention</h2>
      <p>Institutes configure how long conversation messages are kept (default 365 days). Data is deleted on Institute request or account closure, subject to legal retention requirements.</p>
      <h2>8. Your rights</h2>
      <p>
        You may request access, correction, or erasure of your data, withdraw consent, and nominate another person to exercise
        your rights. Contact the Institute you enquired with, or us via the contact details on our website. You may also approach
        the Data Protection Board of India.
      </p>
      <h2>9. Security</h2>
      <p>Encryption in transit, encrypted storage of integration credentials, tenant isolation, role-based access control, audit logging and regular backups.</p>
      <h2>10. Grievance officer</h2>
      <p>Name, email and address of the Grievance Officer to be published here before launch.</p>
    </LegalPage>
  );
}
