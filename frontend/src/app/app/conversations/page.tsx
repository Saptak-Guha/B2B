"use client";

import { AlertTriangle, ArrowLeft, Bot, Globe, Hand, MessageCircle, Send, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useInstitute } from "@/components/app/institute-context";
import { Async, EmptyState, Select, StatusBadge, Textarea } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtTime, fmtDate, relTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Conversation, Message } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ConversationsPage() {
  const { base } = useInstitute();
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [channel, setChannel] = useState("");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- deep link from URL on mount
    if (id) setSelected(id);
  }, []);

  const params = new URLSearchParams();
  if (filter === "needs_human") params.set("needs_human", "true");
  if (filter === "ai" || filter === "human") params.set("handler", filter);
  if (channel) params.set("channel", channel);
  const list = useApi<Conversation[]>(`${base}/conversations?${params}`, { pollMs: 15000 });

  return (
    <div className="-m-4 grid h-[calc(100vh-3.5rem)] sm:-m-6 md:grid-cols-[320px_1fr]">
      <aside className={cn("flex min-h-0 flex-col border-r", selected && "hidden md:flex")}>
        <div className="space-y-2 border-b p-3">
          <h1 className="text-lg font-semibold">Conversations</h1>
          <div className="grid grid-cols-2 gap-2">
            <Select aria-label="Filter by handler" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All</option><option value="needs_human">Needs human</option>
              <option value="ai">AI handling</option><option value="human">Human handling</option>
            </Select>
            <Select aria-label="Filter by channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="">All channels</option><option value="website">Website</option><option value="whatsapp">WhatsApp</option>
            </Select>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <Async state={list} empty={(d) => d.length ? null : <EmptyState title="No conversations" description="Chats from your website widget and WhatsApp appear here." />}>
            {(d) => (
              <ul className="space-y-1">
                {d.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => setSelected(c.id)} aria-current={selected === c.id}
                      className={cn("w-full rounded-lg p-2.5 text-left hover:bg-muted", selected === c.id && "bg-accent")}>
                      <div className="flex items-center gap-2">
                        {c.channel === "whatsapp" ? <MessageCircle className="size-4 text-success" aria-label="WhatsApp" /> : <Globe className="size-4 text-primary" aria-label="Website" />}
                        <span className="flex-1 truncate text-sm font-medium">{c.lead_name || c.lead_phone || "Visitor"}</span>
                        <span className="text-[11px] text-muted-foreground">{relTime(c.last_message_at)}</span>
                      </div>
                      <p className="mt-0.5 truncate pl-6 text-xs text-muted-foreground">{c.last_message}</p>
                      <div className="mt-1 flex gap-1 pl-6">
                        {c.needs_human && <StatusBadge value="needs human" tone="destructive" />}
                        <StatusBadge value={c.handler === "ai" ? "AI" : "human"} tone={c.handler === "ai" ? "primary" : "warning"} />
                        {c.status === "closed" && <StatusBadge value="closed" tone="muted" />}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Async>
        </div>
      </aside>
      <section className={cn("min-h-0", !selected && "hidden md:block")}>
        {selected ? <Thread key={selected} id={selected} onBack={() => setSelected(null)} onChanged={() => void list.reload(true)} />
          : <div className="grid h-full place-items-center p-6"><EmptyState title="Select a conversation" description="Pick a chat to read the history, take over from the AI, or reply." /></div>}
      </section>
    </div>
  );
}

function Thread({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const { base } = useInstitute();
  const t = useApi<{ conversation: Conversation; messages: Message[] }>(`${base}/conversations/${id}/messages`, { pollMs: 5000 });
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const count = t.data?.messages.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [count]);

  const action = async (path: string, msg: string) => {
    await api(`${base}/conversations/${id}/${path}`, { method: "POST" });
    toast.success(msg);
    void t.reload(true);
    onChanged();
  };

  return (
    <Async state={t}>
      {({ conversation: c, messages }) => {
        const waBlocked = c.channel === "whatsapp" && !c.in_service_window;
        return (
          <div className="flex h-full flex-col">
            <header className="flex flex-wrap items-center gap-2 border-b p-3">
              <Button variant="ghost" size="icon" className="md:hidden" onClick={onBack} aria-label="Back to list"><ArrowLeft /></Button>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.lead_name || "Visitor"} <span className="text-xs font-normal capitalize text-muted-foreground">· {c.channel}</span></p>
                {c.lead_id && <Link href={`/app/leads/${c.lead_id}`} className="text-xs text-primary hover:underline">Open lead</Link>}
              </div>
              {c.handler === "ai"
                ? <Button size="sm" onClick={() => void action("takeover", "You're now handling this chat")}><Hand /> Take over</Button>
                : <Button size="sm" variant="outline" onClick={() => void action("release", "Handed back to AI")}><Bot /> Hand back to AI</Button>}
              {c.status === "open" && <Button size="sm" variant="ghost" onClick={() => void action("close", "Conversation closed")}><X /> Close</Button>}
            </header>
            {c.needs_human && (
              <div className="flex items-center gap-2 border-b bg-destructive/5 px-3 py-2 text-sm text-destructive" role="status">
                <AlertTriangle className="size-4" /> This student is waiting for a counsellor.
              </div>
            )}
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/20 p-4" aria-live="polite">
              {messages.map((m) => (
                <div key={m.id} className={cn("flex", m.direction === "inbound" ? "justify-start" : "justify-end", m.sender === "system" && "justify-center")}>
                  <div className={cn("max-w-[80%] rounded-2xl px-3 py-2 text-sm",
                    m.direction === "inbound" && "rounded-bl-sm border bg-card",
                    m.sender === "ai" && "rounded-br-sm bg-primary text-primary-foreground",
                    m.sender === "counsellor" && "rounded-br-sm bg-brand-2 text-white",
                    m.sender === "system" && "bg-accent text-xs text-accent-foreground")}>
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    <p className={cn("mt-1 flex items-center gap-1 text-[10px] opacity-70")}>
                      {m.sender === "ai" ? <Bot className="size-3" /> : m.sender === "counsellor" ? <UserRound className="size-3" /> : null}
                      {m.sender === "counsellor" ? m.sender_name || "Counsellor" : m.sender} · {fmtTime(m.created_at)}
                      {m.direction === "outbound" && c.channel === "whatsapp" && ` · ${m.status}`}
                      {m.error && ` · ${m.error}`}
                    </p>
                  </div>
                </div>
              ))}
              <div ref={end} />
            </div>
            <form className="border-t p-3" onSubmit={async (e) => {
              e.preventDefault();
              if (!text.trim()) return;
              setSending(true);
              try {
                await api(`${base}/conversations/${id}/messages`, { body: { body: text.trim() } });
                setText("");
                void t.reload(true);
                onChanged();
              } catch { /* toasted (incl. 409 outside 24h window) */ } finally { setSending(false); }
            }}>
              {waBlocked && (
                <p className="mb-2 rounded-lg bg-warning/10 p-2 text-xs text-warning">
                  WhatsApp&apos;s 24-hour customer-service window has closed (last student message {c.last_inbound_at ? fmtDate(c.last_inbound_at) : "never"}).
                  Free-text replies are blocked by Meta; use an approved template follow-up from Automations.
                </p>
              )}
              <div className="flex gap-2">
                <label htmlFor="reply" className="sr-only">Reply</label>
                <Textarea id="reply" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4000} disabled={waBlocked}
                  placeholder={c.handler === "ai" ? "Replying will take over from the AI…" : "Type your reply…"} className="min-h-10 flex-1 resize-none"
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
                <Button type="submit" disabled={sending || waBlocked || !text.trim()} aria-label="Send"><Send /></Button>
              </div>
            </form>
          </div>
        );
      }}
    </Async>
  );
}
