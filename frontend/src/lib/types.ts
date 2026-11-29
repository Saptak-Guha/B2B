import type { Stage } from "./format";

export type Role = "owner" | "counsellor";

export interface Membership {
  institute_id: string; name: string; slug: string; status: string; onboarding_completed: boolean; role: Role;
}
export interface Me {
  id: string; email: string; full_name: string | null; phone: string | null; is_super_admin: boolean;
  memberships: Membership[];
}
export interface Institute {
  id: string; name: string; slug: string; contact_email: string | null; contact_phone: string | null;
  address: string | null; city: string; website: string | null; languages: string[];
  business_hours: Record<string, string>; timezone: string; status: string; widget_key: string;
  allowed_domains: string[]; widget_branding: { primary_color?: string; greeting?: string; title?: string };
  ai_settings: { custom_instructions?: string; max_followups?: number; model?: string | null };
  data_retention_days: number; onboarding_completed: boolean; my_role: Role;
}
export interface Batch {
  id: string; course_id: string; name: string; schedule: string; start_date: string | null;
  seats_total: number | null; seats_available: number | null; is_active: boolean;
}
export interface Course {
  id: string; name: string; description: string; duration: string; fee_amount: string | null; fee_notes: string;
  eligibility: string; mode: "online" | "offline" | "hybrid"; is_active: boolean; batches: Batch[];
}
export interface Lead {
  id: string; name: string | null; phone: string | null; email: string | null; preferred_language: string;
  interested_course_id: string | null; interested_course_text: string | null; course_name?: string | null;
  source: string; stage: Stage; assigned_to: string | null; assigned_name?: string | null;
  last_interaction_at: string | null; next_followup_at: string | null;
  consent_status: "unknown" | "granted" | "withdrawn"; automation_paused: boolean; is_minor: boolean | null;
  guardian_consent: boolean; lost_reason: string | null; created_at: string;
}
export interface LeadDetail extends Lead {
  notes: { id: string; body: string; author_name: string | null; created_at: string }[];
  conversations: { id: string; channel: string; handler: string; needs_human: boolean; status: string; last_message_at: string }[];
  appointments: { id: string; kind: string; status: string; starts_at: string; ends_at: string }[];
  consent_history: { channel: string; action: string; source: string; evidence: string | null; created_at: string }[];
  followups: { id: string; status: string; scheduled_at: string; sent_at: string | null; last_error: string | null; rule_name: string }[];
  assignments: { created_at: string; assigned_name: string | null; by_name: string | null }[];
}
export interface Conversation {
  id: string; lead_id: string | null; channel: "website" | "whatsapp"; status: string; handler: "ai" | "human";
  needs_human: boolean; assigned_to: string | null; language: string; last_message_at: string;
  last_inbound_at: string | null; lead_name?: string | null; lead_phone?: string | null; lead_stage?: Stage;
  last_message?: string | null; message_count?: number; in_service_window?: boolean;
}
export interface Message {
  id: string; direction: "inbound" | "outbound"; sender: "student" | "ai" | "counsellor" | "system";
  body: string; status: string; error: string | null; sender_name?: string | null; created_at: string;
}
export interface Slot {
  id: string; kind: "demo" | "counselling"; starts_at: string; ends_at: string; capacity: number;
  counsellor_id: string | null; counsellor_name?: string | null; course_id: string | null; course_name?: string | null;
  booked: number;
}
export interface Appointment {
  id: string; slot_id: string; lead_id: string; kind: string; status: string; booked_via: string; notes: string;
  starts_at: string; ends_at: string; counsellor_name: string | null; lead_name: string | null; lead_phone: string | null;
  course_name: string | null;
}
export interface FollowupRule {
  id: string; name: string; day_offset: number; channel: "whatsapp" | "email"; message_template: string;
  wa_template_name: string | null; is_active: boolean; pending: number; sent: number;
}
export interface FollowupJob {
  id: string; status: string; scheduled_at: string; sent_at: string | null; last_error: string | null;
  rule_name: string; lead_name: string | null; lead_id: string; attempts: number;
}
export interface KnowledgeDoc {
  id: string; title: string; category: string; content: string; source: string; is_published: boolean;
  valid_until: string | null; chunks: number; updated_at: string;
}
export interface TeamMember {
  id: string; user_id: string; role: Role; is_active: boolean; email: string; full_name: string | null;
  phone: string | null; open_leads: number; created_at: string;
}
export interface Notification {
  id: string; kind: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string;
}
export interface Plan {
  name: string; monthly_price: number; setup_fee: number; monthly_ai_reply_limit: number;
  monthly_wa_message_limit: number; features: string[];
}
export interface Subscription {
  id: string; plan: "starter" | "growth" | "premium"; status: string; monthly_price: string; setup_fee: string;
  monthly_ai_reply_limit: number; monthly_wa_message_limit: number; extra_message_price: string;
  current_period_start: string | null; current_period_end: string | null; trial_ends_at: string | null;
}
export interface Payment {
  id: string; amount: string; kind: string; method: string; reference: string; status: string; months: number;
  created_at: string; verified_at: string | null; institute_name?: string; plan?: string; institute_id: string;
}
export interface Overview {
  kpis: {
    total_enquiries: number; new_leads: number; qualified_leads: number; admissions: number;
    avg_response_seconds: number | null; demo_bookings: number; pending_followups: number;
    ai_handled: number; human_handled: number; awaiting_human: number; conversion_rate: number;
  };
  funnel: { stage: Stage; count: number }[];
  daily: { day: string; enquiries: number; admissions: number }[];
  monthly: { month: string; enquiries: number; admissions: number }[];
  sources: { source: string; n: number }[];
  courses: { course: string; n: number }[];
  recent_conversations: { id: string; channel: string; handler: string; needs_human: boolean; last_message_at: string; lead_name: string | null; last_message: string | null }[];
  upcoming_appointments: { id: string; kind: string; starts_at: string; lead_name: string | null; counsellor_name: string | null }[];
}
