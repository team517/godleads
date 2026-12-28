import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { LAUNCH_TERMS } from "@/lib/launch-terms";
import { D, ico } from "@/components/funny-ia/AiCards";
import { TONOS, type AiSettings, type ToneStyle } from "../../../supabase/functions/_shared/funny-ai-rules";

/* «Personalizar Funny» (diseño 18-12-2026): Tu negocio, Tono, Fuentes y Memoria. Todo se guarda de
   verdad (ai_settings, ai_sources, ai_memories) y Funny lo usa en cada búsqueda y en cada email. */

const db = supabase as any;

export const AJUSTES_VACIOS: AiSettings = {
  autonomy: "confirm", company: "", website: "", offer: "", roles: [], sectors: [], locations: [],
  tone_style: "cercano", instructions: "", signature: "", booking_url: "", autopilot_terms_at: null,
};

export function useAiSettings() {
  const { user } = useAuth();
  const uid = user?.id;
  const [settings, setSettings] = useState<AiSettings | null>(null);
  useEffect(() => {
    if (!uid) { setSettings(AJUSTES_VACIOS); return; }
    let off = false;
    db.from("ai_settings").select("*").eq("user_id", uid).maybeSingle().then(
      ({ data }: { data: Partial<AiSettings> | null }) => {
        if (off) return;
        const d = { ...AJUSTES_VACIOS, ...(data || {}) } as AiSettings;
        setSettings({ ...d, roles: d.roles || [], sectors: d.sectors || [], locations: d.locations || [] });
      },
      () => { if (!off) setSettings(AJUSTES_VACIOS); },
    );
    return () => { off = true; };
  }, [uid]);
  /** Guarda solo lo que cambia (y lo pinta al momento). */
  const save = useCallback(async (patch: Partial<AiSettings>): Promise<boolean> => {
    if (!uid) return false;
    const { error } = await db.from("ai_settings").upsert({ user_id: uid, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) { toast.error("No se pudo guardar. Inténtalo de nuevo."); return false; }
    setSettings((s) => ({ ...(s || AJUSTES_VACIOS), ...patch }));
    return true;
  }, [uid]);
  /** Lo guardó el servidor («Permitir que haga cambios»): sólo hay que pintarlo. */
  const refrescar = useCallback((patch: Partial<AiSettings>) => setSettings((s) => ({ ...(s || AJUSTES_VACIOS), ...patch })), []);
  return { settings, save, refrescar };
}

export type AiSource = { id: string; kind: "web" | "file" | "note"; name: string; detail: string; created_at: string };
export type AiMemory = { id: string; text: string; origin: "funny" | "user"; created_at: string };

export function useFuentesMemoria() {
  const { user } = useAuth();
  const uid = user?.id;
  const [sources, setSources] = useState<AiSource[] | null>(null);
  const [memories, setMemories] = useState<AiMemory[] | null>(null);
  const reload = useCallback(async () => {
    if (!uid) { setSources([]); setMemories([]); return; }
    const [{ data: s }, { data: m }] = await Promise.all([
      db.from("ai_sources").select("id, kind, name, detail, created_at").order("created_at"),
      db.from("ai_memories").select("id, text, origin, created_at").order("created_at", { ascending: false }),
    ]);
    setSources((s || []) as AiSource[]);
    setMemories((m || []) as AiMemory[]);
  }, [uid]);
  useEffect(() => { void reload(); }, [reload]);
  return { sources, setSources, memories, setMemories, reload };
}

/** «Hace 3 días», «Hoy», «Ayer»… */
export function hace(iso: string, now = new Date()): string {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const t = new Date(iso);
  const dias = Math.floor((d0.getTime() - new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()) / 86_400_000);
  if (dias <= 0) return "Hoy";
  if (dias === 1) return "Ayer";
  if (dias < 7) return `Hace ${dias} días`;
  if (dias < 14) return "Hace 1 semana";
  if (dias < 60) return `Hace ${Math.floor(dias / 7)} semanas`;
  return t.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

type Tab = "neg" | "tono" | "src" | "mem";
const TABS: { k: Tab; t: string; d: string }[] = [
  { k: "neg", t: "Tu negocio", d: "M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1" },
  { k: "tono", t: "Tono", d: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4" },
  { k: "src", t: "Fuentes", d: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4" },
  { k: "mem", t: "Memoria", d: D.sparkle },
];
const X = "M6 6l12 12M18 6L6 18";
const TRASH = "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3";
const DOC = "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4";

/** Campo de texto que guarda al salir (y no pisa lo que escribes mientras tanto). */
function Campo({ value, onSave, area, rows, placeholder, max }: { value: string; onSave: (v: string) => void; area?: boolean; rows?: number; placeholder?: string; max: number }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { const t = v.trim(); if (t !== value.trim()) onSave(t); };
  return area
    ? <textarea className="fa-inp" rows={rows || 2} style={{ resize: "vertical" }} value={v} maxLength={max} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} />
    : <input className="fa-inp" value={v} maxLength={max} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}

function Chips({ titulo, items, onChange, ejemplo }: { titulo: string; items: string[]; onChange: (v: string[]) => void; ejemplo: string }) {
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState("");
  const add = () => {
    const t = v.replace(/\s+/g, " ").trim().slice(0, 60);
    setV(""); setAdding(false);
    if (t && !items.some((x) => x.toLowerCase() === t.toLowerCase()) && items.length < 20) onChange([...items, t]);
  };
  return (
    <div style={{ marginTop: 16 }}>
      <span className="fa-lbl">{titulo}</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {items.map((c) => (
          <span key={c} className="fa-chipx">{c}<button type="button" onClick={() => onChange(items.filter((x) => x !== c))} aria-label={`Quitar ${c}`}>{ico(X, 13, 2.4)}</button></span>
        ))}
        {adding ? (
          <input className="fa-addin" autoFocus value={v} placeholder={ejemplo} aria-label={`Añadir a ${titulo}`} onChange={(e) => setV(e.target.value)} onBlur={add}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") { setV(""); setAdding(false); } }} />
        ) : (
          <button type="button" className="fa-tool" onClick={() => setAdding(true)}>{ico(D.plus, 13, 2.4)}Añadir</button>
        )}
      </div>
    </div>
  );
}

async function callFunny<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("funny-ai", { body });
  if (error) {
    let msg = "No se pudo conectar con Funny.";
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  return data as T;
}

export function PersonalizarModal({ settings, save, fm, initialTab = "neg", onClose }: {
  settings: AiSettings; save: (p: Partial<AiSettings>) => Promise<boolean>;
  fm: ReturnType<typeof useFuentesMemoria>; initialTab?: Tab; onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [url, setUrl] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const addSource = async (body: Record<string, unknown>, label: string) => {
    if (reading) return;
    setReading(label);
    try {
      const r = await callFunny<{ source: AiSource }>({ action: "add_source", ...body });
      fm.setSources((s) => [...(s || []), r.source]);
      toast.success("Fuente leída");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReading(null);
    }
  };
  const addUrl = () => { const u = url.trim(); if (!u) return; setUrl(""); void addSource({ url: u }, u); };
  const addFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast.error("El archivo pesa más de 20 MB."); return; }
    setReading(f.name);
    let text = "";
    let pages = 0;
    try {
      const { readFileText, readPdfPages } = await import("@/lib/read-file-text");
      if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
        const ps = await readPdfPages(f, 40);
        pages = ps.length; text = ps.join("\n").trim();
      } else text = await readFileText(f);
    } catch (e) {
      setReading(null);
      toast.error((e as Error).message || "No se pudo leer el archivo.");
      return;
    }
    setReading(null);
    if (text.replace(/\s+/g, "").length < 20) { toast.error("No he encontrado texto en ese archivo (¿es un PDF escaneado?)."); return; }
    await addSource({ name: f.name.slice(0, 120), text: text.slice(0, 60000), pages }, f.name);
  };
  const delSource = async (id: string) => {
    const { error } = await db.from("ai_sources").delete().eq("id", id);
    if (error) { toast.error("No se pudo borrar"); return; }
    fm.setSources((s) => (s || []).filter((x) => x.id !== id));
  };
  const delMemory = async (id: string) => {
    const { error } = await db.from("ai_memories").delete().eq("id", id);
    if (error) { toast.error("No se pudo borrar"); return; }
    fm.setMemories((m) => (m || []).filter((x) => x.id !== id));
  };

  const tono: ToneStyle = settings.tone_style in TONOS ? settings.tone_style : "cercano";
  return (
    <div className="gp-ov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gp-modal" role="dialog" aria-modal="true" aria-label="Personalizar Funny" data-testid="fia-personalizar">
        <div className="gp-mnav">
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 8px 14px" }}>
            <button type="button" className="gp-icb" onClick={onClose} aria-label="Cerrar">{ico(X)}</button>
          </div>
          {TABS.map((t) => (
            <button key={t.k} type="button" className={tab === t.k ? "gp-nav on" : "gp-nav"} onClick={() => setTab(t.k)}>{ico(t.d, 17, 2)}{t.t}</button>
          ))}
        </div>
        <div style={{ flex: 1, minWidth: 0, overflow: "auto", padding: "26px 30px" }}>
          {tab === "neg" && (
            <>
              <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-.02em" }}>Tu negocio</h2>
              <div style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", marginTop: 4 }}>Funny usa esto en cada búsqueda y en cada email.</div>
              <div className="gp-2col" style={{ marginTop: 20 }}>
                <label><span className="fa-lbl">Empresa</span><Campo value={settings.company} max={120} placeholder="Tu empresa" onSave={(v) => void save({ company: v })} /></label>
                <label><span className="fa-lbl">Web</span><Campo value={settings.website} max={200} placeholder="tuempresa.com" onSave={(v) => void save({ website: v })} /></label>
              </div>
              <label style={{ display: "block", marginTop: 14 }}><span className="fa-lbl">¿Qué vendes?</span>
                <Campo area value={settings.offer} max={2000} placeholder="Qué ofreces, a quién ayuda y un resultado que hayas conseguido." onSave={(v) => void save({ offer: v })} />
              </label>
              <Chips titulo="¿A quién le vendes? · Cargos" ejemplo="Ej.: CEO" items={settings.roles} onChange={(v) => void save({ roles: v })} />
              <Chips titulo="Sectores" ejemplo="Ej.: SaaS B2B" items={settings.sectors} onChange={(v) => void save({ sectors: v })} />
              <Chips titulo="Ubicaciones" ejemplo="Ej.: Madrid" items={settings.locations} onChange={(v) => void save({ locations: v })} />
            </>
          )}
          {tab === "tono" && (
            <>
              <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-.02em" }}>Cómo escribe Funny</h2>
              <div style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", marginTop: 4 }}>Elige un tono y añade instrucciones propias.</div>
              <div className="fa-seg" style={{ marginTop: 18 }}>
                {(Object.keys(TONOS) as ToneStyle[]).map((k) => (
                  <button key={k} type="button" className={tono === k ? "on" : ""} onClick={() => void save({ tone_style: k })}>{TONOS[k].label}</button>
                ))}
              </div>
              <div style={{ marginTop: 14, background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: "14px 16px", fontSize: 15, lineHeight: 1.6, color: "var(--dk-f-27272a)" }}>
                <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".05em", color: "var(--dk-f-8a8a96)", marginBottom: 6 }}>ASÍ SUENA</div>
                {TONOS[tono].ejemplo}
              </div>
              <label style={{ display: "block", marginTop: 18 }}><span className="fa-lbl">Instrucciones para Funny</span>
                <Campo area rows={4} value={settings.instructions} max={2000} placeholder="Ej.: Tutea siempre. No hables de precio en el primer email. Firma como Lucía. Máximo 90 palabras." onSave={(v) => void save({ instructions: v })} />
              </label>
            </>
          )}
          {tab === "src" && (
            <>
              <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-.02em" }}>Fuentes</h2>
              <div style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", marginTop: 4 }}>Lo que Funny ha leído para entender tu negocio.</div>
              <input ref={fileRef} type="file" hidden accept=".pdf,.txt,.md,.csv,.html,.htm,.json,application/pdf,text/*" onChange={(e) => { void addFile(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" className={`fa-drop${over ? " over" : ""}`} style={{ marginTop: 18 }} disabled={!!reading}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                  e.preventDefault(); setOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) { void addFile(f); return; }
                  const t = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
                  if (t) void addSource({ url: t.trim() }, t.trim());
                }}>
                <div style={{ color: "var(--dk-f-6a1bfd)", display: "flex", justifyContent: "center" }}>{ico("M12 16V4M6 10l6-6 6 6M4 20h16", 22)}</div>
                <b style={{ display: "block", marginTop: 6, color: "var(--dk-f-18181b)" }}>Arrastra documentos o pega un enlace</b>
                PDF, presentaciones, webs o notas
              </button>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <input className="fa-inp" value={url} placeholder="Pega un enlace: tuempresa.com/casos" aria-label="Enlace para leer"
                  onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addUrl(); }}
                  onPaste={(e) => { const t = e.clipboardData.getData("text").trim(); if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+/.test(t) && !url) { e.preventDefault(); setUrl(""); void addSource({ url: t }, t); } }} />
                <button type="button" className="fa-b" disabled={!url.trim() || !!reading} onClick={addUrl}>Leer</button>
              </div>
              {reading && (
                <div className="fa-src" style={{ marginTop: 8 }}>
                  <span style={{ width: 34, height: 34, borderRadius: 10, background: "var(--dk-b-f4f4f8)", color: "var(--dk-f-52525b)", display: "flex", alignItems: "center", justifyContent: "center" }}>{ico(DOC, 16, 2)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{reading}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-8a8a96)" }}>Subido ahora</span><div className="fa-bar"><i style={{ width: "55%" }} /></div></span>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--dk-f-6a1bfd)" }}>Leyendo…</span>
                </div>
              )}
              {fm.sources === null && <div style={{ padding: 20, display: "flex", justifyContent: "center" }}><Loader2 className="h-4 w-4 animate-spin" /></div>}
              {fm.sources && !fm.sources.length && !reading && <div className="gp-empty">Todavía no has añadido nada. Empieza por tu web o tu presentación comercial.</div>}
              {(fm.sources || []).map((s) => {
                const web = s.kind === "web";
                const pdf = /\.pdf$/i.test(s.name);
                return (
                  <div key={s.id} className="fa-src" style={{ marginTop: 8 }}>
                    <span style={{ width: 34, height: 34, borderRadius: 10, background: web ? "var(--dk-b-eef0ff)" : pdf ? "var(--dk-b-fdecec)" : "var(--dk-b-f1eeff)", color: web ? "var(--dk-f-1d33fd)" : pdf ? "var(--dk-f-dc2626)" : "var(--dk-f-6a1bfd)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(web ? D.globe : DOC, 16, 2)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-8a8a96)" }}>{s.detail}</span></span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--dk-f-0c7a4b)" }}>Leído</span>
                    <button type="button" className="gp-icb" onClick={() => void delSource(s.id)} aria-label={`Borrar ${s.name}`}>{ico(TRASH, 16)}</button>
                  </div>
                );
              })}
            </>
          )}
          {tab === "mem" && (
            <>
              <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-.02em" }}>Memoria</h2>
              <div style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", marginTop: 4 }}>Lo que Funny ha aprendido de tus campañas. Bórralo cuando quieras.</div>
              <div style={{ marginTop: 16 }}>
                {fm.memories === null && <div style={{ padding: 20, display: "flex", justifyContent: "center" }}><Loader2 className="h-4 w-4 animate-spin" /></div>}
                {fm.memories && !fm.memories.length && <div className="gp-empty">Aún no ha aprendido nada. Dile «recuerda que…» en el chat o deja que aprenda de tus campañas.</div>}
                {(fm.memories || []).map((x) => (
                  <div key={x.id} className="gp-mem">
                    <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}>{ico(D.sparkle, 16)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontWeight: 600 }}>{x.text}</b><span style={{ fontSize: 13, color: "var(--dk-f-8a8a96)" }}>{hace(x.created_at)}{x.origin === "user" ? " · lo pediste tú" : ""}</span></span>
                    <button type="button" className="gp-icb" onClick={() => void delMemory(x.id)} aria-label="Borrar">{ico(TRASH, 16)}</button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Activar el piloto automático: se aceptan las 3 condiciones de envío (lanzar sin preguntar). */
export function PilotoDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => Promise<void> }) {
  const [terms, setTerms] = useState<boolean[]>(LAUNCH_TERMS.map(() => false));
  const [busy, setBusy] = useState(false);
  return (
    <div className="gp-ov" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="gp-modal small" role="dialog" aria-modal="true" aria-label="Activar piloto automático" data-testid="fia-piloto">
        <div style={{ padding: "24px 26px 8px", display: "flex", gap: 14, alignItems: "flex-start" }}>
          <span style={{ width: 42, height: 42, borderRadius: 13, background: "linear-gradient(135deg,var(--dk-b-1d33fd),var(--dk-b-6a1bfd))", color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(D.bolt, 19, 2.2)}</span>
          <div>
            <h2 style={{ margin: 0, fontSize: 20, letterSpacing: "-.02em" }}>Activar el piloto automático</h2>
            <p style={{ margin: "6px 0 0", fontSize: 14.5, lineHeight: 1.55, color: "var(--dk-f-52525b)" }}>
              Funny creará campañas, añadirá leads, cambiará opciones y podrá lanzar campañas sin pedirte permiso, dentro de tus límites de envío. Puedes apagarlo cuando quieras.
            </p>
          </div>
        </div>
        <div className="fa-terms" style={{ margin: "10px 0 0", borderTop: "1px solid var(--dk-l-f1f1f6)" }}>
          <b style={{ fontSize: 14 }}>Para lanzar sin preguntarte, acepta:</b>
          {LAUNCH_TERMS.map((t, i) => (
            <label key={i}>
              <input type="checkbox" checked={terms[i]} onChange={(e) => setTerms((x) => x.map((v, j) => (j === i ? e.target.checked : v)))} />
              <span>{t}</span>
            </label>
          ))}
        </div>
        <div className="fa-btns" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="fa-b" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="button" className="fa-b p" disabled={busy || !terms.every(Boolean)} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : ico(D.bolt, 15, 2.4)}Activar piloto automático
          </button>
        </div>
      </div>
    </div>
  );
}
