// Vista SOLO en desarrollo (/_diseno/contactos) para comparar la tabla con la referencia sin iniciar sesión.
import { useState } from "react";
import { ContactsTable, type ContactRow } from "@/components/leads/ContactsTable";
import { EMPTY_ACTIVITY, type LeadActivity } from "@/lib/lead-score";

const SAMPLE: [string, string, string, string, string, number, number, boolean][] = [
  // nombre, email, empresa, intro, verificación, respondió, rebotó, abrió
  ["Patrick Collison", "patrick@stripe.com", "Stripe", "Hey Patrick, I saw your recent post about payments…", "valid", 0, 0, false],
  ["Julia Park", "julia.park@google.com", "Google", "Hey Julia, I saw your work on search quality…", "valid", 1, 0, true],
  ["Daniel Wu", "danwu@apple.com", "Apple", "Hey Daniel, I came across your profile…", "valid", 0, 0, false],
  ["Marcus O'Neill", "marcus@airbnb.com", "Airbnb", "Hey Marcus, I saw what you built…", "", 0, 1, false],
  ["Ethan Brooks", "brooks@slack.com", "Slack", "Hey Ethan, I noticed your team…", "valid", 0, 0, false],
  ["Tom Williams", "tom.will@anthropic.com", "Anthropic", "Hey Tom, I've been following…", "", 0, 0, false],
  ["Ryan Keller", "ryan@spotify.com", "Spotify", "Hey Ryan, I saw your profile…", "valid", 1, 0, true],
  ["Ben Thompson", "ben@microsoft.com", "Microsoft", "Hey Ben, I came across your talk…", "", 1, 0, true],
  ["Thomas Reed", "reed.thomas@openai.com", "OpenAI", "Hey Thomas, I noticed you…", "", 0, 1, false],
  ["Sarah Kim", "sarah@notion.com", "Notion", "Hey Sarah, I've been a big fan…", "", 1, 0, true],
  ["Marta Rossi", "rossi.marta@spotify.com", "Spotify", "Hey Marta, I came across…", "valid", 0, 0, false],
  ["Robert Hayes", "robert@openai.com", "OpenAI", "Hey Robert, I saw your…", "valid", 1, 0, true],
];

export default function ContactosDiseno() {
  const rows: ContactRow[] = SAMPLE.map((s, i) => ({ id: `d${i}`, email: s[1], verification_status: s[4] || null,
    custom_fields: { first_name: s[0].split(" ")[0], last_name: s[0].split(" ").slice(1).join(" "), company: s[2], title: "Head of Growth" } }));
  const activity = new Map<string, Omit<LeadActivity, "lead_id">>(SAMPLE.map((s, i) => [`d${i}`, { ...EMPTY_ACTIVITY, sent: 2, replied: s[5], bounced: s[6], opened: s[7] ? 1 : 0, campaigns: 1,
    last_sent_at: "2026-12-10T10:00:00Z", last_replied_at: s[5] ? "2026-12-12T10:00:00Z" : null, last_snippet: s[3], last_subject: "Quick question", campaign_names: ["Demo"] }]));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  return (
    <div className="min-h-screen bg-background p-6">
      <div className="overflow-hidden rounded-md border border-border/80 bg-card">
        <ContactsTable rows={rows} activity={activity} selected={selected}
          onToggle={(id, on) => setSelected((p) => { const n = new Set(p); on ? n.add(id) : n.delete(id); return n; })}
          onToggleAll={() => setSelected((p) => (p.size === rows.length ? new Set() : new Set(rows.map((r) => r.id))))}
          onDelete={() => undefined} />
      </div>
    </div>
  );
}
