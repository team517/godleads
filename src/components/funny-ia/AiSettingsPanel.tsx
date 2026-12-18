import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { AiSettings, Autonomy } from "../../../supabase/functions/_shared/funny-ai-rules";

/* Ajustes y Conocimiento de Funny IA (18-12-2026). Se guardan en ai_settings (una fila por usuario). */

export const AJUSTES_VACIOS: AiSettings = { autonomy: "confirm", business: "", audience: "", offer: "", tone: "", signature: "", booking_url: "", knowledge: "" };

export function useAiSettings() {
  const { user } = useAuth();
  const uid = user?.id;
  const [settings, setSettings] = useState<AiSettings | null>(null);
  useEffect(() => {
    if (!uid) { setSettings(AJUSTES_VACIOS); return; }
    let off = false;
    (supabase as any).from("ai_settings").select("*").eq("user_id", uid).maybeSingle().then(
      ({ data }: { data: Partial<AiSettings> | null }) => { if (!off) setSettings({ ...AJUSTES_VACIOS, ...(data || {}) } as AiSettings); },
      () => { if (!off) setSettings(AJUSTES_VACIOS); },
    );
    return () => { off = true; };
  }, [uid]);
  const save = async (patch: Partial<AiSettings>): Promise<boolean> => {
    if (!user) return false;
    const next = { ...(settings || AJUSTES_VACIOS), ...patch };
    const { error } = await (supabase as any).from("ai_settings").upsert({ user_id: user.id, ...next, updated_at: new Date().toISOString() });
    if (error) { toast.error(`No se pudo guardar: ${error.message}`); return false; }
    setSettings(next);
    return true;
  };
  return { settings, save };
}

const VIDEO_SRC = "/landing/web/assets/video/demo-funnyleads.mp4";
const VIDEO_POSTER = "/landing/web/assets/video/demo-poster.jpg";

/** Vídeo «Cómo funciona»: la miniatura y, al pulsarla, el vídeo en el mismo hueco. */
export function FiaVideo({ title, text }: { title: string; text: string }) {
  const [play, setPlay] = useState(false);
  return (
    <div className={`fia-video${play ? " playing" : ""}`}>
      {play ? (
        <video src={VIDEO_SRC} poster={VIDEO_POSTER} controls autoPlay playsInline aria-label={title} />
      ) : (
        <>
          <button type="button" className="fia-video-thumb" onClick={() => setPlay(true)} aria-label={`Ver el vídeo: ${title}`}>
            <img src={VIDEO_POSTER} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
            <span className="fia-video-play"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg></span>
          </button>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{title}</div>
            <div style={{ fontSize: 14.5, color: "#52525B", marginTop: 4, lineHeight: 1.5 }}>{text}</div>
            <button type="button" className="fia-ghost" style={{ marginTop: 10, padding: "6px 12px", fontSize: 13.5 }} onClick={() => setPlay(true)}>Ver vídeo · 1 min</button>
          </div>
        </>
      )}
    </div>
  );
}

export function AutonomyPicker({ value, onChange }: { value: Autonomy; onChange: (a: Autonomy) => void }) {
  return (
    <div className="fia-modes" role="radiogroup" aria-label="Cómo aplica los cambios">
      <button type="button" role="radio" aria-checked={value === "confirm"} className="fia-modecard" onClick={() => onChange("confirm")}>
        <b><span style={{ width: 9, height: 9, borderRadius: "50%", background: "#1D33FD" }} />Confirmar cada cambio <span style={{ fontSize: 12, fontWeight: 700, color: "#1D33FD", background: "#EEF0FF", borderRadius: 999, padding: "1px 8px" }}>Recomendado</span></b>
        <span>Funny prepara la campaña, los leads o el cambio y tú pulsas «Aplicar» en cada tarjeta.</span>
      </button>
      <button type="button" role="radio" aria-checked={value === "full"} className="fia-modecard" onClick={() => onChange("full")}>
        <b><span style={{ width: 9, height: 9, borderRadius: "50%", background: "#22C55E" }} />Acceso total</b>
        <span>Crea campañas, sube leads y cambia opciones sin preguntar. Lanzar o reanudar una campaña siempre te lo pregunta: es lo único que envía correos.</span>
      </button>
    </div>
  );
}

export function AiSettingsPanel({ view, settings, onSave }: { view: "ajustes" | "conocimiento"; settings: AiSettings | null; onSave: (p: Partial<AiSettings>) => Promise<boolean> }) {
  const [draft, setDraft] = useState<AiSettings | null>(settings);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(settings); }, [settings]);
  if (!draft) return <div style={{ display: "flex", justifyContent: "center", padding: 80 }}><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const set = (k: keyof AiSettings) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const guardar = async () => { setSaving(true); const ok = await onSave(draft); setSaving(false); if (ok) toast.success("Guardado. Funny lo usará desde el próximo mensaje."); };

  if (view === "conocimiento") return (
    <div className="fia-panel fia-rise">
      <h1 className="fia-h1">Conocimiento</h1>
      <p className="fia-lead">Lo que Funny debe saber de tu negocio para escribir como tú: casos de éxito, datos, precios orientativos, objeciones frecuentes, lo que nunca debe decir…</p>
      <div className="fia-sec">
        <div className="fia-field" style={{ marginTop: 0 }}>
          <label htmlFor="fia-k">Tu base de conocimiento</label>
          <textarea id="fia-k" rows={16} maxLength={6000} value={draft.knowledge} onChange={set("knowledge")}
            placeholder={"Ej.\n- Ayudamos a clínicas dentales a llenar la agenda: +32 citas al mes de media.\n- Caso: Clínica Sonrisa pasó de 40 a 95 primeras visitas en 3 meses.\n- No hablamos de precios por correo: siempre llamada de 15 min.\n- Objeción típica: «ya tenemos agencia» → somos complementarios, solo hacemos captación."} />
          <span className="fia-hint">{draft.knowledge.length.toLocaleString("es-ES")} / 6.000 caracteres · no pongas contraseñas ni datos personales.</span>
        </div>
      </div>
      <div className="fia-save"><button type="button" className="fia-btn" disabled={!dirty || saving} onClick={() => void guardar()}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar</button></div>
    </div>
  );

  return (
    <div className="fia-panel fia-rise">
      <h1 className="fia-h1">Ajustes de Funny IA</h1>
      <p className="fia-lead">Cómo trabaja Funny contigo y lo básico de tu negocio. Con esto escribe campañas a tu medida desde el primer mensaje.</p>
      <div style={{ marginTop: 20 }}>
        <FiaVideo title="Cómo configurar Funny IA" text="Elige cuánto control quieres, cuéntale qué vendes y a quién, y pídele tu primera campaña." />
      </div>
      <div className="fia-sec">
        <h2>Cómo aplica los cambios</h2>
        <p>Puedes cambiarlo cuando quieras, también desde el cuadro de escribir.</p>
        <AutonomyPicker value={draft.autonomy} onChange={(a) => setDraft({ ...draft, autonomy: a })} />
      </div>
      <div className="fia-sec">
        <h2>Sobre tu negocio</h2>
        <p>Funny lo usa para escribir tus correos. Todo es opcional.</p>
        <div className="fia-field"><label htmlFor="fia-b">Qué hace tu empresa</label><textarea id="fia-b" rows={2} maxLength={1500} value={draft.business} onChange={set("business")} placeholder="Agencia de captación para clínicas dentales en España" /></div>
        <div className="fia-field"><label htmlFor="fia-o">Qué ofreces y qué resultado consigues</label><textarea id="fia-o" rows={2} maxLength={1500} value={draft.offer} onChange={set("offer")} placeholder="Llenamos la agenda con pacientes nuevos: +30 primeras visitas al mes" /></div>
        <div className="fia-field"><label htmlFor="fia-a">A quién te diriges</label><input id="fia-a" maxLength={300} value={draft.audience} onChange={set("audience")} placeholder="Dueños y gerentes de clínicas dentales, 1-5 sedes" /></div>
        <div className="fia-field"><label htmlFor="fia-t">Tono</label><input id="fia-t" maxLength={200} value={draft.tone} onChange={set("tone")} placeholder="Cercano, directo, de tú" /></div>
        <div className="fia-field"><label htmlFor="fia-s">Firma</label><input id="fia-s" maxLength={200} value={draft.signature} onChange={set("signature")} placeholder="Vacío = el nombre de cada buzón que envía" /></div>
        <div className="fia-field"><label htmlFor="fia-u">Enlace para reservar llamada</label><input id="fia-u" type="url" maxLength={300} value={draft.booking_url} onChange={set("booking_url")} placeholder="https://calendly.com/tu-enlace" /></div>
      </div>
      <div className="fia-save"><button type="button" className="fia-btn" disabled={!dirty || saving} onClick={() => void guardar()}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar cambios</button></div>
    </div>
  );
}
