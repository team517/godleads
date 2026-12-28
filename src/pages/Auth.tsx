import { useState, useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useSearchParams, Link, useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { markJustLoggedIn } from "@/components/KeepSessionBanner";
import { openChatbot } from "@/lib/chatbot-events";
import { BanderasIdioma } from "@/components/BanderasIdioma";
import { useWebLang } from "@/lib/web-lang";
import "./auth-login.css";

/* Iniciar sesión (rediseño 18-12-2026), calcado de «Login» del diseño Funnyleads rebranding: a la
   izquierda el formulario (email y, al continuar, la contraseña); a la derecha el panel con el
   degradado vivo, la maqueta del producto en movimiento y las tarjetas flotantes. Crear cuenta se
   hace en /empezar (plan, cuenta y tarjeta). Google y Microsoft sólo aparecen si están activados
   en el servicio de acceso; se mira al cargar. */

type Proveedor = "google" | "azure";
type Traduce = <T>(es: T, en: T) => T;

/** Los avisos del servicio de acceso llegan en inglés y los nuestros en español: cada uno, en el idioma de la pantalla. */
const AVISOS_ACCESO: [es: string, en: string][] = [
  ["El email o la contraseña no son correctos.", "Invalid login credentials"],
  ["Aún no has confirmado tu correo. Abre el enlace que te enviamos.", "Email not confirmed"],
  ["El servicio de acceso está tardando. Espera unos segundos y vuelve a intentarlo.", "Sign-in is taking a while. Wait a few seconds and try again."],
  ["No se pudo iniciar sesión. Inténtalo de nuevo.", "We couldn't log you in. Please try again."],
];
function avisoAcceso(msg: string, lang: "es" | "en"): string {
  const par = AVISOS_ACCESO.find((p) => p.includes(msg));
  return par ? par[lang === "en" ? 1 : 0] : msg;
}

/** Proveedores de acceso activados en Supabase (GET /auth/v1/settings con la clave pública). */
let proveedoresCache: Promise<Proveedor[]> | null = null;
function proveedoresActivos(): Promise<Proveedor[]> {
  if (proveedoresCache) return proveedoresCache;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || typeof fetch === "undefined") return Promise.resolve([]);
  proveedoresCache = fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
    .then((r) => (r.ok ? r.json() : null))
    .then((s: { external?: Record<string, boolean> } | null) => (["google", "azure"] as Proveedor[]).filter((p) => s?.external?.[p] === true))
    .catch(() => { proveedoresCache = null; return []; });
  return proveedoresCache;
}

const ico = (d: string, size = 16, sw = 1.9) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const GoogleLogo = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);
const MicrosoftLogo = () => (
  <svg viewBox="0 0 22 22" width="18" height="18" aria-hidden="true">
    <rect x="1" y="1" width="9" height="9" fill="#F25022" /><rect x="12" y="1" width="9" height="9" fill="#7FBA00" />
    <rect x="1" y="12" width="9" height="9" fill="#00A4EF" /><rect x="12" y="12" width="9" height="9" fill="#FFB900" />
  </svg>
);

export default function Auth() {
  const { lang, t, elige } = useWebLang();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Dos pasos, como el diseño: primero el email («Continuar con email») y después la contraseña.
  const [paso, setPaso] = useState<"email" | "password">("email");
  const [verPassword, setVerPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [oauth, setOauth] = useState<Proveedor | null>(null);
  const { signIn, user } = useAuth();
  const navigate = useNavigate();
  const passwordRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  // Auto-redirect if user is already logged in (session kept or active session)
  useEffect(() => {
    if (user) {
      navigate("/dashboard", { replace: true });
    } else {
      setChecking(false);
    }
  }, [user, navigate]);

  useEffect(() => {
    let vivo = true;
    void proveedoresActivos().then((p) => { if (vivo) setProveedores(p); });
    return () => { vivo = false; };
  }, []);

  useEffect(() => { if (paso === "password") passwordRef.current?.focus(); }, [paso]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (paso === "email") {
      if (!email.trim()) return;
      setPaso("password");
      return;
    }
    if (!password) { passwordRef.current?.focus(); return; }
    setLoading(true);
    try {
      const { error } = await signIn(email.trim(), password);
      if (error) {
        toast.error(avisoAcceso(error, lang));
      } else {
        markJustLoggedIn();
        navigate("/dashboard");
      }
    } finally {
      setLoading(false);
    }
  };

  const entrarCon = async (p: Proveedor) => {
    setOauth(p);
    markJustLoggedIn();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: p,
      options: { redirectTo: `${window.location.origin}/dashboard`, ...(p === "azure" ? { scopes: "email" } : {}) },
    });
    if (error) { toast.error(error.message); setOauth(null); }
  };

  const cambiarEmail = () => {
    setPaso("email");
    setPassword("");
    setTimeout(() => emailRef.current?.focus(), 0);
  };

  // Alta (11-11-2026; sin prueba desde el 18-12-2026): crear cuenta se hace en /empezar (plan, cuenta y pago).
  if (searchParams.get("mode") === "signup") {
    const q = new URLSearchParams();
    for (const k of ["plan", "periodo"]) { const v = searchParams.get(k); if (v) q.set(k, v); }
    return <Navigate to={`/empezar${q.toString() ? `?${q}` : ""}`} replace />;
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  const botonProveedor = (p: Proveedor, logo: ReactNode, texto: string) => (
    <button key={p} type="button" className="lgn-btn" onClick={() => void entrarCon(p)} disabled={oauth !== null}>
      {logo}{oauth === p ? t("Abriendo…", "Opening…") : texto}
    </button>
  );

  return (
    <div className="lgn">
      <div className="lgn-form">
        <div className="lgn-top">
          <Link to={t("/", "/en")} className="lgn-logo">
            <img src="/brand/funny-logo-f.webp" alt="" width={32} style={{ width: 32, height: "auto", display: "block" }} />Funnyleads
          </Link>
          <BanderasIdioma lang={lang} onElegir={elige} />
        </div>

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "30px 0" }}>
          <div style={{ width: "100%", maxWidth: 400 }}>
            <div className="lgn-chip lgn-rise">
              <img src="/brand/funny-icono-app.webp" alt="" width={22} height={22} style={{ borderRadius: 7, display: "block" }} />{t("Funny te estaba esperando", "Funny has been waiting for you")}
            </div>
            <h1 className="lgn-h1 lgn-rise r1">{t("Bienvenido de nuevo", "Welcome back")}</h1>
            <p className="lgn-lead lgn-rise r1">{t("Entra para ver tus campañas, tus leads y las respuestas de hoy.", "Log in to see your campaigns, your leads and today's replies.")}</p>

            {proveedores.length > 0 && (
              <>
                <div className="lgn-rise r2" style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 28 }}>
                  {proveedores.includes("google") && botonProveedor("google", <GoogleLogo />, t("Continuar con Google", "Continue with Google"))}
                  {proveedores.includes("azure") && botonProveedor("azure", <MicrosoftLogo />, t("Continuar con Microsoft", "Continue with Microsoft"))}
                </div>
                <div className="lgn-or lgn-rise r2">{t("o con tu email", "or with your email")}</div>
              </>
            )}

            <form className="lgn-rise r3" onSubmit={handleSubmit} style={proveedores.length ? undefined : { marginTop: 28 }}>
              <div>
                <span className="lgn-label">
                  <label htmlFor="email">{t("Email de trabajo", "Work email")}</label>
                  {paso === "password" && <button type="button" className="lgn-link" onClick={cambiarEmail}>{t("Cambiar", "Change")}</button>}
                </span>
                <input ref={emailRef} id="email" className="lgn-in" type="email" placeholder={t("tu@empresa.com", "you@company.com")} autoComplete="email" required
                  value={email} onChange={(e) => setEmail(e.target.value)} readOnly={paso === "password"}
                  style={paso === "password" ? { background: "#F7F7FB", color: "#3F3F46" } : undefined} />
              </div>

              {paso === "password" && (
                <div className="lgn-reveal" style={{ display: "block", marginTop: 14 }}>
                  <span className="lgn-label">
                    <label htmlFor="password">{t("Contraseña", "Password")}</label>
                    <Link to="/restablecer" state={{ email: email.trim() }} className="lgn-link">{t("¿La has olvidado?", "Forgot it?")}</Link>
                  </span>
                  <span className="lgn-pw" style={{ display: "block" }}>
                    <input ref={passwordRef} id="password" className="lgn-in" type={verPassword ? "text" : "password"} placeholder={t("Tu contraseña", "Your password")}
                      autoComplete="current-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
                    <button type="button" className="lgn-eye" onClick={() => setVerPassword((v) => !v)}
                      aria-label={verPassword ? t("Ocultar contraseña", "Hide password") : t("Mostrar contraseña", "Show password")} aria-pressed={verPassword}>
                      {verPassword
                        ? ico("M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.3 2.4-2.6 3.7M6.6 6.6C4.4 8 2.8 10.1 2 12c1 2.5 5 7 10 7 1.6 0 3.1-.5 4.4-1.2", 18)
                        : ico("M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", 18)}
                    </button>
                  </span>
                </div>
              )}

              <button type="submit" className="lgn-go" style={{ marginTop: 14 }} disabled={loading}>
                {loading ? <><span className="lgn-spin" aria-hidden="true" />{t("Entrando…", "Logging in…")}</> : paso === "email" ? t("Continuar con email", "Continue with email") : t("Entrar", "Log in")}
              </button>
            </form>

            <p style={{ margin: "22px 0 0", textAlign: "center", fontSize: 14.5, color: "#52525B" }}>
              {t("¿Aún no tienes cuenta?", "Don't have an account yet?")} <Link to={t("/precios#propuesta", "/en/pricing#propuesta")} style={{ color: "#1D33FD", fontWeight: 700 }}>{t("Pide tu propuesta", "Get your proposal")}</Link>
            </p>
          </div>
        </div>

        <div className="lgn-foot">
          <span>© 2026 Funnyleads</span>
          <button type="button" onClick={() => openChatbot()}>{t("Privacidad", "Privacy")}</button>
          <button type="button" onClick={() => openChatbot()}>{t("Términos", "Terms")}</button>
          <button type="button" onClick={() => openChatbot()} style={{ marginLeft: "auto" }}>{t("¿Necesitas ayuda?", "Need help?")}</button>
        </div>
      </div>

      <PanelLateral t={t} />
    </div>
  );
}

/* ── Panel derecho del diseño (decorativo: las personas y cifras son de ejemplo) ─────────────── */

const SPARKS: [number, number, number, number, number, number, boolean][] = [
  [8, 30, 22, -51, -2.7, 6.9, true], [24, 81, 17, -26, -2.5, 5.1, false], [23, 43, 3, -47, -4.6, 7.2, false], [46, 27, 27, -46, -1.6, 8.4, true],
  [74, 61, 21, -36, -6.9, 8.4, false], [93, 41, 2, -40, -6.1, 5.1, false], [30, 31, -8, -46, -6.7, 5.3, true], [54, 17, -12, -28, -3.5, 6.7, false],
  [20, 11, -20, -51, -1.2, 8.3, false], [88, 33, -16, -32, -4.9, 5.6, true], [12, 19, -10, -26, -6.0, 7.6, false], [48, 20, 27, -35, -4.0, 8.7, false],
  [14, 33, -4, -65, -5.6, 6.1, true], [91, 41, -10, -46, -4.5, 8.6, false], [81, 47, 25, -52, -5.5, 7.9, false], [17, 41, -29, -67, -3.4, 5.8, true],
];

const P = "/brand/personas";
const avatar = (s = 26): CSSProperties => ({ width: s, height: s, borderRadius: "50%", objectFit: "cover" });
const okDot = (s = 18): CSSProperties => ({ width: s, height: s, borderRadius: "50%", background: "#22C55E", color: "#FFFFFF", fontSize: 10, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" });
const pill = (bg: string, color: string): CSSProperties => ({ background: bg, color, borderRadius: 99, padding: "2px 8px", fontSize: 10.5, fontWeight: 700 });

function Lead({ foto, nombre, cargo, tag, anim }: { foto: string; nombre: string; cargo: string; tag: string; anim: string }) {
  return (
    <div className="lgn-card lgn-li" style={{ animationName: anim, display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", marginTop: 6 }}>
      <img src={`${P}/${foto}.webp`} alt="" style={avatar()} />
      <span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 12.5 }}>{nombre}</b><span style={{ fontSize: 11, color: "#71717A" }}>{cargo}</span></span>
      <span style={pill("#FCEFFF", "#A21CAF")}>{tag}</span>
      <span style={okDot()}>✓</span>
    </div>
  );
}

function Paso({ color, icon, titulo, sub, estado, estadoColor, anim }: { color: string; icon: string; titulo: string; sub: string; estado: string; estadoColor: string; anim: string }) {
  return (
    <div className="lgn-card lgn-li" style={{ animationName: anim, display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", marginTop: 8 }}>
      <span style={{ width: 28, height: 28, borderRadius: 8, background: color, color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>{ico(icon, 14)}</span>
      <span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 12.5 }}>{titulo}</b><span style={{ fontSize: 11, color: "#71717A" }}>{sub}</span></span>
      <span style={{ fontSize: 11, fontWeight: 700, color: estadoColor }}>{estado}</span>
    </div>
  );
}

function PanelLateral({ t }: { t: Traduce }) {
  const ref = useRef<HTMLDivElement>(null);
  // El resplandor sigue un poco al ratón (como el diseño): --px / --py entre -0,5 y 0,5.
  const mover = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--px", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
    el.style.setProperty("--py", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
  };
  const salir = () => { ref.current?.style.setProperty("--px", "0"); ref.current?.style.setProperty("--py", "0"); };

  return (
    <div ref={ref} className="lgn-side" aria-hidden="true" onPointerMove={mover} onPointerLeave={salir}>
      <div className="lgn-aur">
        <b className="a1" /><b className="a2" /><b className="a3" />
        {SPARKS.map(([l, t, dx, dy, delay, dur, s], i) => (
          <i key={i} className={s ? "s" : undefined}
            style={{ left: `${l}%`, top: `${t}%`, animationDelay: `${delay}s`, animationDuration: `${dur}s`, ["--dx" as string]: `${dx}px`, ["--dy" as string]: `${dy}px` }} />
        ))}
      </div>
      <div className="lgn-ring" style={{ width: 900, height: 900, margin: "-450px 0 0 -450px" }} />
      <div className="lgn-ring" style={{ width: 620, height: 620, margin: "-310px 0 0 -310px" }} />

      <div style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", padding: "50px 40px", boxSizing: "border-box", color: "#FFFFFF", textAlign: "center" }}>
        <div className="lgn-rise" style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-.035em", lineHeight: 1.1 }}>
          {t("Encuentra clientes.", "Find clients.")}<br />
          <span style={{ display: "inline-flex", gap: ".28em" }}>Funny
            <span style={{ display: "inline-block", height: "1.2em", overflow: "hidden", verticalAlign: "bottom", textAlign: "left" }}>
              <span className="lgn-ticker">{t(["les escribe.", "les responde.", "te agenda.", "les escribe."], ["writes to them.", "replies to them.", "books you in.", "writes to them."]).map((x, i) => <span key={i}>{x}</span>)}</span>
            </span>
          </span>
        </div>

        <div className="lgn-rise r1" style={{ position: "relative", width: "100%", maxWidth: 540, marginTop: 34 }}>
          <div style={{ borderRadius: 20, overflow: "hidden", background: "#FFFFFF", border: "1px solid rgba(255,255,255,.5)", boxShadow: "0 30px 70px rgba(5,8,40,.5)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "10px 14px", background: "#F1F1F6", borderBottom: "1px solid #E6E6EF" }}>
              {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => <i key={c} style={{ width: 10, height: 10, borderRadius: "50%", background: c, display: "block" }} />)}
              <span style={{ flex: 1, textAlign: "center", fontSize: 12, color: "#8A8FA8" }}>app.funnyleads.com</span>
            </div>
            <div className="lgn-la">
              <div className="lgn-la-side">
                <img src="/brand/funny-icono-app.webp" alt="" style={{ width: 28, height: 28, borderRadius: 8 }} />
                {ico("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5")}
                {ico("M4 12l16-8-6 16-2-7z")}
                {ico("M3 13l3-8h12l3 8v6H3zM3 13h5l1 2h6l1-2h5")}
                {ico("M4 20V10M10 20V4M16 20v-7")}
              </div>
              <div className="lgn-la-main">
                <div className="lgn-la-tabs">
                  <span className="lgn-la-tab">{t("Buscar leads", "Find leads")}<i className="lgn-b1" style={{ animationName: "lgnB1" }} /></span>
                  <span className="lgn-la-tab">{t("Campaña", "Campaign")}<i style={{ animationName: "lgnB2" }} /></span>
                  <span className="lgn-la-tab">Unibox<i style={{ animationName: "lgnB3" }} /></span>
                </div>
                <div className="lgn-la-sc s1">
                  <div className="lgn-card" style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", boxShadow: "0 6px 16px rgba(29,51,253,.08)" }}>
                    <span style={{ color: "#1D33FD", display: "flex" }}>{ico("M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z", 14)}</span>
                    <span className="lgn-t1">{t("CEOs de SaaS en Madrid que contratan", "SaaS CEOs in London who are hiring")}</span>
                    <span style={{ marginLeft: "auto", background: "#1D33FD", color: "#FFFFFF", borderRadius: 7, padding: "4px 9px", fontSize: 11.5, fontWeight: 700 }}>{t("Buscar", "Search")}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", margin: "12px 2px 4px", fontWeight: 700 }}>
                    248 leads<span style={{ marginLeft: 8, background: "#E7F6EE", color: "#0C7A4B", borderRadius: 99, padding: "2px 8px", fontSize: 11 }}>{t("231 verificados", "231 verified")}</span>
                  </div>
                  <Lead foto="alvaro" nombre="Álvaro M." cargo="CEO · Kubbo" tag={t("Contratando", "Hiring")} anim="lgnI8" />
                  <Lead foto="sara" nombre="Sara P." cargo="CEO · Lumbra" tag={t("Ronda A", "Series A")} anim="lgnI12" />
                  <Lead foto="marta" nombre="Marta R." cargo="CEO · Quadrant" tag={t("Web nueva", "New website")} anim="lgnI16" />
                  <Lead foto="david" nombre="David S." cargo="Founder · Bitlane" tag={t("Contratando", "Hiring")} anim="lgnI20" />
                </div>
                <div className="lgn-la-sc s2">
                  <div style={{ display: "flex", alignItems: "center", fontWeight: 700 }}>
                    {t("SaaS Founders · Madrid", "SaaS Founders · London")}<span style={{ marginLeft: 8, background: "#E7F6EE", color: "#0C7A4B", borderRadius: 99, padding: "2px 8px", fontSize: 11 }}>{t("● Activa", "● Active")}</span>
                    <span style={{ marginLeft: "auto", fontSize: 12, color: "#52525B" }}>{t("1.240 enviados", "1,240 sent")}</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: "#ECECF4", marginTop: 8, overflow: "hidden" }}><div className="lgn-bar" /></div>
                  <Paso color="#1D33FD" icon="M3 6h18v12H3zM3 7l9 6 9-6" titulo={t("Email inicial", "First email")} sub={t("Día 1 · 2 variantes", "Day 1 · 2 variants")} estado={t("✓ Enviado", "✓ Sent")} estadoColor="#0C7A4B" anim="lgnI38" />
                  <Paso color="#0A66C2" icon="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" titulo={t("Invitación LinkedIn", "LinkedIn invite")} sub={t("+2 días", "+2 days")} estado={t("✓ Aceptada", "✓ Accepted")} estadoColor="#0C7A4B" anim="lgnI43" />
                  <Paso color="#6A1BFD" icon="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15" titulo={t("Seguimiento", "Follow-up")} sub={t("+3 días", "+3 days")} estado={t("Enviando…", "Sending…")} estadoColor="#1D33FD" anim="lgnI48" />
                  <Paso color="#D001FB" icon="M3 13l3-8h12l3 8v6H3z" titulo={t("Email de cierre", "Closing email")} sub={t("+4 días", "+4 days")} estado={t("Programado", "Scheduled")} estadoColor="#8A8FA8" anim="lgnI53" />
                </div>
                <div className="lgn-la-sc s3">
                  <div className="lgn-card lgn-li" style={{ animationName: "lgnI69", padding: "12px 14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <img src={`${P}/alvaro.webp`} alt="" style={avatar()} />
                      <b style={{ fontSize: 12.5 }}>Álvaro M.</b><span style={{ fontSize: 11, color: "#71717A" }}>{t("Re: Una idea para Kubbo", "Re: An idea for Kubbo")}</span>
                      <span style={{ ...pill("#E7F6EE", "#0C7A4B"), marginLeft: "auto", fontWeight: 800 }}>{t("✓ Interesado", "✓ Interested")}</span>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.45 }}>{t("¡Me encaja! ¿Hablamos el jueves a las 10?", "Sounds good! Shall we talk on Thursday at 10?")}</div>
                  </div>
                  <div className="lgn-card lgn-li" style={{ animationName: "lgnI74", display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", marginTop: 8, background: "#F3F1FF", borderColor: "#DCD5FF" }}>
                    <img src="/brand/funny-icono-app.webp" alt="" style={{ width: 22, height: 22, borderRadius: 7 }} />
                    <span style={{ fontSize: 12 }}><b>{t("Funny sugiere:", "Funny suggests:")}</b> {t("“¡Genial! Te dejo mi Calendly…”", "“Great! Here's my Calendly…”")}</span>
                    <span style={{ marginLeft: "auto", background: "#1D33FD", color: "#FFFFFF", borderRadius: 7, padding: "4px 9px", fontSize: 11, fontWeight: 700 }}>{t("Enviar", "Send")}</span>
                  </div>
                  <div className="lgn-card lgn-li" style={{ animationName: "lgnI80", display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", marginTop: 8 }}>
                    <img src="/brand/calendly.svg" alt="" style={{ width: 26, height: 26 }} />
                    <span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 12.5 }}>{t("Reunión agendada", "Meeting booked")}</b><span style={{ fontSize: 11, color: "#71717A" }}>{t("Jueves 10:00 · Google Meet", "Thursday 10:00 · Google Meet")}</span></span>
                    <span style={okDot(20)}>✓</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="lgn-float d1" style={{ position: "absolute", left: -46, top: 190, display: "flex", alignItems: "center", gap: 10, background: "#FFFFFF", color: "#0B0B1E", borderRadius: 16, padding: "10px 14px 10px 10px", boxShadow: "0 18px 40px rgba(5,8,40,.35)", textAlign: "left" }}>
            <span style={{ width: 34, height: 34, borderRadius: 10, background: "#D001FB", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>↩</span>
            <span><span style={{ display: "block", fontSize: 11.5, color: "#52525B" }}>{t("Respuestas interesadas", "Interested replies")}</span><b style={{ display: "block", fontSize: 19 }}>38</b></span>
          </div>
          <div className="lgn-float d2" style={{ position: "absolute", right: -40, bottom: -26, display: "flex", alignItems: "center", gap: 10, background: "#FFFFFF", color: "#0B0B1E", borderRadius: 16, padding: "10px 14px 10px 10px", boxShadow: "0 18px 40px rgba(5,8,40,.35)", textAlign: "left" }}>
            <span style={{ width: 34, height: 34, borderRadius: 10, background: "#1D33FD", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>{ico("M4 12l16-8-6 16-2-7z", 17)}</span>
            <span><span style={{ display: "block", fontSize: 11.5, color: "#52525B" }}>{t("Emails enviados hoy", "Emails sent today")}</span><b style={{ display: "block", fontSize: 19 }}>{t("1.240", "1,240")}</b></span>
          </div>
        </div>

        <div className="lgn-rise r2" style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 54 }}>
          <span style={{ display: "flex" }}>
            {["alvaro", "sara", "marta", "david"].map((n, i) => (
              <img key={n} src={`${P}/${n}.webp`} alt="" style={{ ...avatar(34), border: "2px solid rgba(255,255,255,.9)", marginLeft: i ? -10 : 0 }} />
            ))}
          </span>
          <span style={{ fontSize: 15, textAlign: "left", lineHeight: 1.35, opacity: 0.95 }}><b>{t("+100 empresas", "100+ companies")}</b> {t("ya consiguen", "already get")}<br />{t("reuniones con Funnyleads", "meetings with Funnyleads")}</span>
        </div>
      </div>
    </div>
  );
}
