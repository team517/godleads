import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { markJustLoggedIn } from "@/components/KeepSessionBanner";
import "./auth-login.css";

/* /restablecer (18-12-2026): contraseña olvidada, con el mismo sistema que la verificación del alta.
   Sin ?t → pide el email y team@ manda «Elegir contraseña nueva» (la respuesta es la misma exista o no
   la cuenta). Con ?t → el servidor gasta el enlace (1 hora, un solo uso), abre la sesión en este
   dispositivo y aquí se elige la contraseña nueva. */

type Estado = "pedir" | "enviado" | "comprobando" | "nueva" | "guardada" | "caducado" | "usado" | "invalido" | "error";

const FALLOS: Partial<Record<Estado, { titulo: string; texto: string }>> = {
  caducado: { titulo: "El enlace ha caducado", texto: "Los enlaces para cambiar la contraseña duran 1 hora. Pide uno nuevo." },
  usado: { titulo: "Este enlace ya se ha usado", texto: "Cada enlace sirve una sola vez. Si aún no has elegido tu contraseña, pide uno nuevo." },
  invalido: { titulo: "Este enlace no es válido", texto: "Puede que esté incompleto. Abre el botón del último correo que te hemos enviado o pide uno nuevo." },
  error: { titulo: "Algo no ha ido bien", texto: "Inténtalo de nuevo en un momento. Si sigue pasando, escríbenos a team@onepulso.online." },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Código de error que devuelve signup-flow (en el cuerpo o en la respuesta no-2xx). */
async function codigoDe(data: unknown, error: unknown): Promise<string | undefined> {
  let code = (data as { error?: string } | null)?.error;
  if (error) {
    try { code = (await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.())?.error ?? code; } catch { /* sin cuerpo */ }
  }
  return code;
}

export default function Restablecer() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const token = params.get("t") || "";
  const [estado, setEstado] = useState<Estado>(token ? "comprobando" : "pedir");
  const [email, setEmail] = useState(String((location.state as { email?: string } | null)?.email || ""));
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [fallo, setFallo] = useState("");
  const [busy, setBusy] = useState(false);
  const una = useRef(false);

  useEffect(() => { document.title = "Restablecer contraseña · Funnyleads"; }, []);

  useEffect(() => {
    if (!token || una.current) return;
    una.current = true;
    (async () => {
      const { data, error } = await supabase.functions.invoke("signup-flow", { body: { action: "reset_verify", token } });
      const code = await codigoDe(data, error);
      if (code === "expired_link") return setEstado("caducado");
      if (code === "used_link") return setEstado("usado");
      if (code === "invalid_link") return setEstado("invalido");
      const d = data as { email?: string; token_hash?: string } | null;
      if (error || !d?.token_hash || !d.email) return setEstado("error");
      // Si este navegador tenía abierta otra cuenta, se cierra antes de abrir esta.
      const { data: actual } = await supabase.auth.getSession();
      if (actual.session && actual.session.user.email?.toLowerCase() !== d.email.toLowerCase()) {
        await supabase.auth.signOut({ scope: "local" });
      }
      const { error: otpErr } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: d.token_hash });
      if (otpErr) return setEstado("error");
      setEmail(d.email);
      setEstado("nueva");
    })();
  }, [token]);

  const pedir = async (e: FormEvent) => {
    e.preventDefault();
    const limpio = email.trim().toLowerCase();
    if (!EMAIL_RE.test(limpio)) { setFallo("Escribe un email válido."); return; }
    setFallo(""); setBusy(true);
    const { data, error } = await supabase.functions.invoke("signup-flow", { body: { action: "reset_request", email: limpio } });
    setBusy(false);
    const code = await codigoDe(data, error);
    if (error || code) {
      setFallo(code === "Escribe un email válido." ? code : "No hemos podido enviar el correo ahora. Inténtalo de nuevo en unos minutos.");
      return;
    }
    setEstado("enviado");
  };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) { setFallo("La contraseña necesita al menos 8 caracteres."); return; }
    if (pw !== pw2) { setFallo("Las dos contraseñas no coinciden."); return; }
    setFallo(""); setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      setFallo(/different from the old|same/i.test(error.message) ? "Elige una contraseña distinta de la anterior." : /weak|short|characters/i.test(error.message) ? "Esa contraseña es demasiado débil. Prueba con una más larga." : "No se pudo guardar la contraseña. Inténtalo de nuevo.");
      return;
    }
    setEstado("guardada");
    markJustLoggedIn();
    setTimeout(() => navigate("/dashboard", { replace: true }), 1500);
  };

  const caja = (hijos: ReactNode) => (
    <div className="lgn">
      <div className="lgn-form">
        <Link to="/" className="lgn-logo">
          <img src="/brand/funny-logo-f.webp" alt="" width={32} style={{ width: 32, height: "auto", display: "block" }} />Funnyleads
        </Link>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "30px 0" }}>
          <div style={{ width: "100%", maxWidth: 400 }}>{hijos}</div>
        </div>
      </div>
    </div>
  );

  const aviso = fallo ? <p role="alert" style={{ margin: "12px 0 0", fontSize: 13.5, color: "#C2410C" }}>{fallo}</p> : null;

  if (estado === "pedir") return caja(
    <>
      <h1 className="lgn-h1 lgn-rise">¿Has olvidado tu contraseña?</h1>
      <p className="lgn-lead lgn-rise r1">Escribe el email de tu cuenta y te mandamos un enlace para elegir una nueva.</p>
      <form className="lgn-rise r2" onSubmit={pedir} noValidate style={{ marginTop: 28 }}>
        <label className="lgn-label" htmlFor="email">Email de trabajo</label>
        <input id="email" className="lgn-in" type="email" placeholder="tu@empresa.com" autoComplete="email" autoFocus
          value={email} onChange={(e) => setEmail(e.target.value)} />
        {aviso}
        <button type="submit" className="lgn-go" style={{ marginTop: 14 }} disabled={busy}>
          {busy ? <><span className="lgn-spin" aria-hidden="true" />Enviando…</> : "Enviarme el enlace"}
        </button>
      </form>
      <p style={{ margin: "22px 0 0", textAlign: "center", fontSize: 14.5, color: "#52525B" }}>
        <Link to="/auth" style={{ color: "#1D33FD", fontWeight: 700 }}>Volver a iniciar sesión</Link>
      </p>
    </>,
  );

  if (estado === "enviado") return caja(
    <section aria-live="polite">
      <span style={{ display: "flex", width: 52, height: 52, alignItems: "center", justifyContent: "center", borderRadius: 999, background: "#EEF0FF", color: "#1D33FD" }}><Check size={26} strokeWidth={3} /></span>
      <h1 className="lgn-h1" style={{ marginTop: 18 }}>Revisa tu correo</h1>
      <p className="lgn-lead">Si hay una cuenta con <strong style={{ color: "#18181B" }}>{email.trim().toLowerCase()}</strong>, te llegará en un minuto un correo de Funnyleads con el botón «Elegir contraseña nueva». El enlace dura 1 hora.</p>
      <p style={{ margin: "22px 0 0", fontSize: 14.5, color: "#52525B" }}>
        ¿No llega? Mira en spam o <button type="button" className="lgn-link" onClick={() => setEstado("pedir")}>pídelo de nuevo</button>.
      </p>
    </section>,
  );

  if (estado === "comprobando") return caja(
    <section aria-live="polite" style={{ textAlign: "center" }}>
      <Loader2 className="animate-spin" style={{ margin: "0 auto", color: "#1D33FD" }} size={30} aria-hidden="true" />
      <h1 className="lgn-h1" style={{ marginTop: 16, fontSize: 24 }}>Comprobando el enlace…</h1>
    </section>,
  );

  if (estado === "nueva") return caja(
    <>
      <h1 className="lgn-h1 lgn-rise">Elige tu contraseña nueva</h1>
      <p className="lgn-lead lgn-rise r1">Para <strong style={{ color: "#18181B" }}>{email}</strong>. Al guardarla entras directamente.</p>
      <form className="lgn-rise r2" onSubmit={guardar} noValidate style={{ marginTop: 28 }}>
        <label className="lgn-label" htmlFor="pw">Contraseña nueva</label>
        <input id="pw" className="lgn-in" type="password" autoComplete="new-password" placeholder="Mínimo 8 caracteres" autoFocus
          value={pw} onChange={(e) => setPw(e.target.value)} />
        <label className="lgn-label" htmlFor="pw2" style={{ marginTop: 14 }}>Repítela</label>
        <input id="pw2" className="lgn-in" type="password" autoComplete="new-password" placeholder="La misma contraseña"
          value={pw2} onChange={(e) => setPw2(e.target.value)} />
        {aviso}
        <button type="submit" className="lgn-go" style={{ marginTop: 14 }} disabled={busy}>
          {busy ? <><span className="lgn-spin" aria-hidden="true" />Guardando…</> : "Guardar y entrar"}
        </button>
      </form>
    </>,
  );

  if (estado === "guardada") return caja(
    <section aria-live="polite">
      <span style={{ display: "flex", width: 52, height: 52, alignItems: "center", justifyContent: "center", borderRadius: 999, background: "#E7F8EE", color: "#16A34A" }}><Check size={26} strokeWidth={3} /></span>
      <h1 className="lgn-h1" style={{ marginTop: 18 }}>Contraseña cambiada</h1>
      <p className="lgn-lead" style={{ display: "flex", alignItems: "center", gap: 8 }}><Loader2 className="animate-spin" size={16} /> Te llevamos a tu panel…</p>
    </section>,
  );

  const f = FALLOS[estado] ?? FALLOS.error!;
  return caja(
    <section role="alert">
      <AlertCircle size={34} style={{ color: "#1D33FD" }} aria-hidden="true" />
      <h1 className="lgn-h1" style={{ marginTop: 16, fontSize: 26 }}>{f.titulo}</h1>
      <p className="lgn-lead">{f.texto}</p>
      <button type="button" className="lgn-go" style={{ marginTop: 22 }} onClick={() => { setFallo(""); setEstado("pedir"); navigate("/restablecer", { replace: true }); }}>Pedir un enlace nuevo</button>
    </section>,
  );
}
