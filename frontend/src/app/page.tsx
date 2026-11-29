import {
  ArrowRight, BarChart3, Bell, Bot, CalendarCheck, Check, Clock, Contact, Globe, Languages, Lock, MapPin, Menu, MessageCircle,
  PhoneMissed, ShieldCheck, Sparkles, TrendingDown, UserX, Workflow, X,
} from "lucide-react";
import Link from "next/link";
import { DemoRequestForm, LiveDemoWidget } from "@/components/marketing/client";
import { Logo, ThemeToggle } from "@/components/app/shell";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Mirrors backend/app/plans.py (public price list).
const PLANS = [
  { name: "Starter", price: "₹2,499", setup: "₹2,999", items: ["Website AI chatbot", "Lead capture & CRM", "Basic dashboard", "1,500 AI replies / month"] },
  { name: "Growth", price: "₹4,999", setup: "₹4,999", popular: true, items: ["Everything in Starter", "WhatsApp AI assistant", "Bengali, Hindi, Hinglish & Banglish", "Automated follow-ups", "Demo & counselling booking", "Advanced analytics", "5,000 AI replies / month"] },
  { name: "Premium", price: "₹9,999", setup: "₹9,999", items: ["Everything in Growth", "Multiple branches", "Custom integrations", "Advanced reporting", "Priority support", "15,000 AI replies / month"] },
];

const FAQ = [
  ["Will the AI make up fees or promise placements?", "No. It answers only from the courses, fees, batches and policies you approve. If something isn't in your knowledge base it says so and offers a counsellor."],
  ["Do I need the official WhatsApp Business API?", "Yes — we only use Meta's official WhatsApp Cloud API, so your number isn't at risk of being banned. We help you set it up; Meta's approval can take a few days. The website chatbot works from day one."],
  ["Which languages does it support?", "English, Bengali, Hindi, and the way students actually type — Hinglish and Banglish. It replies in the student's language automatically."],
  ["Can my counsellors take over a chat?", "Anytime. Counsellors see every conversation, can take over from the AI with one click, and the AI stays silent while a human is handling it."],
  ["How do follow-ups respect consent?", "Automated follow-ups go only to students who opted in. Replying STOP unsubscribes them instantly, and messages stop when admission is confirmed."],
  ["How do I pay?", "Monthly by UPI or bank transfer. After verification your plan is activated. There is a 14-day trial to start."],
  ["Is student data safe?", "Each institute's data is isolated, encrypted in transit, and access is role-based. You can export or delete data anytime, and set how long conversations are retained."],
];

function Section({ id, eyebrow, title, subtitle, children, className }: {
  id?: string; eyebrow?: string; title: string; subtitle?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <section id={id} className={cn("scroll-mt-20 px-4 py-20 sm:px-6", className)}>
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          {eyebrow && <p className="mb-2 text-sm font-semibold text-primary">{eyebrow}</p>}
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
          {subtitle && <p className="mt-3 text-muted-foreground">{subtitle}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
        <nav aria-label="Primary" className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Link href="/"><Logo /></Link>
          <div className="hidden flex-1 gap-6 text-sm text-muted-foreground md:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#pricing" className="hover:text-foreground">Pricing</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Link href="/login" className={buttonVariants({ variant: "ghost" })}>Sign in</Link>
            <a href="#book-demo" className={cn(buttonVariants(), "hidden sm:inline-flex")}>Book a Free Demo</a>
            {/* Mobile menu: native <details>, no JS needed */}
            <details className="group relative md:hidden">
              <summary aria-label="Open menu" className="grid size-9 cursor-pointer list-none place-items-center rounded-lg border bg-card [&::-webkit-details-marker]:hidden">
                <Menu className="size-4 group-open:hidden" /><X className="hidden size-4 group-open:block" />
              </summary>
              <div className="absolute right-0 top-11 w-56 rounded-xl border bg-card p-2 shadow-xl">
                {[["#features", "Features"], ["#how", "How it works"], ["#pricing", "Pricing"], ["#faq", "FAQ"]].map(([href, label]) => (
                  <a key={href} href={href} className="block rounded-lg px-3 py-2.5 text-sm hover:bg-accent">{label}</a>
                ))}
                <a href="#book-demo" className={cn(buttonVariants(), "mt-1 w-full")}>Book a Free Demo</a>
              </div>
            </details>
          </div>
        </nav>
      </header>

      <main>
        <section className="relative overflow-hidden px-4 pt-20 pb-16 sm:px-6">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(20,184,166,0.20),transparent),radial-gradient(40%_40%_at_90%_20%,rgba(217,162,39,0.14),transparent)]" />
          <div className="mx-auto max-w-4xl text-center">
            <p className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" /> Built in Kolkata for Indian training institutes
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
              Turn More Student Enquiries Into{" "}
              <span className="text-brand-gradient">Admissions With AI.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">
              Automate student enquiries, WhatsApp conversations, demo bookings and follow-ups with an AI admission assistant built for Indian training institutes.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <a href="#book-demo" className={buttonVariants({ size: "lg" })}>Book a Free Demo <ArrowRight /></a>
              <a href="#demo" className={buttonVariants({ size: "lg", variant: "outline" })}><Bot /> Try AI Assistant</a>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Never Miss a Potential Admission Again.</p>
          </div>
        </section>

        <Section id="demo" eyebrow="Product demonstration" title="An admission counsellor that never sleeps"
          subtitle="Illustrative example conversation — not a real student. Actual answers come only from your approved course data.">
          <div className="mx-auto grid max-w-5xl items-center gap-8 lg:grid-cols-2">
            <div className="rounded-2xl border bg-card p-4 shadow-lg" aria-label="Example chat (illustrative)">
              <div className="mb-3 flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2"><MessageCircle className="size-4 text-success" /><span className="text-sm font-medium">WhatsApp · Example Computer Academy</span></div>
                <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning">DEMO</span>
              </div>
              <div className="space-y-2 text-sm">
                <div className="max-w-[80%] rounded-2xl rounded-bl-sm border bg-background px-3 py-2">Python course er fees koto? Weekend batch ache?</div>
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground">
                  Python Programming course-er fee ₹12,000 (3 mash). Weekend batch Sat/Sun 10 AM – 1 PM, 15 tarikh theke shuru. Apni ki ekta free demo class book korte chan?
                </div>
                <div className="max-w-[80%] rounded-2xl rounded-bl-sm border bg-background px-3 py-2">Haan, Saturday hole bhalo</div>
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground">Ei slot gulo khali ache — ekta select korun 👇</div>
                <div className="mx-auto w-fit rounded-xl bg-accent px-3 py-1.5 text-xs text-accent-foreground">✅ Booking confirmed: demo on Sat, 10:00 AM</div>
              </div>
            </div>
            <ul className="space-y-4">
              {[
                [Languages, "Understands Banglish, Hinglish and more", "Replies in the student's own language and style."],
                [ShieldCheck, "Only verified answers", "Fees, batches and policies come from your approved data. No invented discounts or guarantees."],
                [CalendarCheck, "Books real slots", "Bookings are confirmed only after the slot is actually reserved — no double booking."],
                [Contact, "Every enquiry lands in your CRM", "Name, number, course interest and the full conversation, ready for your counsellors."],
              ].map(([Icon, t, d]) => {
                const I = Icon as typeof Bot;
                return (
                  <li key={t as string} className="flex gap-3">
                    <div className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary"><I className="size-4" /></div>
                    <div><p className="font-medium">{t as string}</p><p className="text-sm text-muted-foreground">{d as string}</p></div>
                  </li>
                );
              })}
            </ul>
          </div>
          <LiveDemoWidget />
        </Section>

        <Section eyebrow="The problem" title="Admissions slip away in the gaps" className="bg-muted/30">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [PhoneMissed, "Missed late-night enquiries", "Students message at 11 PM. By morning they've enrolled elsewhere."],
              [Clock, "Slow, repetitive replies", "Counsellors answer the same fee and timing questions all day."],
              [UserX, "Leads lost in phones & notebooks", "No single view of who enquired, who was called, who is ready to join."],
              [TrendingDown, "Ad spend without follow-up", "Paid enquiries go cold because nobody followed up on day 3."],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof Bot;
              return (
                <div key={t as string} className="rounded-2xl border bg-card p-5">
                  <I className="mb-3 size-5 text-destructive" />
                  <p className="font-medium">{t as string}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{d as string}</p>
                </div>
              );
            })}
          </div>
        </Section>

        <Section id="features" eyebrow="Features" title="Everything your admission desk needs">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              [Bot, "24/7 AI admission assistant", "Answers course, fee, eligibility and batch questions instantly using your approved information."],
              [MessageCircle, "Official WhatsApp integration", "Meta Cloud API with delivery tracking, human takeover and 24-hour window compliance."],
              [Globe, "Website chatbot", "A branded chat widget for your site with lead capture and demo booking — one line of code."],
              [Contact, "Admission CRM", "Table and pipeline views, assignment, notes, duplicate detection and CSV export."],
              [CalendarCheck, "Demo & counselling booking", "Counsellor availability, confirmations, rescheduling and reminders."],
              [Workflow, "Consent-based follow-ups", "Day 0/1/3/7 sequences that stop on opt-out or confirmed admission."],
              [BarChart3, "Real conversion analytics", "Funnel, sources, course popularity and response times from your own data."],
              [Bell, "Human handover", "Students can ask for a person anytime; your team is notified immediately."],
              [Lock, "Secure & private", "Institute-level isolation, role-based access, audit logs and data export/deletion."],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof Bot;
              return (
                <div key={t as string} className="rounded-2xl border bg-card p-5 transition-shadow hover:shadow-md">
                  <div className="mb-3 w-fit rounded-lg bg-gradient-to-br from-primary/15 to-brand-2/15 p-2 text-primary"><I className="size-5" /></div>
                  <p className="font-medium">{t as string}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{d as string}</p>
                </div>
              );
            })}
          </div>
        </Section>

        <Section id="how" eyebrow="How it works" title="Live in a day, not a quarter" className="bg-muted/30">
          <ol className="grid gap-4 md:grid-cols-4">
            {[
              ["Add your courses", "Enter fees, batches, eligibility and policies — or import a CSV."],
              ["Install the chatbot", "Paste one snippet on your website. Connect WhatsApp when ready."],
              ["AI handles enquiries", "Students get instant answers and book demos; leads flow into your CRM."],
              ["Your team closes", "Counsellors follow up the qualified leads and track every admission."],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-2xl border bg-card p-5">
                <span className="grid size-8 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                <p className="mt-3 font-medium">{t}</p>
                <p className="mt-1 text-sm text-muted-foreground">{d}</p>
              </li>
            ))}
          </ol>
        </Section>

        <Section eyebrow="Multilingual" title="Speaks the way Kolkata's students type">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["English", "What is the fee for Tally?"],
              ["বাংলা", "ট্যালি কোর্সের ফি কত?"],
              ["हिन्दी", "टैली कोर्स की फीस कितनी है?"],
              ["Hinglish", "Tally course ki fees kitni hai?"],
              ["Banglish", "Tally course er fees koto?"],
            ].map(([l, q]) => (
              <div key={l} className="rounded-2xl border bg-card p-4">
                <p className="text-xs font-semibold text-primary">{l}</p>
                <p className="mt-2 text-sm">“{q}”</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-center text-sm text-muted-foreground">Language is detected automatically and the reply matches it.</p>
        </Section>

        <Section id="pricing" eyebrow="Pricing" title="Simple monthly plans" subtitle="Prices in INR, exclusive of GST. 14-day trial. Additional WhatsApp messages billed per message beyond plan limits." className="bg-muted/30">
          <div className="grid gap-4 lg:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.name} className={cn("relative flex flex-col rounded-2xl border bg-card p-6", p.popular && "border-primary shadow-lg ring-1 ring-primary")}>
                {p.popular && <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">Most popular</span>}
                <p className="font-semibold">{p.name}</p>
                <p className="mt-3 text-4xl font-semibold tracking-tight">{p.price}<span className="text-base font-normal text-muted-foreground">/month</span></p>
                <p className="mt-1 text-sm text-muted-foreground">+ {p.setup} one-time setup</p>
                <ul className="mt-6 flex-1 space-y-2 text-sm">
                  {p.items.map((i) => <li key={i} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />{i}</li>)}
                </ul>
                <a href="#book-demo" className={cn(buttonVariants({ variant: p.popular ? "default" : "outline" }), "mt-6")}>Book a Free Demo</a>
              </div>
            ))}
          </div>
        </Section>

        <Section id="faq" eyebrow="FAQ" title="Questions institutes ask us">
          <div className="mx-auto max-w-3xl divide-y rounded-2xl border bg-card">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {q}<span className="text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </Section>

        <Section id="book-demo" eyebrow="Book a demo" title="See AdmitFlow with your own courses" subtitle="A 20-minute walkthrough over video call or at your institute in Kolkata." className="bg-muted/30">
          <div className="mx-auto max-w-3xl"><DemoRequestForm /></div>
        </Section>

        <Section id="contact" title="Contact us">
          <div className="mx-auto flex max-w-xl flex-col items-center gap-2 text-center text-sm text-muted-foreground">
            <p className="flex items-center gap-2"><MapPin className="size-4 text-primary" /> Kolkata, West Bengal, India</p>
            <p>Prefer to talk? Use the demo form above and we&apos;ll call you back within one working day.</p>
          </div>
        </Section>
      </main>

      <footer className="border-t px-4 py-10 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div><Logo className="text-foreground" /><p className="mt-2">Never Miss a Potential Admission Again.</p></div>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-foreground">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms of Service</Link>
            <Link href="/login" className="hover:text-foreground">Sign in</Link>
          </div>
          <p>© {new Date().getFullYear()} AdmitFlow AI, Kolkata</p>
        </div>
      </footer>
    </div>
  );
}
