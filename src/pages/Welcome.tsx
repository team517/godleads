import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { FunnyMark } from "@/components/brand/FunnyMark";
import { SourceMark } from "@/components/welcome/BrandMarks";
import { IconoObjetivo, PanelPortal } from "@/components/welcome/PanelPortal";
import PortalBuilding from "@/components/welcome/PortalBuilding";
import { markWelcomeDone } from "@/hooks/useWelcomeGate";
import { pasosDelPortal, type PasoPortal } from "@/lib/portal-build";
import { GOALS, MAX_GOALS, SOURCES, companyFromWebsite, hostFromWebsite, normalizeWebsite, toggleGoal } from "@/lib/first-run";
import "@/components/welcome/bienvenida.css";

/* =============================================================================
   Bienvenida — lo primero que ve alguien que entra por primera vez.

   Cuatro pantallas encadenadas (cómo nos ha encontrado · qué es esto · su web · qué quiere
   conseguir) y «Preparando tu portal». Diseño del propietario (27-12-2026, lienzo → Portal): a la
   izquierda la pregunta y a la derecha un panel que va montando su portal con lo que contesta.

   Las respuestas se guardan en `user_onboarding`; en cuanto termina, no vuelve a salir.
   Si el guardado falla NO se le deja encerrado aquí: entra igual y se le avisa.
   ========================================================================== */

type Step = "source" | "intro" | "website" | "goals";
const STEPS: Step[] = ["source", "intro", "website", "goals"];

const VENTAJAS = [
  { t: "Conecta tus buzones", d: "Gmail, Outlook o cualquier SMTP, listos para enviar." },
  { t: "Escribe con IA", d: "Cada mensaje sale distinto, con lo que importa a cada lead." },
  { t: "Responde a quien interesa", d: "Las respuestas llegan juntas y ya clasificadas." },
];
const VENTAJA_MS = 4200;
const sinMovimiento = () => typeof window.matchMedia === "function" && !!window.matchMedia("(prefers-reduced-motion: reduce)")?.matches;

const Flecha = ({ atras }: { atras?: boolean }) => (
  <svg viewBox="0 0 24 24" width={atras ? 19 : 21} height={atras ? 19 : 21} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={atras ? "M19 12H5M11 6l-6 6 6 6" : "M5 12h14M13 6l6 6-6 6"} />
  </svg>
);

export default function Welcome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { profile } = useProfile();
  const [stepIndex, setStepIndex] = useState(0);
  const [source, setSource] = useState<string | null>(null);
  const [sourceOther, setSourceOther] = useState("");
  const [website, setWebsite] = useState("");
  const [websiteError, setWebsiteError] = useState(false);
  const [goals, setGoals] = useState<string[]>([]);
  const [hechos, setHechos] = useState(0);
  // Las entradas se animan sólo después de tocar algo: al abrir, todo está ya pintado.
  const [go, setGo] = useState(false);
  // Las tres ventajas pasan solas hasta que se elige una.
  const [ventaja, setVentaja] = useState(0);
  const [elegida, setElegida] = useState(false);

  const step = STEPS[stepIndex];

  useEffect(() => {
    const prev = document.title;
    document.title = "Bienvenido a Funnyleads";
    return () => { document.title = prev; };
  }, []);

  const home = useMemo(
    () => (profile.allowed_routes && profile.allowed_routes.length > 0 ? profile.allowed_routes[0] : "/dashboard"),
    [profile.allowed_routes],
  );

  // Al terminar (o al omitir) se enseña «Preparando tu portal»: su primer paso guarda las
  // respuestas y los siguientes precargan cada sección del panel. Después, dentro.
  const [pasos, setPasos] = useState<PasoPortal[] | null>(null);
  const finish = () => {
    if (!user || pasos) return;
    setGo(true);
    setPasos(pasosDelPortal(guardar));
  };
  const entrar = () => {
    if (!user) return;
    markWelcomeDone(user.id);
    navigate(home, { replace: true });
  };

  const guardar = async () => {
    if (!user) return;
    const { error } = await (supabase as any).from("user_onboarding").upsert({
      user_id: user.id,
      source,
      source_other: source === "other" ? (sourceOther.trim() || null) : null,
      website: normalizeWebsite(website),
      goals,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    // Aunque el guardado falle, nadie se queda encerrado en la bienvenida.
    if (error) toast.error("No hemos podido guardar tus respuestas, pero ya puedes entrar.");
  };

  const next = () => {
    if (step === "website") {
      const raw = website.trim();
      if (raw && !normalizeWebsite(raw)) { setWebsiteError(true); return; }
    }
    if (stepIndex === STEPS.length - 1) { finish(); return; }
    setGo(true);
    setStepIndex((i) => i + 1);
  };

  const back = () => { setWebsiteError(false); setStepIndex((i) => i - 1); };
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); next(); } };

  useEffect(() => {
    if (step !== "intro" || elegida || pasos || sinMovimiento()) return;
    const t = window.setInterval(() => setVentaja((v) => (v + 1) % VENTAJAS.length), VENTAJA_MS);
    return () => window.clearInterval(t);
  }, [step, elegida, pasos]);

  const canContinue = step === "source" ? !!source : step === "goals" ? goals.length > 0 : true;
  const cta = step === "intro" ? "Empezar" : step === "goals" ? "Entrar" : step === "website" && !website.trim() ? "Ahora no" : "Continuar";

  return (
    <div className={go ? "bv go" : "bv"}>
      <section className="bv-l">
        <header className="bv-top">
          <FunnyMark size={40} title="Funnyleads" />
          {!pasos && (
            <>
              <div className="bv-seg" role="img" aria-label={`Paso ${stepIndex + 1} de ${STEPS.length}`}>
                {STEPS.map((s, i) => <i key={s} className={i <= stepIndex ? "on" : undefined} />)}
              </div>
              <button type="button" className="bv-skip" onClick={finish}>Omitir</button>
            </>
          )}
        </header>

        {pasos ? (
          <PortalBuilding pasos={pasos} onProgress={setHechos} onDone={entrar} />
        ) : (
          <>
            <div key={step} className="bv-main bv-in">
              {step === "source" && (
                <>
                  <h1 className="bv-h">¿Cómo nos has encontrado?</h1>
                  <div className="bv-src">
                    {SOURCES.map((s) => (
                      <button key={s.id} type="button" className={source === s.id ? "bv-o on" : "bv-o"} aria-pressed={source === s.id} onClick={() => { setGo(true); setSource(s.id); }}>
                        <span className="bv-m"><SourceMark id={s.id} /></span>
                        <span className="bv-t">{s.label}</span>
                      </button>
                    ))}
                  </div>
                  {source === "other" && (
                    <label className="bv-field bv-field-sm bv-in">
                      <input
                        autoFocus
                        value={sourceOther}
                        onChange={(e) => setSourceOther(e.target.value)}
                        onKeyDown={enter}
                        placeholder="¿Dónde nos viste?"
                        aria-label="¿Dónde nos viste?"
                        maxLength={120}
                      />
                    </label>
                  )}
                </>
              )}

              {step === "intro" && (
                <>
                  <h1 className="bv-h">Hola, soy Funnyleads</h1>
                  <div className="bv-fea">
                    {VENTAJAS.map((v, i) => (
                      <button key={v.t} type="button" className={ventaja === i ? "bv-f on" : "bv-f"} aria-pressed={ventaja === i} onClick={() => { setVentaja(i); setElegida(true); }}>
                        <b>{v.t}</b>
                        <span>{v.d}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {step === "website" && (
                <>
                  <h1 className="bv-h">¿Cuál es la web de tu empresa?</h1>
                  <p className="bv-p">Así entendemos a qué te dedicas y personalizamos tus campañas.</p>
                  <label className={websiteError ? "bv-field bad" : "bv-field"}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3.4 3.3 3.4 14.7 0 18M12 3c-3.4 3.3-3.4 14.7 0 18" /></svg>
                    <input
                      autoFocus
                      value={website}
                      onChange={(e) => { setWebsite(e.target.value); setWebsiteError(false); }}
                      onKeyDown={enter}
                      placeholder="tuempresa.com"
                      aria-label="Web de tu empresa"
                      aria-invalid={websiteError}
                      inputMode="url"
                      autoComplete="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={200}
                    />
                  </label>
                  {websiteError && <p role="alert" className="bv-err">Eso no parece una web. Escríbela como «tuempresa.com».</p>}
                </>
              )}

              {step === "goals" && (
                <>
                  <h1 className="bv-h">¿Qué quieres lograr?</h1>
                  <p className="bv-p" aria-live="polite">{goals.length ? `${goals.length} de ${MAX_GOALS} elegidas` : `Elige hasta ${MAX_GOALS}.`}</p>
                  <div className="bv-goals">
                    {GOALS.map((g) => {
                      const n = goals.indexOf(g.id) + 1;
                      const lleno = !n && goals.length >= MAX_GOALS;
                      return (
                        <button key={g.id} type="button" className={`bv-o bv-g${n ? " on" : ""}${lleno ? " off" : ""}`} aria-pressed={n > 0} aria-disabled={lleno || undefined} onClick={() => setGoals((gs) => toggleGoal(gs, g.id))}>
                          <IconoObjetivo id={g.id} className="bv-ic" />
                          <span className="bv-t">{g.label}</span>
                          {n > 0 && <span className="bv-n" aria-hidden="true">{n}</span>}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <footer className="bv-foot">
              {stepIndex > 0 ? <button type="button" className="bv-back" onClick={back}><Flecha atras />Atrás</button> : <span />}
              <button type="button" className="bv-cta" disabled={!canContinue} onClick={next}>{cta}<Flecha /></button>
            </footer>
          </>
        )}
      </section>

      <PanelPortal
        paso={pasos ? "portal" : step}
        source={source}
        ventaja={ventaja}
        empresa={companyFromWebsite(website)}
        dominio={hostFromWebsite(website)}
        goals={goals}
        hechos={hechos}
      />
    </div>
  );
}
