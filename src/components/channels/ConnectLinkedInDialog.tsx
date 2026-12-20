// Conectar LinkedIn sin salir de Funnyleads (02-12-2026). Email + contraseña y, si LinkedIn lo pide, el
// paso de verificación (código, aprobar en la app, captcha, elegir método). La contraseña va directa a la
// conexión segura de la plataforma: no se guarda ni se registra. Si LinkedIn pide algo que no se puede hacer
// aquí, se ofrece la página segura de siempre.
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Loader2, Lock, ShieldCheck, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { liCall, type LiAccount } from "@/lib/linkedin";
import type { Plazas } from "@/lib/channel-seats";
import { ExtraSeatOffer } from "./ExtraSeatOffer";

type Opt = { id?: string; type?: string; label?: string; name?: string; title?: string; value?: string } | string;
type Step = {
  step: string; intent_id?: string; type?: string; channel?: string | null; platform?: string | null; code?: string | null;
  image?: string | null; options?: Opt[] | null; message?: string; retryable?: boolean; accounts?: LiAccount[]; seats?: Plazas;
};
type View = "form" | "busy" | "code" | "app" | "captcha" | "choose" | "web" | "connected";
const LI_BLUE = "#0A66C2";
const UNSUPPORTED = new Set(["PASSKEY", "PHONE_REGISTER", "CONSENT_SCREEN"]);

const optValue = (o: Opt) => typeof o === "string" ? o : String(o.id ?? o.value ?? o.type ?? "");
const optLabel = (o: Opt) => {
  if (typeof o === "string") return niceMethod(o);
  return String(o.label ?? o.name ?? o.title ?? niceMethod(String(o.type ?? o.id ?? "")));
};
function niceMethod(t: string) {
  const k = t.toUpperCase();
  if (k.includes("SMS") || k.includes("PHONE")) return "Código por SMS";
  if (k.includes("EMAIL")) return "Código por email";
  if (k.includes("APP") || k.includes("AUTHENTICATOR") || k.includes("TOTP")) return "App de autenticación";
  if (k.includes("IN_APP")) return "Aprobar en la app de LinkedIn";
  return t || "Otro método";
}
const where = (s: Step) => {
  const c = String(s.channel || "").toUpperCase();
  if (s.type === "2FA") return "Escribe el código de tu app de autenticación (Google Authenticator, etc.).";
  if (c.includes("SMS") || c.includes("PHONE")) return "LinkedIn te ha enviado un código por SMS.";
  if (c.includes("EMAIL") || c === "") return "LinkedIn te ha enviado un código a tu email.";
  return "LinkedIn te ha enviado un código.";
};

export function ConnectLinkedInDialog({ open, onOpenChange, onConnected, onFallback, limit }: {
  open: boolean; onOpenChange: (v: boolean) => void; onConnected: (accounts: LiAccount[]) => void; onFallback?: () => void;
  /** Plan sin hueco (03-12-2026): primero se ofrece añadir una cuenta extra. */
  limit?: Plazas | null;
}) {
  const [offer, setOffer] = useState<Plazas | null>(null);
  const [view, setView] = useState<View>("form");
  const [busyText, setBusyText] = useState("Conectando con LinkedIn…");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const run = useRef(0);       // cerrar o empezar de nuevo invalida lo que estuviera esperando
  const intent = useRef("");

  useEffect(() => {
    if (open) { setView("form"); setError(null); setCode(""); setStep(null); setPassword(""); setShowPw(false); setOffer(limit || null); }
    else { run.current++; setPassword(""); }
  }, [open]);

  // Espera (long-poll) a que el usuario apruebe en la app o a que LinkedIn termine de cargar.
  const poll = async (myRun: number) => {
    for (let i = 0; i < 12 && run.current === myRun; i++) {
      let r: Step;
      try { r = await liCall<Step>("auth_solve", { intent_id: intent.current, code: "" }); }
      catch (e) { if (run.current === myRun) { setError((e as Error).message); setView("form"); } return; }
      if (run.current !== myRun) return;
      if (r.step === "error" && r.code === "waiting") continue;
      if (r.step === "checkpoint" && (r.type === "LOADING" || r.type === "IN_APP_VALIDATION")) continue;
      handle(r, myRun);
      return;
    }
    if (run.current === myRun) { setError("Ha pasado demasiado tiempo sin aprobarlo. Vuelve a intentarlo."); setView("form"); }
  };

  const handle = (r: Step, myRun: number) => {
    if (run.current !== myRun) return;
    setSending(false);
    if (r.intent_id) intent.current = r.intent_id;
    if (r.step === "connected") {
      setPassword(""); setView("connected"); toast.success("LinkedIn conectado"); onConnected(r.accounts || []); return;
    }
    if (r.step === "resent") { toast.success("Código reenviado"); return; }
    if (r.step === "error") {
      if (r.code === "limite_cuentas" && r.seats) { setOffer(r.seats); setView("form"); return; }
      if (r.code === "needs_web") { setView("web"); return; }
      if (r.code === "invalid_code") { setError(r.message || "El código no es correcto."); return; }
      setError(r.message || "No se ha podido conectar."); setView("form"); return;
    }
    if (r.step === "checkpoint") {
      setStep(r); setError(null); setCode("");
      const t = String(r.type || "");
      if (t === "OTP" || t === "2FA") { setView("code"); return; }
      // (03-12-2026) Sin espera en segundo plano: si el usuario mete el código mientras hay otra petición
      // abierta sobre el mismo intento, LinkedIn corta el inicio de sesión (PROCESS_STOPPED). La espera de
      // "aprobado en la app" solo empieza si lo pide con el botón.
      if (t === "OTP_OR_IN_APP_VALIDATION") { setView("code"); return; }
      if (t === "IN_APP_VALIDATION") { setView("app"); void poll(myRun); return; }
      if (t === "LOADING") { setBusyText("LinkedIn está comprobando el acceso…"); setView("busy"); void poll(myRun); return; }
      if (t === "CAPTCHA") { setView("captcha"); return; }
      if (t === "CHALLENGE_SELECTION" || t === "CONTRACT_SELECTION") { setView("choose"); return; }
      if (t === "PROCESS_STOPPED") { setError("LinkedIn ha parado este inicio de sesión por seguridad. Espera 5 minutos y vuelve a conectar; si te llega un código nuevo, usa solo el último."); setView("form"); return; }
      if (UNSUPPORTED.has(t)) { setView("web"); return; }
      setView("web"); return;
    }
    setError("Respuesta inesperada. Vuelve a intentarlo."); setView("form");
  };

  const start = async () => {
    const myRun = ++run.current;
    setError(null); setBusyText("Conectando con LinkedIn…"); setView("busy");
    try {
      const r = await liCall<Step>("auth_start", { username: username.trim(), password, user_agent: navigator.userAgent });
      handle(r, myRun);
    } catch (e) { if (run.current === myRun) { setError((e as Error).message); setView("form"); } }
  };

  const send = async (action: "auth_solve" | "auth_request" | "auth_resend", extra: Record<string, unknown> = {}) => {
    const myRun = ++run.current; // corta la espera de "aprobar en la app" si estaba en marcha
    setSending(true); setError(null);
    try { handle(await liCall<Step>(action, { intent_id: intent.current, ...extra }), myRun); }
    catch (e) { if (run.current === myRun) { setError((e as Error).message); setSending(false); } }
  };

  const captchaSrc = step?.image ? (step.image.startsWith("data:") ? step.image : `data:image/png;base64,${step.image}`) : null;
  const canStart = username.trim().length > 3 && password.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px] gap-0 overflow-hidden rounded-[24px] p-0 [&>button.absolute]:hidden">
        <div className="flex items-start justify-between gap-4 border-b border-border/60 px-6 py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl text-[18px] font-extrabold text-white" style={{ background: LI_BLUE }}>in</span>
            <div>
              <DialogTitle className="text-[20px] font-extrabold tracking-tight text-foreground">Conecta tu LinkedIn</DialogTitle>
              <DialogDescription className="text-[13px] text-muted-foreground">Con tu cuenta personal de LinkedIn.</DialogDescription>
            </div>
          </div>
          <button onClick={() => onOpenChange(false)} aria-label="Cerrar" className="flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>

        <div className="px-6 py-5">
          {offer && <ExtraSeatOffer seats={offer} buy={() => liCall<{ seats: Plazas }>("buy_seat")} onBought={() => setOffer(null)} />}
          {!offer && view === "form" && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (canStart) void start(); }}>
              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold text-foreground">Email o teléfono de LinkedIn</span>
                <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" placeholder="tu@empresa.com" className="h-11 text-[15px]" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold text-foreground">Contraseña</span>
                <div className="relative">
                  <Input type={showPw ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="h-11 pr-11 text-[15px]" />
                  <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Ocultar contraseña" : "Ver contraseña"} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted">
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>
              {error && <p className="rounded-xl bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{error}</p>}
              <button type="submit" disabled={!canStart} className="h-11 w-full rounded-xl text-[15px] font-bold text-white transition hover:brightness-110 disabled:opacity-50" style={{ background: LI_BLUE }}>Conectar LinkedIn</button>
              <p className="flex items-start gap-2 text-[12.5px] leading-snug text-muted-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Tu contraseña viaja cifrada y solo se usa para iniciar la sesión en LinkedIn. No la guardamos. Si LinkedIn te pide un código, te lo pediremos aquí.
              </p>
            </form>
          )}

          {view === "busy" && (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-[14px] text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin" style={{ color: LI_BLUE }} />{busyText}
            </div>
          )}

          {view === "code" && step && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void send("auth_solve", { code: code.trim() }); }}>
              <div className="flex items-start gap-3 rounded-2xl bg-muted/40 p-3.5">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" style={{ color: LI_BLUE }} />
                <p className="text-[14px] text-foreground">
                  {where(step)}
                  {step.type === "OTP_OR_IN_APP_VALIDATION" && <span className="mt-1 block text-[13px] text-muted-foreground">¿Prefieres aprobarlo en la app de LinkedIn del móvil? Apruébalo allí y pulsa «Ya lo he aprobado».</span>}
                </p>
              </div>
              <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} inputMode="numeric" autoComplete="one-time-code" placeholder="Código" autoFocus className="h-12 text-center font-mono text-[22px] tracking-[0.3em]" />
              {error && <p className="text-[13px] text-destructive">{error}</p>}
              <button type="submit" disabled={!code.trim() || sending} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white disabled:opacity-50" style={{ background: LI_BLUE }}>
                {sending && <Loader2 className="h-4 w-4 animate-spin" />} Verificar
              </button>
              <div className="flex justify-between text-[13px]">
                {step.type !== "2FA" ? <button type="button" disabled={sending} onClick={() => void send("auth_resend")} className="font-medium text-muted-foreground hover:text-foreground hover:underline">Reenviar código</button> : <span />}
                {step.type === "OTP_OR_IN_APP_VALIDATION"
                  ? <button type="button" disabled={sending} onClick={() => { const myRun = ++run.current; setBusyText("Comprobando que lo has aprobado…"); setView("busy"); void poll(myRun); }} className="font-medium text-muted-foreground hover:text-foreground hover:underline">Ya lo he aprobado</button>
                  : <button type="button" disabled={sending} onClick={() => void send("auth_request")} className="font-medium text-muted-foreground hover:text-foreground hover:underline">Probar otro método</button>}
              </div>
            </form>
          )}

          {view === "app" && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/50"><Smartphone className="h-7 w-7" style={{ color: LI_BLUE }} /></span>
              <h3 className="text-[17px] font-bold text-foreground">Aprueba el inicio de sesión</h3>
              <p className="max-w-xs text-[14px] text-muted-foreground">Abre la app de LinkedIn en tu móvil y toca «Sí, soy yo». Aquí se conectará solo.</p>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Esperando…</div>
              {error && <p className="text-[13px] text-destructive">{error}</p>}
              <button type="button" disabled={sending} onClick={() => void send("auth_request")} className="text-[13px] font-medium text-muted-foreground hover:text-foreground hover:underline">Prefiero recibir un código</button>
            </div>
          )}

          {view === "captcha" && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void send("auth_solve", { code: code.trim() }); }}>
              <p className="text-[14px] text-foreground">LinkedIn quiere comprobar que eres una persona. Escribe lo que ves en la imagen.</p>
              {captchaSrc && <img src={captchaSrc} alt="Imagen de verificación" className="mx-auto max-h-40 rounded-xl border border-border/60 bg-white dark:bg-[#161B2A]" />}
              <Input value={code} onChange={(e) => setCode(e.target.value)} autoFocus className="h-11 text-[15px]" />
              {error && <p className="text-[13px] text-destructive">{error}</p>}
              <button type="submit" disabled={!code.trim() || sending} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white disabled:opacity-50" style={{ background: LI_BLUE }}>
                {sending && <Loader2 className="h-4 w-4 animate-spin" />} Continuar
              </button>
            </form>
          )}

          {view === "choose" && step && (
            <div className="space-y-2.5">
              <p className="text-[14px] text-foreground">{step.type === "CONTRACT_SELECTION" ? "Elige con qué cuenta de LinkedIn quieres entrar:" : "¿Cómo quieres verificar que eres tú?"}</p>
              {(step.options || []).map((o) => (
                <button key={optValue(o)} type="button" disabled={sending}
                  onClick={() => void (step.type === "CONTRACT_SELECTION" ? send("auth_solve", { code: optValue(o) }) : send("auth_request", { challenge: optValue(o) }))}
                  className="flex w-full items-center justify-between rounded-xl border border-border/70 px-4 py-3 text-left text-[14px] font-semibold text-foreground hover:bg-muted/50 disabled:opacity-50">
                  {optLabel(o)} <span className="text-muted-foreground">›</span>
                </button>
              ))}
              {!(step.options || []).length && <p className="text-[13px] text-muted-foreground">No hay métodos disponibles.</p>}
              {error && <p className="text-[13px] text-destructive">{error}</p>}
            </div>
          )}

          {view === "web" && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <ShieldCheck className="h-10 w-10" style={{ color: LI_BLUE }} />
              <h3 className="text-[17px] font-bold text-foreground">LinkedIn pide una verificación extra</h3>
              <p className="max-w-xs text-[14px] text-muted-foreground">Esta vez hay que terminarla en la página segura de conexión. Es un momento.</p>
              {onFallback
                ? <button type="button" onClick={onFallback} className="rounded-xl px-5 py-2.5 text-[14px] font-bold text-white" style={{ background: LI_BLUE }}>Continuar en la página segura</button>
                : <button type="button" onClick={() => setView("form")} className="rounded-xl px-5 py-2.5 text-[14px] font-bold text-white" style={{ background: LI_BLUE }}>Volver a intentarlo</button>}
            </div>
          )}

          {view === "connected" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <CheckCircle2 className="h-14 w-14" style={{ color: LI_BLUE }} />
              <h3 className="text-[19px] font-extrabold text-foreground">¡LinkedIn conectado!</h3>
              <p className="max-w-sm text-[14px] text-muted-foreground">Ya puedes crear campañas y ver tus conversaciones en el Unibox.</p>
              <button type="button" onClick={() => onOpenChange(false)} className="mt-2 rounded-xl px-5 py-2.5 text-[14px] font-bold text-white" style={{ background: LI_BLUE }}>Listo</button>
            </div>
          )}
        </div>

        {view !== "connected" && view !== "web" && onFallback && (
          <div className="border-t border-border/60 px-6 py-3 text-center">
            <button type="button" onClick={onFallback} className="text-[12.5px] font-medium text-muted-foreground underline-offset-2 hover:underline">¿Problemas? Conectar desde la página segura</button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
