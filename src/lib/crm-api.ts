/* CRM (20-12-2026): lectura y escritura en Supabase. Las tablas crm_* no están en types.ts
   (generado antiguo), por eso `(supabase as any)` como en el resto de tablas nuevas. */
import { supabase } from "@/integrations/supabase/client";
import { identityOf, type UniboxContact } from "@/components/unibox/ContactIdentity";
import {
  DEFAULT_SETTINGS, companyFromEmail, isMissingTable, leadFieldsFor,
  type CrmActivity, type CrmActivityKind, type CrmContact, type CrmDraft, type CrmMeeting, type CrmSettings, type CrmSource, type CrmStage,
} from "@/lib/crm";

const db = supabase as any;
const COLS = "id, email, name, company, title, phone, linkedin, website, city, stage, source, source_label, campaign_id, lead_id, value, next_step, next_step_at, won_at, last_activity_at, created_at, updated_at";

export class CrmNotReady extends Error { constructor() { super("crm-not-ready"); } }

export async function loadContacts(): Promise<CrmContact[]> {
  const out: CrmContact[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("crm_contacts").select(COLS).order("last_activity_at", { ascending: false }).range(from, from + 999);
    if (error) { if (isMissingTable(error)) throw new CrmNotReady(); throw error; }
    out.push(...(data || []).map((r: any) => ({ ...r, value: r.value == null ? null : Number(r.value) })));
    if (!data || data.length < 1000 || out.length >= 20000) break;
  }
  return out;
}

export async function loadSettings(): Promise<CrmSettings> {
  const { data, error } = await db.from("crm_settings").select("ticket_medio, auto_interesados").maybeSingle();
  if (error) { if (isMissingTable(error)) throw new CrmNotReady(); throw error; }
  return data ? { ticket_medio: Number(data.ticket_medio) || 0, auto_interesados: data.auto_interesados !== false } : DEFAULT_SETTINGS;
}

export async function saveSettings(userId: string, s: CrmSettings): Promise<void> {
  const { error } = await db.from("crm_settings").upsert({ user_id: userId, ticket_medio: Math.max(0, Number(s.ticket_medio) || 0), auto_interesados: s.auto_interesados, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw error;
}

export async function loadActivities(contactId: string): Promise<CrmActivity[]> {
  const { data, error } = await db.from("crm_activities").select("id, contact_id, kind, text, at, meta").eq("contact_id", contactId).order("at", { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}

export async function addActivity(userId: string, contactId: string, kind: CrmActivityKind, text: string | null, meta: Record<string, unknown> = {}, at?: string): Promise<CrmActivity> {
  const { data, error } = await db.from("crm_activities").insert({ user_id: userId, contact_id: contactId, kind, text, meta, at: at || new Date().toISOString() }).select("id, contact_id, kind, text, at, meta").single();
  if (error) throw error;
  await db.from("crm_contacts").update({ last_activity_at: new Date().toISOString() }).eq("id", contactId);
  return data;
}

export async function updateContact(id: string, patch: Partial<CrmContact>): Promise<CrmContact> {
  const { data, error } = await db.from("crm_contacts").update(patch).eq("id", id).select(COLS).single();
  if (error) throw error;
  return { ...data, value: data.value == null ? null : Number(data.value) };
}

export async function deleteContact(id: string): Promise<void> {
  const { error } = await db.from("crm_contacts").delete().eq("id", id);
  if (error) throw error;
}

/** Cambia de etapa y lo deja apuntado en la actividad. */
export async function moveStage(userId: string, c: CrmContact, stage: CrmStage, labelFrom: string, labelTo: string): Promise<CrmContact> {
  const next = await updateContact(c.id, { stage, last_activity_at: new Date().toISOString() });
  await db.from("crm_activities").insert({ user_id: userId, contact_id: c.id, kind: "etapa", text: `${labelFrom} → ${labelTo}`, meta: { from: c.stage, to: stage } });
  return next;
}

export async function findByEmail(email: string): Promise<CrmContact | null> {
  const { data, error } = await db.from("crm_contacts").select(COLS).eq("email", email.trim().toLowerCase()).maybeSingle();
  if (error) { if (isMissingTable(error)) throw new CrmNotReady(); throw error; }
  return data ? { ...data, value: data.value == null ? null : Number(data.value) } : null;
}

/** Alta a mano o desde Unibox. Si ya existía, la devuelve tal cual (no se pisa nada). */
export async function createContact(userId: string, d: CrmDraft & { stage?: CrmStage; source?: CrmSource; source_label?: string | null; campaign_id?: string | null; lead_id?: string | null; note?: string | null }): Promise<{ contact: CrmContact; existed: boolean }> {
  const email = (d.email || "").trim().toLowerCase();
  const prev = await findByEmail(email);
  if (prev) return { contact: prev, existed: true };
  const row = {
    user_id: userId, email, name: d.name || null, company: d.company || companyFromEmail(email), title: d.title || null, phone: d.phone || null,
    linkedin: d.linkedin || null, website: d.website || null, city: d.city || null, value: d.value ?? null,
    stage: d.stage || "interesado", source: d.source || "manual", source_label: d.source_label || null,
    campaign_id: d.campaign_id || null, lead_id: d.lead_id || null,
  };
  const { data, error } = await db.from("crm_contacts").insert(row).select(COLS).single();
  if (error) { if (isMissingTable(error)) throw new CrmNotReady(); throw error; }
  if (d.note) await db.from("crm_activities").insert({ user_id: userId, contact_id: data.id, kind: "nota", text: d.note });
  return { contact: { ...data, value: data.value == null ? null : Number(data.value) }, existed: false };
}

/** Importa en bloque. Los emails que ya estaban se juntan: solo se rellenan sus datos vacíos. */
export async function importContacts(userId: string, drafts: CrmDraft[], stage: CrmStage, fileName: string): Promise<{ inserted: number; merged: number }> {
  const emails = drafts.map((d) => d.email!).filter(Boolean);
  const existing = new Map<string, CrmContact>();
  for (let i = 0; i < emails.length; i += 300) {
    const { data, error } = await db.from("crm_contacts").select(COLS).in("email", emails.slice(i, i + 300));
    if (error) { if (isMissingTable(error)) throw new CrmNotReady(); throw error; }
    for (const r of data || []) existing.set(r.email, r);
  }
  const fresh = drafts.filter((d) => !existing.has(d.email!));
  let inserted = 0;
  for (let i = 0; i < fresh.length; i += 500) {
    const rows = fresh.slice(i, i + 500).map((d) => ({
      user_id: userId, email: d.email, name: d.name || null, company: d.company || companyFromEmail(d.email!), title: d.title || null, phone: d.phone || null,
      linkedin: d.linkedin || null, website: d.website || null, city: d.city || null, value: d.value ?? null,
      stage, source: "importado", source_label: fileName,
    }));
    const { data, error } = await db.from("crm_contacts").insert(rows).select("id");
    if (error) throw error;
    inserted += (data || []).length;
    const acts = (data || []).map((r: any) => ({ user_id: userId, contact_id: r.id, kind: "importado", text: `Importado desde ${fileName}` }));
    if (acts.length) await db.from("crm_activities").insert(acts);
  }
  let merged = 0;
  for (const d of drafts) {
    const prev = existing.get(d.email!); if (!prev) continue;
    const patch: Record<string, unknown> = {};
    for (const k of ["name", "company", "title", "phone", "linkedin", "website", "city"] as const) if (!prev[k] && d[k]) patch[k] = d[k];
    if (prev.value == null && d.value != null) patch.value = d.value;
    if (Object.keys(patch).length) await db.from("crm_contacts").update(patch).eq("id", prev.id);
    merged++;
  }
  return { inserted, merged };
}

/** Completa empresa, cargo, teléfono, LinkedIn… con lo que ya sabe Unibox de cada lead. Solo rellena huecos. */
export async function enrichFromLeads(list: CrmContact[]): Promise<CrmContact[]> {
  const need = list.filter((c) => !c.company || !c.title || !c.phone || !c.linkedin || !c.source_label).map((c) => c.email).slice(0, 400);
  if (!need.length) return [];
  const { data, error } = await db.rpc("unibox_contacts", { p_emails: need });
  if (error || !Array.isArray(data)) return [];
  const byEmail = new Map<string, UniboxContact>(data.map((u: UniboxContact) => [String(u.email).toLowerCase(), u]));
  const changed: CrmContact[] = [];
  for (const c of list) {
    const u = byEmail.get(c.email); if (!u) continue;
    const id = identityOf(c.email, c.name, u);
    const f = Object.fromEntries(Object.entries(u.custom_fields || {}).map(([k, v]) => [k.trim().toLowerCase(), typeof v === "string" ? v.trim() : ""]));
    const pick = (...keys: string[]) => keys.map((k) => f[k]).find((v) => v) || null;
    const patch: Partial<CrmContact> = {};
    if (!c.company && id.company && !id.personal) patch.company = id.company;
    if (!c.title && id.title) patch.title = id.title;
    if (!c.city && id.city) patch.city = id.city;
    if (!c.website && id.website) patch.website = id.website.replace(/^https?:\/\//, "");
    if (!c.phone) { const p = pick("phone", "telefono", "teléfono", "movil", "móvil", "mobile", "phone_number", "sanitized_phone"); if (p) patch.phone = p; }
    if (!c.linkedin) { const l = pick("linkedin", "linkedin_url", "linkedin url", "person_linkedin_url", "perfil linkedin"); if (l) patch.linkedin = l; }
    if (!c.source_label && u.campaign_names?.length) patch.source_label = u.campaign_names[0];
    if (Object.keys(patch).length) {
      const { error: e2 } = await db.from("crm_contacts").update(patch).eq("id", c.id);
      if (!e2) changed.push({ ...c, ...patch });
    }
  }
  return changed;
}

export interface CrmFollowup { id: string; contact_email: string; subject: string | null; scheduled_at: string; status: string; sent_at: string | null }
/** Follow-ups de Seguimiento de estos contactos (programados y enviados). */
export async function loadFollowups(emails: string[]): Promise<CrmFollowup[]> {
  if (!emails.length) return [];
  const out: CrmFollowup[] = [];
  for (let i = 0; i < emails.length; i += 300) {
    const { data, error } = await db.from("follow_ups").select("id, contact_email, subject, scheduled_at, status, sent_at").in("contact_email", emails.slice(i, i + 300)).in("status", ["scheduled", "sending", "sent"]).order("scheduled_at", { ascending: true }).limit(1000);
    if (error) return out;
    out.push(...(data || []).map((r: any) => ({ ...r, contact_email: String(r.contact_email || "").toLowerCase() })));
  }
  return out;
}

const MEET_COLS = "attendee_email, attendee_name, summary, start_at, end_at, meeting_url, event_status, partstat";
/** Reuniones de Google Calendar (las sincroniza la función google-calendar) con estos contactos. */
export async function loadMeetings(emails: string[]): Promise<CrmMeeting[]> {
  const out: CrmMeeting[] = [];
  for (let i = 0; i < emails.length; i += 300) {
    const { data, error } = await db.from("gcal_meetings").select(MEET_COLS).in("attendee_email", emails.slice(i, i + 300)).order("start_at", { ascending: true }).limit(2000);
    if (error) return out;
    out.push(...(data || []).map((m: any) => ({ ...m, attendee_email: String(m.attendee_email || "").toLowerCase() })));
  }
  return out;
}
/** Todo lo que ya tienes en el calendario entre dos fechas (para no proponer huecos ocupados). */
export async function loadBusy(from: Date, to: Date): Promise<CrmMeeting[]> {
  const { data, error } = await db.from("gcal_meetings").select(MEET_COLS).gte("start_at", from.toISOString()).lt("start_at", to.toISOString()).neq("event_status", "cancelled").limit(500);
  return error ? [] : data || [];
}

/* ---------- Crear campaña con contactos del CRM ----------
   Campaña en borrador + sus leads. Cada contacto usa su lead si ya existe (por lead_id o por email);
   si no, se crea como lead «solo de campaña» (no ensucia tus listas). Los que estén en Bloqueados los
   descarta la base (trigger) y se cuentan aparte. */
export interface CampaignFromCrm { campaignId: string; added: number; blocked: number }

export async function createCampaignFromContacts(
  userId: string, name: string, contacts: CrmContact[], onProgress?: (done: number, total: number) => void,
): Promise<CampaignFromCrm> {
  const { data: camp, error: cErr } = await supabase.from("campaigns").insert({ user_id: userId, name: name.trim(), status: "draft" }).select("id").single();
  if (cErr || !camp) throw cErr || new Error("No se pudo crear la campaña");
  const campaignId = (camp as { id: string }).id;
  const total = contacts.length;
  let added = 0, blocked = 0;
  for (let i = 0; i < contacts.length; i += 300) {
    const chunk = contacts.slice(i, i + 300);
    const emails = chunk.map((c) => c.email.trim().toLowerCase());
    // Leads que ya existen en la cuenta con ese email (el más antiguo, por si hay repetidos). Se busca
    // también tal cual estaba escrito: hay leads antiguos guardados con mayúsculas.
    const lookup = [...new Set([...emails, ...chunk.map((c) => c.email.trim())])];
    const { data: found, error: fErr } = await supabase.from("leads").select("id, email").eq("user_id", userId).in("email", lookup).order("created_at", { ascending: true });
    if (fErr) throw fErr;
    const byEmail = new Map<string, string>();
    for (const r of (found || []) as { id: string; email: string }[]) if (!byEmail.has(r.email.toLowerCase())) byEmail.set(r.email.toLowerCase(), r.id);
    const missing = chunk.filter((c) => !byEmail.has(c.email.trim().toLowerCase()));
    if (missing.length) {
      const { data: ins, error: iErr } = await supabase.from("leads").insert(
        missing.map((c) => ({ user_id: userId, email: c.email.trim().toLowerCase(), custom_fields: leadFieldsFor(c), is_campaign_only: true })),
      ).select("id, email");
      if (iErr) throw iErr;
      for (const r of (ins || []) as { id: string; email: string }[]) byEmail.set(r.email.toLowerCase(), r.id);
      blocked += missing.length - (ins?.length || 0);
    }
    const ids = [...new Set(emails.map((e) => byEmail.get(e)).filter(Boolean) as string[])];
    if (ids.length) {
      const { error: lErr } = await supabase.from("campaign_leads").upsert(ids.map((lead_id) => ({ campaign_id: campaignId, lead_id })), { onConflict: "campaign_id,lead_id", ignoreDuplicates: true });
      if (lErr) throw lErr;
      added += ids.length;
    }
    onProgress?.(Math.min(i + chunk.length, total), total);
  }
  return { campaignId, added, blocked };
}
